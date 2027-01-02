import { unstable_cache } from "next/cache";
import { query, feedQuery, searchQuery, EMPTY_ON_DB_ERROR } from "./db";
import rulesData from "../../src/config/rules.json";
import { type SqlParam, pushParam, buildSearchSql, searchOrderSql } from "./search-terms";
import { employmentTypeSql } from "./employment-type";
import { shareByKey, shareFor } from "./share-for";
import { ANNUAL_MIDPOINT, REPORT_SQL, TECH_GROUPS, type HiringReport, type JobDetail } from "./insights";
import type { JobWithScore, JobFilters, PaginatedResult } from "./types";

// Freshness boost is time-decaying (published_at vs now), so it's computed inline in
// SQL from an indexed column instead of being baked into the persisted base_score.
// Counted from midnight, not NOW(): a rolling cutoff reshuffled the cached feed
// page (/) every hour, and each changed regeneration is a paid ISR write. New
// jobs keep the boost for 48-72h instead of exactly 48h.
const FRESHNESS_HOURS = Number(rulesData.freshnessBoostHours) || 0;
const FRESHNESS_BOOST = Number(rulesData.freshnessBoost) || 0;
const SCORE_EXPR =
  FRESHNESS_HOURS && FRESHNESS_BOOST
    ? `(base_score + CASE WHEN published_at >= date_trunc('day', NOW()) - INTERVAL '${FRESHNESS_HOURS} hours' THEN ${FRESHNESS_BOOST} ELSE 0 END)`
    : "base_score";

// Rows come out shaped as JobWithScore: camelCase aliases, ISO date text ("" when
// unknown), numbers for NUMERIC pay, the score with its freshness boost.
const ISO = (col: string) => `COALESCE(to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), '')`;
const LIST_COLUMNS = `
  id, job_id AS "jobId", company, source, title, location, team, department,
  employment_type AS "employmentType", remote, COALESCE(description, '') AS description,
  apply_url AS "applyUrl", job_url AS "jobUrl",
  ${ISO("published_at")} AS "publishedAt", ${ISO("scraped_at")} AS "scrapedAt",
  compensation_summary AS "compensationSummary",
  compensation_min::float8 AS "compensationMin", compensation_max::float8 AS "compensationMax",
  compensation_currency AS "compensationCurrency", compensation_interval AS "compensationInterval",
  content_hash AS "contentHash", is_active AS "isActive",
  matched_keywords AS "matchedKeywords", ${SCORE_EXPR} AS score
`;

// No description in bulk queries — halves row size (~440 bytes vs ~940).
const LIST_COLUMNS_BULK = LIST_COLUMNS.replace("COALESCE(description, '') AS description", "'' AS description");

function applyCanonicalNames(jobs: JobWithScore[], canonicalRecord: Record<string, string>): void {
  for (const j of jobs) {
    const key = j.company?.trim().toLowerCase();
    if (key && canonicalRecord[key]) j.company = canonicalRecord[key];
  }
}

// Serves the last successful result when the DB is unreachable. Before a first
// success it throws: an empty list used to pass for a real one, so ?location=India
// returned every job, cached for an hour. Static pages keep their last good render.
function withStaleFallback<T>(fn: () => Promise<T>, emptyFallback: T): () => Promise<T> {
  let last: T | undefined;
  return async () => {
    try {
      last = await fn();
      return last;
    } catch (err) {
      if (EMPTY_ON_DB_ERROR) return emptyFallback;
      if (last === undefined) throw err;
      console.error("Serving the last good result:", err);
      return last;
    }
  };
}

// --- Shared cache (unstable_cache = shared across all Vercel instances, unlike Map) ---

// Every unstable_cache below uses this. An ISR page takes the shortest
// revalidate of anything it reads, so this must stay >= the feed and home
// pages' own revalidate — 300 here kept both re-rendering every 5 minutes.
const CACHE_REVALIDATE = 3600;

// For the lists getCachedJobsPage needs. Next skips an unstable_cache called inside another
// one, so every new search read the whole jobs table again for its places (1.1 s, 5+ when
// several ran at once: the failed searches of 2026-12-27 to 2027-01-01). Goes inside
// unstable_cache, which must still see every caller; the two add up to at most 2 h old.
const shareList = <T>(load: () => Promise<T>) => shareFor(CACHE_REVALIDATE * 1000, load);

// How deep a list can be paged, in jobs. Postgres sorts every row before the offset,
// on disk once that outgrows work_mem: a script that walked 8,500 pages on 2026-12-20
// kept the server's disk busy for hours. Visitors rarely go past job 2,300.
export const MAX_DEPTH = 10_000;

// A search's jobs in order, for all of its pages. Finding and sorting them is nearly all the
// work and the same for every page: five pages asked at once took five connections and up
// to 9 s. About 80 KB for a full list.
const shareRanking = shareByKey<{ ids: number[]; total: number }>(10 * 60 * 1000, 100);

// How many jobs from the top have their repeats moved down.
const REPEATS_DEPTH = 1000;

// Returns plain Record, not Map — unstable_cache requires JSON-serializable return values.
const getCanonicalCompanyNamesRecord = withStaleFallback(unstable_cache(
  shareList(async (): Promise<Record<string, string>> => {
    const { rows } = await query<{ name: string }>("SELECT name FROM companies");
    const record: Record<string, string> = {};
    for (const r of rows) {
      const n = r.name?.trim();
      if (n) record[n.toLowerCase()] = n;
    }
    return record;
  }),
  ["canonical-company-names"],
  { revalidate: CACHE_REVALIDATE }
), {});

// --- Public API ---

// The SQL WHERE conditions for a feed query's filters. `places`: every place label.
function filterSql(f: JobFilters, params: SqlParam[], places: string[]): string[] {
  const wheres = ["is_active = TRUE"];
  if (f.company) wheres.push(`LOWER(TRIM(company)) = LOWER(TRIM(${pushParam(params, f.company)}))`);
  if (f.source?.length) wheres.push(`source = ANY(${pushParam(params, f.source)}::text[])`);
  if (f.remote !== undefined) wheres.push(`remote = ${pushParam(params, f.remote)}`);
  if (f.departments?.length) wheres.push(`department_group = ANY(${pushParam(params, f.departments)}::text[])`);
  // Place labels the scraper stored (src/normalize/places.js), already checked by
  // /api/jobs: "India" matches every job in an Indian city. GIN: idx_jobs_active_places.
  if (f.locations?.length) wheres.push(`places && ${pushParam(params, f.locations)}::text[]`);
  // Full-text over title/company/department/location/description: whole
  // words, any order, plus websearch syntax — "exact phrase", -exclude, or.
  // Only through searchQuery, whose settings keep every search on the GIN
  // index. Terms FTS itself mangles (symbols, short acronym-like terms) fall
  // back to a literal title match instead — see buildSearchSql.
  if (f.search) wheres.push(buildSearchSql(params, f.search, places));
  if (f.tags?.length) wheres.push(`matched_keywords @> ${pushParam(params, f.tags.map((t) => t.toLowerCase()))}::text[]`);
  // Any shared tag (&&, on the same GIN index), unlike tags' all-of (@>).
  if (f.match?.length) wheres.push(`matched_keywords && ${pushParam(params, f.match)}::text[]`);
  // min_years is NULL when the job doesn't say: those stay in.
  if (f.maxYears !== undefined) wheres.push(`COALESCE(min_years, 0) <= ${pushParam(params, f.maxYears)}`);
  if (f.minScore !== undefined) wheres.push(`${SCORE_EXPR} >= ${pushParam(params, f.minScore)}`);
  return wheres;
}

// Paginated/filtered result sets are small (<=100 stripped rows, well under
// the 2MB data-cache limit) — shared across all Vercel instances like
// the other lookups in this file, cutting DB round trips for repeat filter
// combos against the fixed-capacity self-hosted Postgres box.
const getCachedJobsPage = unstable_cache(
  async (
    filters: JobFilters,
    page: number,
    limit: number
  ): Promise<PaginatedResult<JobWithScore>> => {
  const offset = (page - 1) * limit;

  const params: SqlParam[] = [];
  // Without the list of places a search still works, on the text alone.
  const places = filters.search ? await getLocations().catch(() => []) : [];
  const wheres = filterSql(filters, params, places);
  const employment = filters.employmentType
    ? employmentTypeSql(params, filters.employmentType, await getEmploymentSpellings())
    : undefined;
  if (employment) wheres.push(employment.where);

  let from = `jobs WHERE ${wheres.join(" AND ")}`;
  if (filters.company) {
    // A job_id can exist under several company-name variants: list it once,
    // preferring the row stored under the exact name.
    from = `(SELECT DISTINCT ON (job_id) * FROM ${from}
      ORDER BY job_id, CASE WHEN TRIM(company) = TRIM(${pushParam(params, filters.company)}) THEN 0 ELSE 1 END, published_at DESC NULLS LAST) j`;
  }

    // Own copy of params: the relevance rank adds one only the data query
    // uses, and an unused param would break the COUNT query.
    const dataParams: SqlParam[] = [...params];
    const byDate = filters.sort === "newest" || filters.sort === "oldest";
    const order: string[] = [];
    if (filters.sort === "newest") {
      // No NULLS LAST: idx_jobs_active_published isn't built that way, and every live job has a date.
      order.push("published_at DESC", "id DESC");
    } else if (filters.sort === "oldest") {
      order.push("published_at ASC NULLS LAST", "id DESC");
    } else {
      // With an experience or job type filter, jobs that say they fit come before ones
      // that don't say. A resume match puts the jobs sharing the most of its tags first.
      // When searching, best text match first, then the usual score.
      if (employment?.unknownLast) order.push(employment.unknownLast);
      if (filters.maxYears !== undefined) order.push("(min_years IS NULL)");
      if (filters.match?.length) {
        order.push(`cardinality(ARRAY(SELECT unnest(matched_keywords) INTERSECT SELECT unnest(${pushParam(dataParams, filters.match)}::text[]))) DESC`);
      }
      if (filters.search) order.push(...searchOrderSql(dataParams, filters.search, places, filters.near));
      order.push(`${SCORE_EXPR} DESC`, "published_at DESC", "id DESC");
    }

    let scored: JobWithScore[];
    let total: number;
    if (filters.search) {
      const ranking = await shareRanking(JSON.stringify({ ...filters, page: undefined, limit: undefined }), async () => {
        // The keys are worked out in a subquery of their own (OFFSET 0 keeps it one), where
        // Postgres splits them over its workers and only they are counted and sorted: 1.6 s
        // instead of 3.3 s for "manager", 380K jobs.
        const direction = / (DESC|ASC NULLS LAST)$/;
        const keys = order.map((key, i) => `${key.replace(direction, "")} AS k${i}`);
        const byKeys = order.map((key, i) => `k${i}${key.match(direction)?.[0] ?? ""}`);
        const ranked = `WITH ranked AS (
            SELECT id, total, ROW_NUMBER() OVER () AS place
            FROM (SELECT id, COUNT(*) OVER ()::int AS total
                  FROM (SELECT id, ${keys.join(", ")} FROM ${from} OFFSET 0) matches
                  ORDER BY ${byKeys.join(", ")} LIMIT ${MAX_DEPTH}) sorted)`;
        // An employer's other copies of a job (one per city: 19 of the first 20 for "remote
        // react developer") come after the other jobs of the first thousand.
        const { rows } = await searchQuery<{ ids: number[] | null; total: number | null }>(
          byDate
            ? `${ranked} SELECT array_agg(id ORDER BY place) AS ids, MAX(total) AS total FROM ranked`
            : `${ranked}
               SELECT array_agg(id ORDER BY place > ${REPEATS_DEPTH}, copy > 1, place) AS ids, MAX(total) AS total
               FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY job ORDER BY place) AS copy
                     FROM (SELECT *, CASE WHEN place <= ${REPEATS_DEPTH} THEN
                             (SELECT lower(concat_ws(' | ', company, title)) FROM jobs WHERE jobs.id = ranked.id) END AS job
                           FROM ranked) named) copies`,
          dataParams
        );
        return { ids: rows[0].ids ?? [], total: rows[0].total ?? 0 };
      });
      total = ranking.total;
      scored = (await query<JobWithScore>(
        `SELECT ${LIST_COLUMNS_BULK}
         FROM unnest($1::int[]) WITH ORDINALITY AS hits (hit, place) JOIN jobs ON jobs.id = hit
         ORDER BY place`,
        [ranking.ids.slice(offset, offset + limit).map(String)]
      )).rows;
    } else {
      // Two queries: the indexes give the count or the order, not both.
      const pageSql = `ORDER BY ${order.join(", ")} LIMIT ${pushParam(dataParams, limit)} OFFSET ${pushParam(dataParams, offset)}`;
      const [page, count] = await Promise.all([
        feedQuery<JobWithScore>(`SELECT ${LIST_COLUMNS_BULK} FROM ${from} ${pageSql}`, dataParams),
        feedQuery<{ count: string }>(`SELECT COUNT(*) FROM ${from}`, params),
      ]);
      scored = page.rows;
      total = Number(count.rows[0]?.count ?? 0);
    }
    // Only tidies the spelling of company names, so the jobs don't wait on it succeeding.
    const canonicalRecord = await getCanonicalCompanyNamesRecord().catch((err) => {
      console.error("Company names not tidied:", err);
      return {};
    });
    applyCanonicalNames(scored, canonicalRecord);

    return { data: scored, total, page, totalPages: Math.ceil(Math.min(total, MAX_DEPTH) / limit) };
  },
  // v8: the order of search results changed — don't serve v7's result sets.
  ["jobs-page-v8"],
  { revalidate: CACHE_REVALIDATE }
);

// Throws when the DB fails: returned as an empty page, a failed search read "No jobs
// match", was cached for an hour and never showed up in a log.
export async function getJobs(
  filters: JobFilters = {}
): Promise<PaginatedResult<JobWithScore>> {
  const page = filters.page || 1;
  const limit = Math.min(filters.limit || 40, 100);
  const empty = { data: [], total: 0, page, totalPages: 0 };
  if ((page - 1) * limit >= MAX_DEPTH) return empty;
  try {
    return await getCachedJobsPage(filters, page, limit);
  } catch (err) {
    if (EMPTY_ON_DB_ERROR) return empty;
    throw err;
  }
}

// Throws when the DB is unreachable: the ISR job page then keeps serving its
// last good render instead of caching a 404 for a job that exists.
// A job_id can exist under several company names: the open copy, like getJobsByIds. The
// closed one showed "no longer available" for 419 open jobs (2026-12).
export async function getJobById(jobId: string): Promise<JobDetail | null> {
  const { rows } = await query<JobDetail>(
    `SELECT ${LIST_COLUMNS}, department_group AS "departmentGroup", min_years AS "minYears",
       ${ANNUAL_MIDPOINT} AS "annualMidpoint", location_raw AS "locationRaw", places
     FROM jobs WHERE job_id = $1 ORDER BY is_active DESC, updated_at DESC LIMIT 1`,
    [jobId]
  );
  return rows[0] ?? null;
}

// One small result shared by the report and all job pages. A new UTC date
// changes the cache key without shortening the job pages' own ISR lifetime.
const cachedReport = unstable_cache(async (asOf: string): Promise<HiringReport> => {
  const skills = [...rulesData.tags, "python", "react", "node", "typescript", "javascript"];
  const { rows } = await feedQuery<Omit<HiringReport, "asOf">>(REPORT_SQL, [`${asOf}T00:00:00Z`, skills, TECH_GROUPS]);
  return { asOf, ...rows[0] };
}, ["hiring-report-2"], { revalidate: 86400 });

// Keep today's snapshot even if heavy job traffic evicts it from Next's 50 MB cache.
let today: HiringReport | undefined;
export const getHiringReport = withStaleFallback(shareFor(0, async () => {
  const asOf = new Date().toISOString().slice(0, 10);
  if (today?.asOf !== asOf) today = await cachedReport(asOf);
  return today;
}), null);

// No is_active filter — this backs the Applied/Ignored pages, which must
// still show a job someone marked before it closed (JobRow flags !isActive
// as "Closed" rather than silently dropping it from the list). DISTINCT ON:
// a job_id can exist under several company-name variants — show one,
// preferring a still-active copy.
export async function getJobsByIds(jobIds: string[]): Promise<JobWithScore[]> {
  if (jobIds.length === 0) return [];
  // The stored score and tags, like the feed: re-scoring here ran on the blanked description
  // and gave lower scores and fewer tags than the same job shows in the feed.
  const { rows } = await query<JobWithScore>(
    `SELECT DISTINCT ON (job_id) ${LIST_COLUMNS_BULK}
     FROM jobs
     WHERE job_id = ANY($1::text[])
     ORDER BY job_id, is_active DESC, updated_at DESC`,
    [jobIds]
  );
  return rows;
}

export const getCompanies = withStaleFallback(unstable_cache(
  async (): Promise<string[]> => {
    const [companiesRes, jobsRes] = await Promise.all([
      query<{ name: string }>("SELECT name FROM companies ORDER BY name"),
      query<{ company: string }>(
        "SELECT DISTINCT company FROM jobs WHERE is_active = TRUE ORDER BY company"
      ),
    ]);
    // A map, not a .find() per job company: at 17K x 18K names (2026-11) that was
    // ~300M string comparisons per refresh.
    const dbNameByLower = new Map<string, string>();
    for (const c of companiesRes.rows) {
      const k = c.name.trim().toLowerCase();
      if (!dbNameByLower.has(k)) dbNameByLower.set(k, c.name.trim());
    }
    const canonicalByLower = new Map<string, string>();
    for (const r of jobsRes.rows) {
      const raw = r.company.trim();
      const k = raw.toLowerCase();
      if (!k) continue;
      const canonical = dbNameByLower.get(k) ?? raw;
      if (!canonicalByLower.has(k)) canonicalByLower.set(k, canonical);
    }
    return Array.from(canonicalByLower.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base" })
    );
  },
  ["companies-list"],
  { revalidate: CACHE_REVALIDATE }
), []);

// The feed's company dropdown: every company (17K by 2026-11) put ~900 KB of <option>s
// into each feed page. The ones with the most live jobs, alphabetical; any other
// company is still one search or ?company= link away.
export const getTopCompanies = withStaleFallback(unstable_cache(
  async (): Promise<string[]> => {
    const { rows } = await query<{ company: string }>(
      `SELECT MIN(TRIM(company)) AS company FROM jobs WHERE is_active = TRUE
       GROUP BY LOWER(TRIM(company)) ORDER BY COUNT(*) DESC LIMIT 300`
    );
    return rows.map((r) => r.company).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  },
  ["top-companies"],
  { revalidate: CACHE_REVALIDATE }
), []);

export const getStats = withStaleFallback(unstable_cache(
  async (): Promise<{ total: number; companies: number }> => {
    // GROUP BY hashes the ~18K names; COUNT(DISTINCT) sorted all 518K rows (15 s vs 5 s, 2026-11).
    const { rows } = await query(
      `SELECT COALESCE(SUM(n), 0)::int AS total, COUNT(*)::int AS companies
       FROM (SELECT COUNT(*) AS n FROM jobs WHERE is_active = TRUE GROUP BY LOWER(TRIM(company))) t`
    );
    return rows[0] as { total: number; companies: number };
  },
  ["stats"],
  { revalidate: CACHE_REVALIDATE }
), { total: 0, companies: 0 });

// Home page's Ashby-specific FAQ copy: getStats counts every platform (1061 vs
// ~590 Ashby companies). Lowercased names, companies with live Ashby jobs only;
// EXISTS probes idx_jobs_company_jobid per company instead of scanning jobs.
export const getAshbyCompanies = withStaleFallback(unstable_cache(
  async (): Promise<string[]> => {
    const { rows } = await query<{ name: string }>(
      `SELECT DISTINCT LOWER(TRIM(c.name)) AS name FROM companies c
       WHERE c.source = 'ashby' AND EXISTS (
         SELECT 1 FROM jobs j WHERE j.company = c.name AND j.source = 'ashby' AND j.is_active = TRUE
       )`
    );
    return rows.map((r) => r.name);
  },
  ["ashby-companies"],
  { revalidate: CACHE_REVALIDATE }
), []);

export const getUserCount = withStaleFallback(unstable_cache(
  async (): Promise<number> => {
    const { rows } = await query<{ count: number }>(`SELECT COUNT(*)::int AS count FROM users`);
    return rows[0]?.count ?? 0;
  },
  ["user-count"],
  { revalidate: CACHE_REVALIDATE }
), 0);

// Every place a live job is in ("Bengaluru (India)", "Karnataka (India)", "India"),
// the ones with the most jobs first. What /api/jobs accepts as ?location=.
export const getLocations = withStaleFallback(unstable_cache(
  shareList(async (): Promise<string[]> => {
    // Grouped by the whole array first (42K of them for 850K jobs): 1.3 s instead of 5-6,
    // which every first search after a deploy waits for.
    const { rows } = await query<{ place: string }>(
      `SELECT place
       FROM (SELECT places, COUNT(*) AS jobs FROM jobs WHERE is_active = TRUE GROUP BY places) AS sets,
            unnest(places) AS place
       GROUP BY place ORDER BY SUM(jobs) DESC`
    );
    return rows.map((r) => r.place);
  }),
  ["places-list"],
  { revalidate: CACHE_REVALIDATE }
), []);

// Every way the sources spell a job type; see employment-type.ts.
const getEmploymentSpellings = withStaleFallback(unstable_cache(
  shareList(async (): Promise<string[]> => {
    const { rows } = await query<{ type: string }>(
      "SELECT DISTINCT employment_type AS type FROM jobs WHERE is_active = TRUE AND employment_type IS NOT NULL"
    );
    return rows.map((r) => r.type);
  }),
  ["employment-spellings"],
  { revalidate: CACHE_REVALIDATE }
), []);

// The feed's location dropdown: the 1000 places with the most live jobs, so the
// page stays small; a ?location= link to any other place still works.
export async function getTopLocations(): Promise<string[]> {
  return (await getLocations()).slice(0, 1000).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

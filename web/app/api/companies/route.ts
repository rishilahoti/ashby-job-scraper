import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
// Reuses the scraper's own adapters (single source of truth for normalize logic —
// see src/normalize/adapters/*.js) instead of a second, hand-kept-in-sync copy here.
import { ADAPTERS, normalizeJob } from "../../../../src/normalize";
// The scraper's own fetch layer, with one try and a 15 s timeout: this route is public.
import { fetchJobBoard, FetchError } from "../../../../src/fetch/client";
// Same shared scoring core src/store/jobs.js's upsertJob uses — without this,
// jobs added here got base_score 0 and no matched_keywords until their content
// next changed and the scraper's own upsertJob happened to recompute them.
import { computeStoredScore } from "../../../../src/intelligence/rules-engine";
import { departmentGroup } from "../../../../src/normalize/departments";
import rules from "../../../../src/config/rules.json";
import { getClientIp, isRateLimited } from "@/lib/rate-limit";
import { readJson } from "@/lib/read-json";
import { PROVIDER_NAMES, matchBoardUrl } from "@/lib/providers";
import type { Job } from "@/lib/types";

type Source = keyof typeof ADAPTERS;
const SOURCES = Object.keys(ADAPTERS) as Source[];

type NormalizedJob = Omit<Job, "id" | "isActive"> & { minYears?: number | null };

// SmartRecruiters/Workday identifiers are case-sensitive (e.g. "BMWDealerCareers",
// "NVIDIAExternalCareerSite") — every other source's slug is lowercase-insensitive,
// so this stays a small exception rather than changing the default behavior everywhere.
const CASE_SENSITIVE_SLUG_SOURCES: Source[] = ["smartrecruiters", "workday"];

function extractSlugAndSource(
  input: string,
  explicitSource?: string
): { slug: string; source: Source } | null {
  const trimmed = input.trim();

  const board = matchBoardUrl(trimmed);
  if (board) {
    const slug = CASE_SENSITIVE_SLUG_SOURCES.includes(board.source) ? board.slug : board.slug.toLowerCase();
    return { slug, source: board.source };
  }

  if (/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    const source = SOURCES.includes(explicitSource as Source)
      ? (explicitSource as Source)
      : "ashby";
    const slug = CASE_SENSITIVE_SLUG_SOURCES.includes(source) ? trimmed : trimmed.toLowerCase();
    return { slug, source };
  }

  return null;
}

// Unauthenticated and, per job board, does up to 10 fetches (Workday's pages)
// plus one upsert query per job against a 3-connection pool — an IP looping
// this endpoint against big boards can tie up the pool for everyone else.
const IP_MAX_REQUESTS = 5;
const IP_WINDOW_MINUTES = 10;

export async function POST(request: NextRequest) {
  try {
    if (await isRateLimited("add-company-ip", getClientIp(request), IP_MAX_REQUESTS, IP_WINDOW_MINUTES)) {
      return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
    }

    const [body, error] = await readJson<{ url?: string; slug?: string; source?: string }>(request);
    if (error) return error;
    const rawInput: string = body.url || body.slug || "";

    const parsed = extractSlugAndSource(rawInput, body.source);
    if (!parsed) {
      return NextResponse.json(
        {
          error: `Invalid input. Provide a job board URL (${PROVIDER_NAMES.join(", ")}) or a slug.`,
        },
        { status: 400 }
      );
    }
    const { slug, source } = parsed;

    const existingBySlug = await query(
      `SELECT id, name, slug
       FROM companies
       WHERE LOWER(slug) = LOWER($1) AND source = $2
       ORDER BY last_scraped_at DESC NULLS LAST, id DESC
       LIMIT 1`,
      [slug, source]
    );
    const existingRow = existingBySlug.rows[0];

    let result: { jobs: unknown[]; name: string | null; truncated?: boolean };
    try {
      result = await fetchJobBoard(slug, source, { maxRetries: 1, timeoutMs: 15000 });
    } catch (err) {
      if (!(err instanceof FetchError)) throw err;
      if (err.statusCode === 404) {
        return NextResponse.json({ error: `No ${source} job board found for "${slug}". Double-check the URL.` }, { status: 404 });
      }
      const got = err.statusCode >= 400 ? `HTTP ${err.statusCode}` : "no usable response";
      return NextResponse.json({ error: `${source} board returned ${got}` }, { status: 502 });
    }

    const canonicalName: string = existingRow?.name ?? (result.name || slug.charAt(0).toUpperCase() + slug.slice(1));

    if (existingRow) {
      await query("UPDATE companies SET last_scraped_at = NOW() WHERE id = $1", [existingRow.id]);
    } else {
      await query(
        `INSERT INTO companies (name, slug, source, last_scraped_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (slug, source) DO UPDATE SET last_scraped_at = NOW()`,
        [canonicalName, slug, source]
      );
    }

    // Keyed by jobId: a multi-row upsert can't touch the same row twice.
    const byId = new Map<string, NormalizedJob>();
    const adapter = ADAPTERS[source];
    for (const raw of "filterRaw" in adapter ? adapter.filterRaw(result.jobs) : result.jobs) {
      const job = normalizeJob(source, raw, canonicalName) as NormalizedJob | null;
      if (!job) continue;
      // Rippling, Breezy, YC and Wellfound list jobs without descriptions; the scraper fetches them per
      // job (src/diff/index.js). This suffix, the same one it uses, makes it try these.
      if (!job.description && "fetchDescription" in adapter) job.contentHash += ":nodesc";
      byId.set(job.jobId, job);
    }
    const seenJobIds = [...byId.keys()];
    const total = seenJobIds.length;

    // Classified against the pre-write hashes, same as the scraper's
    // detectChanges — RETURNING would only see the just-written hash.
    const { rows: existing } = await query<{ job_id: string; content_hash: string | null }>(
      `SELECT job_id, content_hash FROM jobs WHERE company = $1`,
      [canonicalName]
    );
    const oldHash = new Map(existing.map((r) => [r.job_id, r.content_hash]));
    let inserted = 0;
    let updated = 0;
    let unchanged = 0;
    for (const job of byId.values()) {
      if (!oldHash.has(job.jobId)) inserted++;
      else if (oldHash.get(job.jobId) === job.contentHash) unchanged++;
      else updated++;
    }

    // One multi-row upsert instead of a sequential query per job, which held
    // one of the pool's 3 connections for hundreds of round trips on big boards.
    // ponytail: whole board in one statement; chunk it if a board ever gets
    // big enough for the payload or the trigger's tsvector work to matter.
    if (byId.size > 0) {
      const payload = [...byId.values()].map((job) => ({
        ...job,
        ...computeStoredScore(job, rules),
        departmentGroup: departmentGroup(job.department, job.team, job.title),
      }));
      await query(
        `INSERT INTO jobs (
           job_id, company, source, title, location, team, department,
           employment_type, remote, description,
           apply_url, job_url, published_at, scraped_at,
           compensation_summary, compensation_min, compensation_max,
           compensation_currency, compensation_interval, content_hash, is_active,
           base_score, matched_keywords, department_group, min_years, board
         )
         SELECT "jobId", $2, $3, title, location, team, department,
                "employmentType", remote, description,
                "applyUrl", "jobUrl", "publishedAt", NOW(),
                "compensationSummary", "compensationMin", "compensationMax",
                "compensationCurrency", "compensationInterval", "contentHash", TRUE,
                "baseScore", "matchedKeywords", "departmentGroup", "minYears", $4
         FROM jsonb_to_recordset($1::jsonb) AS r(
           "jobId" text, title text, location text, team text, department text,
           "employmentType" text, remote boolean, description text,
           "applyUrl" text, "jobUrl" text, "publishedAt" timestamptz,
           "compensationSummary" text, "compensationMin" numeric, "compensationMax" numeric,
           "compensationCurrency" text, "compensationInterval" text, "contentHash" text,
           "baseScore" int, "matchedKeywords" text[], "departmentGroup" text, "minYears" smallint
         )
         ON CONFLICT (company, job_id) DO UPDATE SET
           source            = EXCLUDED.source,
           title             = EXCLUDED.title,
           location          = EXCLUDED.location,
           team              = EXCLUDED.team,
           department        = EXCLUDED.department,
           employment_type   = EXCLUDED.employment_type,
           remote            = EXCLUDED.remote,
           -- Rippling and Breezy lists carry no description: keep the one the scraper
           -- fetched, with the hash and the description-based fields that go with it.
           description       = COALESCE(EXCLUDED.description, jobs.description),
           apply_url         = EXCLUDED.apply_url,
           job_url           = EXCLUDED.job_url,
           published_at      = EXCLUDED.published_at,
           scraped_at        = NOW(),
           compensation_summary  = EXCLUDED.compensation_summary,
           compensation_min      = EXCLUDED.compensation_min,
           compensation_max      = EXCLUDED.compensation_max,
           compensation_currency = EXCLUDED.compensation_currency,
           compensation_interval = EXCLUDED.compensation_interval,
           content_hash      = CASE WHEN EXCLUDED.description IS NULL AND jobs.description IS NOT NULL
                                    THEN jobs.content_hash ELSE EXCLUDED.content_hash END,
           is_active         = TRUE,
           base_score        = CASE WHEN EXCLUDED.description IS NULL AND jobs.description IS NOT NULL
                                    THEN jobs.base_score ELSE EXCLUDED.base_score END,
           matched_keywords  = CASE WHEN EXCLUDED.description IS NULL AND jobs.description IS NOT NULL
                                    THEN jobs.matched_keywords ELSE EXCLUDED.matched_keywords END,
           department_group  = EXCLUDED.department_group,
           min_years         = CASE WHEN EXCLUDED.description IS NULL AND jobs.description IS NOT NULL
                                    THEN jobs.min_years ELSE EXCLUDED.min_years END,
           board             = EXCLUDED.board,
           updated_at        = NOW()`,
        [JSON.stringify(payload), canonicalName, source, slug.toLowerCase()]
      );
    }

    // Mirrors src/store/jobs.js markRemovedJobs — without this, a job pulled from a
    // company here and never revisited manually stays is_active=TRUE until the
    // scheduler happens to re-scrape it (last_scraped_at was just bumped above, so
    // that can be delayed indefinitely by repeat manual adds). Not when the list was
    // cut off at the page cap: the jobs past it are still open.
    let removed = 0;
    if (seenJobIds.length > 0 && !result.truncated) {
      const { rowCount } = await query(
        `UPDATE jobs SET is_active = FALSE, updated_at = NOW()
         WHERE company = $1 AND source = $2 AND (board = $4 OR board IS NULL) AND is_active = TRUE
           AND job_id != ALL($3::text[])`,
        [canonicalName, source, seenJobIds, slug.toLowerCase()]
      );
      removed = rowCount ?? 0;
    }

    return NextResponse.json({
      success: true,
      company: canonicalName,
      slug,
      source,
      alreadyExisted: !!existingRow,
      jobs: { total, inserted, updated, unchanged, removed },
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}

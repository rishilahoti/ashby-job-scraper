const { logger, delay } = require('../utils');
const { fetchJobBoard } = require('../fetch/client');
const { fetchText } = require('../normalize/shared');
const fs = require('fs');
const { loadRegistry, isValidSlug, SUPPORTED_SOURCES } = require('../sources');
const store = require('../store');

// Domains here share one hosted job-board domain with a path-based company slug
// (jobs.ashbyhq.com/{slug}), which is what slugFromCrawledUrl()'s path-segment
// extraction assumes — confirmed indexed by Common Crawl and CCBot-permitted in
// robots.txt for all four. Lever explicitly blocks CCBot in robots.txt, so it has
// no free crawl index to query and isn't supported here (use search-engine
// `site:jobs.lever.co` queries for that one instead).
const CDX_DOMAINS = {
  ashby: 'jobs.ashbyhq.com',
  greenhouse: 'job-boards.greenhouse.io',
  workable: 'apply.workable.com',
  smartrecruiters: 'jobs.smartrecruiters.com',
  rippling: 'ats.rippling.com',
  // wellfound.com/company/{slug}: the slug is the second segment.
  wellfound: 'wellfound.com/company',
};

// These give each company its own subdomain (acme.recruitee.com) instead of a
// path slug.
const CDX_SUBDOMAIN_DOMAINS = {
  recruitee: 'recruitee.com',
  teamtailor: 'teamtailor.com',
  pinpoint: 'pinpointhq.com',
  workday: 'myworkdayjobs.com',
  keka: 'keka.com',
  personio: 'jobs.personio.de',
  breezy: 'breezy.hr',
};

// Bounds the requests per run if one of those indexes ever balloons.
const MAX_CDX_PAGES = 10;

// The providers' own sites on those domains, not company boards.
const RESERVED_SUBDOMAINS = new Set(['www', 'app', 'api', 'auth', 'blog', 'docs', 'help', 'jobs', 'status', 'support']);

// Paths on jobs.ashbyhq.com that are Ashby app routes, not company slugs (see its robots.txt).
const ASHBY_RESERVED_PATHS = new Set(['meeting', 'b', 'api']);

// SmartRecruiters company identifiers are case-sensitive (e.g. "BMWDealerCareers") —
// every other source's slug is lowercase-insensitive. Mirrors the same exception in
// web/app/api/companies/route.ts's manual "+Add" flow.
const CASE_SENSITIVE_SOURCES = new Set(['smartrecruiters']);

const VERIFY_CONCURRENCY = 5;
const VERIFY_DELAY_MS = 300;

// Common Crawl's index server sheds load with 502/503/504s and dropped
// connections. From a GitHub runner it started refusing every request after
// about 8 in two minutes (2026-10-07), and 5-10s retries all failed. It wants
// clients to slow down, so wait 15s, 30s, then 60s, or as long as Retry-After asks.
// About half of all requests fail on any day (2026-12), and 4 tries lost 1-4 sources a run.
const CDX_ATTEMPTS = 8;

async function fetchCdx(url, signal) {
  let lastError;
  for (let attempt = 1; attempt <= CDX_ATTEMPTS; attempt++) {
    let waitMs = Math.min(15000 * 2 ** (attempt - 1), 60000);
    try {
      const res = await fetch(url, { signal });
      if (res.ok) return await res.text();
      lastError = new Error(`Common Crawl returned HTTP ${res.status}`);
      const retryAfter = Number(res.headers.get('retry-after'));
      if (retryAfter > 0) waitMs = Math.min(retryAfter, 120) * 1000;
    } catch (err) {
      signal.throwIfAborted();
      lastError = err;
    }
    if (attempt < CDX_ATTEMPTS) {
      logger.warn(`Common Crawl request failed (${lastError.message}); retrying in ${waitMs / 1000}s`);
      await delay(waitMs, undefined, { signal });
    }
  }
  throw lastError;
}

async function getLatestCdxIndexId(signal) {
  const data = JSON.parse(await fetchCdx('https://index.commoncrawl.org/collinfo.json', signal));
  return data[0].id;
}

// The company identifier a crawled URL points at, in the form fetchJobBoard
// expects, or null if it isn't a company board.
function slugFromCrawledUrl(source, rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }

  let slug;
  const subdomainDomain = CDX_SUBDOMAIN_DOMAINS[source];
  if (!subdomainDomain) {
    const segments = url.pathname.split('/').filter(Boolean);
    // Some Rippling board URLs start with a locale (/en-GB/acme/jobs) or /embed.
    if (source === 'rippling' && /^([a-z]{2}-[a-z]{2}|embed)$/i.test(segments[0] ?? '')) segments.shift();
    if (source === 'wellfound' && segments.shift() !== 'company') return null;
    slug = segments[0];
  } else {
    if (!url.hostname.endsWith(`.${subdomainDomain}`)) return null;
    const labels = url.hostname.slice(0, -subdomainDomain.length - 1).split('.');
    if (source === 'workday') {
      // acme.wd5.myworkdayjobs.com/en-US/Careers/job/... — the site is the
      // first path segment after an optional locale.
      const segments = url.pathname.split('/').filter(Boolean);
      const site = /^[a-z]{2}(-[a-z]{2})?$/i.test(segments[0] ?? '') ? segments[1] : segments[0];
      if (labels.length !== 2 || !/^wd\d+$/.test(labels[1]) || !site) return null;
      slug = `${labels[0]}/${labels[1]}/${site}`;
    } else if (source === 'teamtailor' && labels.length === 2 && labels[1] === 'na') {
      slug = labels.join('.');
    } else {
      if (labels.length !== 1 || RESERVED_SUBDOMAINS.has(labels[0])) return null;
      // Every Keka customer has acme.keka.com (its HR app); only /careers is a job board.
      if (source === 'keka' && !url.pathname.toLowerCase().startsWith('/careers')) return null;
      slug = labels[0];
    }
  }

  if (!slug) return null;
  if (!CASE_SENSITIVE_SOURCES.has(source)) slug = slug.toLowerCase();
  if (source === 'ashby' && ASHBY_RESERVED_PATHS.has(slug)) return null;
  // Common Crawl URLs occasionally decode into garbage (stray punctuation from a
  // query string bleeding into the path) — the registry's own slug rule rejects
  // those before they ever hit the live API.
  return isValidSlug(slug, source) ? slug : null;
}

// Common Crawl's CDX API returns newline-delimited JSON, one crawled URL per line.
async function fetchCandidateSlugs(source, cdxLimit = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(cdxLimit) || cdxLimit < 1) throw new Error('--cdx-limit must be a positive integer');
  // Two CDX sources, their verification and YC share a 75-minute workflow.
  const signal = AbortSignal.timeout(20 * 60 * 1000);
  const indexId = await getLatestCdxIndexId(signal);
  const endpoint = `https://index.commoncrawl.org/${indexId}-index`;
  const domain = CDX_SUBDOMAIN_DOMAINS[source];
  const url = domain ? `*.${domain}` : `${CDX_DOMAINS[source]}/*`;
  const query = new URLSearchParams({ url, output: 'json', fl: 'url' });
  const { pages } = JSON.parse(await fetchCdx(`${endpoint}?${query}&showNumPages=true`, signal));
  if (!Number.isSafeInteger(pages) || pages < 0) throw new Error('Invalid Common Crawl page count');

  // CDX is alphabetical. Spread reads over the whole index and shift one
  // page each week so even 29 pages fit in three weekly runs.
  const count = Math.min(pages, MAX_CDX_PAGES);
  const week = Math.floor(Date.now() / (7 * 86400000));
  const slugs = new Set();
  let scanned = 0;
  for (let i = 0; i < count && scanned < cdxLimit; i++) {
    const page = pages <= count ? i : (Math.floor(i * pages / count) + week) % pages;
    let body;
    try {
      body = await fetchCdx(`${endpoint}?${query}&page=${page}`, signal);
    } catch (err) {
      if (!scanned && (signal.aborted || i === count - 1)) throw err;
      logger.warn(`Skipping Common Crawl page ${page + 1}/${pages} for ${source}: ${err.message}`);
      if (signal.aborted) break;
      continue;
    }
    for (const line of body.split('\n')) {
      if (!line.trim()) continue;
      if (scanned >= cdxLimit) break;
      scanned++;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      const slug = slugFromCrawledUrl(source, entry.url);
      if (slug) slugs.add(slug);
    }
  }
  return [...slugs];
}

// YC's company directory searches a public Algolia index with a short-lived
// key printed in the page. Algolia returns at most 1,000 hits per query and
// over 1,400 YC companies are hiring, so it is read one batch at a time
// (the biggest has under 100).
async function fetchYcHiringCompanies() {
  const page = await fetchText('https://www.ycombinator.com/companies');
  const [, app, key] = /AlgoliaOpts = \{"app":"([^"]+)","key":"([^"]+)"/.exec(page) ?? [];
  if (!app) throw new Error("No Algolia key on YC's company directory");

  const search = async (params) => {
    const res = await fetch(`https://${app}-dsn.algolia.net/1/indexes/YCCompany_production/query`, {
      method: 'POST',
      headers: { 'X-Algolia-Application-Id': app, 'X-Algolia-API-Key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ params: new URLSearchParams(params).toString() }),
    });
    if (!res.ok) throw new Error(`YC's Algolia search returned HTTP ${res.status}`);
    return res.json();
  };

  const { facets } = await search({ filters: 'isHiring:true', hitsPerPage: 0, facets: '["batch"]', maxValuesPerFacet: 1000 });
  const names = new Map();
  for (const batch of Object.keys(facets?.batch ?? {})) {
    const { hits } = await search({
      filters: `isHiring:true AND batch:"${batch}"`,
      hitsPerPage: 1000,
      attributesToRetrieve: '["slug","name"]',
    });
    for (const { slug, name } of hits) {
      if (isValidSlug(slug?.toLowerCase(), 'yc')) names.set(slug.toLowerCase(), name || '');
    }
  }
  return names;
}

// Lowercased, as upsertCompany stores them, whatever the source.
async function getKnownSlugs(source) {
  const known = new Set();
  for (const c of loadRegistry()) {
    if ((c.source || 'ashby') === source) known.add(c.slug.toLowerCase());
  }
  const pool = store.getPool();
  const { rows } = await pool.query('SELECT slug FROM companies WHERE source = $1', [source]);
  for (const row of rows) known.add(row.slug.toLowerCase());
  return known;
}

// The slug, capitalized — minus Workday's wdHost/site segments and
// Teamtailor's region suffix, which aren't part of the company's name.
function companyName(slug, source) {
  const name = source === 'workday' ? slug.split('/')[0] : slug.replace(/\.na$/, '');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// Verifies each unverified slug against the live posting API and, if it has
// open jobs, records it — either printed (--dry-run) or upserted into the
// companies table, which getEnabledCompaniesWithDb() already picks up on the
// next scrape run without any registry.json edit.
async function verifyAndAdd(slugs, source, { dryRun, names = new Map() }) {
  let added = 0;
  let checked = 0;

  for (let i = 0; i < slugs.length; i += VERIFY_CONCURRENCY) {
    const batch = slugs.slice(i, i + VERIFY_CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map(async (slug) => {
        const data = await fetchJobBoard(slug, source);
        return { slug, jobCount: data.jobs.length };
      })
    );

    for (const r of results) {
      checked++;
      if (r.status !== 'fulfilled' || r.value.jobCount === 0) continue;
      const { slug, jobCount } = r.value;
      if (dryRun) {
        logger.info(`[dry-run] would add "${slug}" (${source}, ${jobCount} jobs)`);
      } else {
        await store.upsertCompany(names.get(slug) || companyName(slug, source), slug, source);
        logger.info(`Added "${slug}" (${source}, ${jobCount} jobs)`);
      }
      added++;
    }

    if (i + VERIFY_CONCURRENCY < slugs.length) await delay(VERIFY_DELAY_MS);
  }

  return { checked, added };
}

// A board list someone else published: one board per line, "slug" or
// "slug<TAB>Company Name". Workday slugs are tenant/wdHost/site.
function readSlugFile(file, source) {
  const names = new Map();
  for (const line of fs.readFileSync(file, 'utf-8').split(/\r?\n/)) {
    const [rawSlug, name] = line.split('\t').map((s) => s.trim());
    const slug = CASE_SENSITIVE_SOURCES.has(source) ? rawSlug : rawSlug.toLowerCase();
    if (isValidSlug(slug, source)) names.set(slug, name || '');
  }
  return names;
}

async function discoverCompanies({ source, cdxLimit, verifyLimit = 1000, dryRun = false, fromFile }) {
  const crawled = CDX_DOMAINS[source] ?? (CDX_SUBDOMAIN_DOMAINS[source] && `*.${CDX_SUBDOMAIN_DOMAINS[source]}`);
  // YC's boards come from its own company directory, not Common Crawl.
  if (fromFile ? !SUPPORTED_SOURCES.includes(source) : !crawled && source !== 'yc') {
    const supported = fromFile ? SUPPORTED_SOURCES : [...Object.keys(CDX_DOMAINS), ...Object.keys(CDX_SUBDOMAIN_DOMAINS), 'yc'];
    throw new Error(`Unsupported source "${source}" — must be one of: ${supported.join(', ')}`);
  }

  let candidates;
  let names;
  if (fromFile) {
    names = readSlugFile(fromFile, source);
    candidates = [...names.keys()];
  } else if (source === 'yc') {
    names = await fetchYcHiringCompanies();
    candidates = [...names.keys()];
  } else {
    logger.info(`Fetching crawled URLs for ${crawled} from Common Crawl...`);
    candidates = await fetchCandidateSlugs(source, cdxLimit);
  }
  logger.info(`${candidates.length} unique candidate slugs found`);

  await store.initDb();
  const known = await getKnownSlugs(source);
  const unknown = candidates.filter((s) => !known.has(s.toLowerCase()));
  logger.info(`${unknown.length} are not already tracked — verifying up to ${verifyLimit} of them live`);

  // A rejected slug stays unknown. Avoid spending the same verification
  // budget on the first alphabetic rejects each week. Keep file order.
  if (crawled && !fromFile && unknown.length > verifyLimit) {
    for (let i = 0; i < verifyLimit; i++) {
      const j = i + Math.floor(Math.random() * (unknown.length - i));
      [unknown[i], unknown[j]] = [unknown[j], unknown[i]];
    }
  }
  const toVerify = unknown.slice(0, verifyLimit);
  const { checked, added } = await verifyAndAdd(toVerify, source, { dryRun, names });

  logger.info(`Checked ${checked} candidates — ${added} confirmed active and ${dryRun ? 'would be added' : 'added'}`);
  return { candidates: candidates.length, unknown: unknown.length, checked, added };
}

module.exports = { discoverCompanies, slugFromCrawledUrl, readSlugFile, fetchCandidateSlugs };

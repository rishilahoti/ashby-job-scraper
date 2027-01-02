const config = require('../config');
const { logger, delay } = require('../utils');
const { getEnabledCompaniesWithDb, getDueCompanies } = require('../sources');
const { fetchJobBoard, FetchError } = require('../fetch/client');
const { normalizeResponse } = require('../normalize');
// Not in normalize/index.js: the web app's +Add route imports that, and places.js
// loads a 140 MB gazetteer. +Added jobs get their places on the next scrape.
const { tagPlaces } = require('../normalize/places');
const { fetchDetail } = require('../normalize/adapters/workday');
const store = require('../store');
const { detectChanges } = require('../diff');
const intelligence = require('../intelligence');
const { printRunSummary } = require('../notify/cli');
const { generateReport } = require('../notify/markdown');
const { runDigest, lastDigestAt } = require('../digest');

// 12, not 16: with YC and Wellfound in their own lanes no slow board holds a
// worker back, and the other hosts have rate limits too.
const CONCURRENCY = 12;
// Sources that get their own lane beside the rest, and how many of their boards
// are in flight. Workday boards are up to 10 sequential pages of ~1 s each; at 8
// at once its Cloudflare 429ed ~120 boards a night, all after 40 minutes of it
// (2026-12-10/13/14), so 5. YC is paced per request (paceHost), so its boards
// would only sit in the shared pool's workers waiting: ~2 h for 1,442 boards,
// which now sets the run's length (ends ~02:00 UTC, before the 03:30 post).
// Wellfound is paced too: ~1 h for 1,392 boards.
const LANES = { workday: 5, yc: 2, wellfound: 2 };
// A job unseen this many days is hidden (see deactivateUnseenJobs). One more
// than the 3 we mean: touchJobs refreshes a job's scraped_at every other day.
const UNSEEN_DAYS = 4;
// Longer where only the first pages of a board are read: newer jobs push open ones
// off the list. Of 14 Workday jobs hidden at 4 days on 2026-12-22 (15,000 that
// night), 11 were still open.
const UNSEEN_DAYS_CAPPED = 14;

// Advisory lock keys.
const RUN_LOCK = 20260420;
const DIGEST_LOCK = 20260421;

let scraping = false;

// Runs fn over items with `limit` of them in flight at once. Unlike fixed
// batches, one slow board doesn't hold up the next 15. A rejected item is
// logged and skipped, so the pool only returns (and runPipeline only releases
// its lock) once every worker is done.
async function runPool(items, limit, fn) {
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      try {
        results.push(...await fn(item));
      } catch (err) {
        logger.error(`Pipeline error for ${item.company}: ${err.message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// Boards a provider answers with 429 are added to `rateLimited`.
async function scrapeCompany(company, rateLimited) {
  const source = company.source || 'ashby';
  const runId = await store.startScrapeRun(company.company);
  try {
    await store.upsertCompany(company.company, company.slug, source);

    const rawData = await fetchJobBoard(company.slug, source);
    const normalizedJobs = normalizeResponse(rawData, company.company, source);
    tagPlaces(normalizedJobs);
    const changes = await detectChanges(normalizedJobs, company.company, source, company.slug, rawData.truncated);

    const inserted = changes.filter(c => c.type === 'JOB_NEW').length;
    const updated  = changes.filter(c => c.type === 'JOB_UPDATED').length;
    const removed  = changes.filter(c => c.type === 'JOB_REMOVED').length;

    await store.updateLastScraped(company.slug, source);
    await store.completeScrapeRun(runId, {
      status: 'success',
      jobsFetched: normalizedJobs.length,
      jobsInserted: inserted,
      jobsUpdated: updated,
      jobsRemoved: removed,
    });

    logger.info(`[${company.company}] ${normalizedJobs.length} jobs, +${inserted} ~${updated} -${removed}`);
    return changes;
  } catch (err) {
    await store.completeScrapeRun(runId, { status: 'error', errorMessage: err.message });
    if (err instanceof FetchError) {
      if (err.statusCode === 429) rateLimited.push(company);
      logger.error(`Fetch error for ${company.company}: ${err.message}`);
    } else {
      logger.error(`Pipeline error for ${company.company}: ${err.message}`);
    }
    return [];
  }
}

async function scrapeCompanies(companies, rateLimited) {
  const scrape = (company) => scrapeCompany(company, rateLimited);
  const lanes = await Promise.all([
    runPool(companies.filter(c => !LANES[c.source]), CONCURRENCY, scrape),
    ...Object.entries(LANES).map(([source, limit]) =>
      runPool(companies.filter(c => c.source === source), limit, scrape)),
  ]);
  return lanes.flat();
}

// Everything since the last digest (runDigest keeps track), not just this
// run: a container restart (every merge to main) can do the day's scrape
// hours before the nightly run, which then finds nothing due.
// One per UTC day, sent by the day's first run to finish. That's normally the
// nightly one; a restart run sends it only when the nightly run didn't (it
// crashed, or hung like on 2026-10-09), so a missed day heals on its own.
// Its own lock, because the 03:10 UTC deadline (scheduler) sends it mid-scrape.
async function sendDailyDigest() {
  // Best effort: an email problem must never fail the scrape.
  try {
    await withLock(DIGEST_LOCK, async () => {
      const pool = store.getPool();
      const last = await lastDigestAt(pool);
      const today = new Date().toISOString().slice(0, 10);
      if (last && last.toISOString().slice(0, 10) === today) return;
      await runDigest(pool);
    });
  } catch (err) {
    logger.error(`Daily digest failed: ${err.message}`);
  }
}

// Workday's Cloudflare let this server through on about half of its detail
// requests (2026-12-02, at one every 1-3 s), so a trickle: 10 a minute, 3 s
// apart, newest jobs first. A throttled job stays queued for the next minute;
// three 429s in a row end the minute early.
// ponytail: ~5-12K jobs a day against a ~370K backlog; the feed's newest get
// theirs first. Raise WORKDAY_DETAILS_PER_MINUTE if 429s turn out rare.
const WORKDAY_DETAILS_PER_MINUTE = 10;

async function backfillWorkdayDetails() {
  // A late scrape (until 06:45 UTC on 2027-01-02) needs the same allowance.
  if (scraping) return;
  const jobs = await store.getWorkdayJobsWithoutDescription(WORKDAY_DETAILS_PER_MINUTE);
  let throttled = 0;
  for (const job of jobs) {
    try {
      const { description, publishedAt } = await fetchDetail(job.job_url);
      await store.saveJobDetail(job, description, publishedAt);
      throttled = 0;
    } catch (err) {
      // Gone: marked tried (NULL), or it would head the queue forever.
      if (err.status === 404 || err.status === 410) await store.saveJobDetail(job, null, null);
      else if (err.status === 429 && ++throttled === 3) return;
      else if (err.status !== 429) logger.debug(`Workday details for ${job.job_url}: ${err.message}`);
    }
    await delay(3000);
  }
}

// Runs fn while holding a lock, so two scrapes (or a scrape and the digest
// retry) never overlap; false, without running it, when another holds it.
// Lock and unlock on one client: an advisory lock belongs to its session,
// and pool.query could unlock on a different connection and leak it.
async function withLock(key, fn) {
  const client = await store.getPool().connect();
  let unlocked = false;
  try {
    const { rows } = await client.query(`SELECT pg_try_advisory_lock(${key}) AS locked`);
    if (!rows[0].locked) {
      unlocked = true;
      return false;
    }
    try {
      await fn();
    } finally {
      await client.query(`SELECT pg_advisory_unlock(${key})`);
      unlocked = true;
    }
    return true;
  } finally {
    // A client that may still hold the lock is closed, which frees it.
    client.release(!unlocked);
  }
}

// The digest alone, for the morning retry (scheduler). Skips while a scrape
// holds the run lock: that run sends it when it ends.
async function retryDigest() {
  await withLock(RUN_LOCK, sendDailyDigest);
}

async function runPipeline() {
  const startTime = Date.now();
  logger.info('Pipeline run started');

  // initDb gives up after 30 s waiting for a lock (so the site's reads never
  // queue behind it), but that cost the whole night's scrape on 2026-11-27:
  // the next try was the next day's run. It is idempotent, so wait and retry.
  // The same when the database is still starting, as after a server reboot.
  const INIT_TRIES = 5;
  const RETRYABLE = ['55P03', '57P03', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']; // lock_timeout, cannot_connect_now
  for (let attempt = 1; ; attempt++) {
    try {
      await store.initDb();
      break;
    } catch (err) {
      if (!RETRYABLE.includes(err.code) || attempt === INIT_TRIES) throw err;
      logger.warn(`Schema setup failed: ${err.message} (try ${attempt}/${INIT_TRIES}), retrying in 2 min`);
      await delay(120000);
    }
  }

  const pool = store.getPool();
  if (!(await withLock(RUN_LOCK, () => scrapeAll(pool, startTime)))) {
    logger.warn('Another pipeline run is already in progress — skipping this run');
  }
}

// One run's work, under the run lock.
async function scrapeAll(pool, startTime) {
  scraping = true;
  try {
    // Best effort, like the digest: a failed pass must not cost the scrape.
    // The rules version is saved only after a full pass, so the next run retries.
    try {
      await store.rescoreJobsIfRulesChanged(config.intelligence.rules);
    } catch (err) {
      logger.error(`Re-scoring jobs for the current rules failed: ${err.message}`);
    }

    const allCompanies = await getEnabledCompaniesWithDb(pool);
    const lastScraped = await store.getAllCompaniesLastScraped();
    const companies = getDueCompanies(lastScraped, allCompanies);

    if (companies.length === 0) {
      logger.info('No companies due for scraping');
      return;
    }

    logger.info(`Processing ${companies.length} companies (concurrency=${CONCURRENCY})`);

    const rateLimited = [];
    let allChanges = await scrapeCompanies(companies, rateLimited);
    // Once more: by now the blocks have ended (Workday's lasts from about 00:55 to
    // 01:55 UTC and cost ~220 boards a night; 339 boards ran after it without a 429).
    if (rateLimited.length > 0) {
      logger.info(`Retrying ${rateLimited.length} rate-limited boards`);
      allChanges = allChanges.concat(await scrapeCompanies(rateLimited, []));
    }

    // Best effort: hiding stale jobs must not cost the summary or the digest.
    try {
      await store.deactivateUnseenJobs(UNSEEN_DAYS, UNSEEN_DAYS_CAPPED);
    } catch (err) {
      logger.error(`Deactivating unseen jobs failed: ${err.message}`);
    }

    // Best effort, like the re-scoring pass and the digest: when this query timed
    // out (2026-10-07, while autovacuum was busy on jobs) the error also cost the
    // cleanup and the digest.
    try {
      const topJobs = await store.getTopActiveJobs();
      const { filtered } = intelligence.filterAndRank(topJobs);

      if (config.notify.cli) {
        printRunSummary(allChanges, filtered);
      }

      if (config.notify.markdown && allChanges.length > 0) {
        generateReport(allChanges, filtered);
      }
    } catch (err) {
      logger.error(`Run summary failed: ${err.message}`);
    }

    // Remove inactive jobs older than 30 days. Best effort: it used to be the one
    // step whose failure ended the run before "Pipeline completed" (2026-11-25).
    try {
      await store.cleanupOldInactiveJobs(30);
    } catch (err) {
      logger.error(`Cleanup failed: ${err.message}`);
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    logger.info(`Pipeline completed in ${elapsed}s — ${allChanges.length} total changes`);
  } finally {
    scraping = false;
    // Here so that nothing failing above (the cleanup, say) costs the digest.
    await sendDailyDigest();
  }
}

module.exports = { runPipeline, retryDigest, sendDailyDigest, backfillWorkdayDetails };

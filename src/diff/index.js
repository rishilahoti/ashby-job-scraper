const store = require('../store');
const { logger } = require('../utils');
const { ADAPTERS } = require('../normalize');

const EVENT_TYPES = {
  JOB_NEW: 'JOB_NEW',
  JOB_UPDATED: 'JOB_UPDATED',
  JOB_REMOVED: 'JOB_REMOVED',
};

// Boards whose list has no descriptions (Rippling, Breezy) cost one request per
// job for one. Only new or changed jobs need it, and at most this many per board
// per run, so a 2,000-job board's first scrape is spread over a few days instead
// of stalling the run. ponytail: sequential within a board; parallelize if the
// first scrape of big boards ever matters.
const MAX_DETAIL_FETCHES_PER_BOARD = 150;

// Marks a job stored without its description, so its hash never matches and
// a later run tries again.
const NO_DESCRIPTION = ':nodesc';
// Share of those jobs retried per run. Some never get one (1,802 Wellfound
// pages with no JobPosting on 2026-12-21), and at Wellfound's 2.5 s pace
// retrying all of them nightly took 75 of its lane's 157 minutes.
const NO_DESCRIPTION_RETRY = 1 / 7;
const NOT_TRIED = ':nottried';

async function addDescription(job, adapter, budget) {
  if (job.description || !adapter?.fetchDescription) return;
  // Over the budget: not tried, so a different marker keeps it due next run.
  if (budget.left <= 0) {
    job.contentHash += NOT_TRIED;
    return;
  }
  budget.left--;
  try {
    job.description = await adapter.fetchDescription(job);
  } catch (err) {
    logger.debug(`No description for ${job.jobUrl}: ${err.message}`);
  }
  if (!job.description) job.contentHash += NO_DESCRIPTION;
}

// `partial`: the board's list was cut off (Workday's page cap), so a job
// missing from it isn't closed; deactivateUnseenJobs hides it after two weeks.
async function detectChanges(normalizedJobs, company, source, slug, partial = false) {
  // The board's identity, lowercased the same way here and in the +Add route
  // (SmartRecruiters and Workday slugs keep their case for fetching).
  const board = slug?.toLowerCase();
  const changes = [];
  const currentActiveJobIds = normalizedJobs.map(j => j.jobId);
  const adapter = ADAPTERS[source];
  const budget = { left: MAX_DETAIL_FETCHES_PER_BOARD };

  // Skip re-sending the (large) description over the wire for jobs whose
  // content hasn't changed — this is what was blowing through Neon's egress cap.
  const existingHashes = await store.getContentHashesForCompany(company, source, board);
  const unchanged = [];

  // Jobs never tried for a description first, earlier failures after them in a
  // random order: the same failing jobs must not take the whole budget each run.
  const retryKey = new Map(normalizedJobs.map(j => [j.jobId, existingHashes.get(j.jobId)?.endsWith(NO_DESCRIPTION) ? 1 + Math.random() : 0]));
  const ordered = [...normalizedJobs].sort((a, b) => retryKey.get(a.jobId) - retryKey.get(b.jobId));

  for (const job of ordered) {
    const existing = existingHashes.get(job.jobId);
    if (existing === job.contentHash
      || (existing === job.contentHash + NO_DESCRIPTION && Math.random() >= NO_DESCRIPTION_RETRY)) {
      unchanged.push(job);
      continue;
    }

    await addDescription(job, adapter, budget);
    const result = await store.upsertJob({ ...job, board });

    if (result === 'inserted') {
      changes.push({ type: EVENT_TYPES.JOB_NEW, job });
      await store.saveSnapshot(job);
      logger.debug(`NEW: ${job.title} at ${company}`);
    } else if (result === 'updated') {
      // No need to re-fetch — the job object in hand IS the new version.
      // previousJob is not used in any consumer, so we omit the extra SELECT.
      changes.push({ type: EVENT_TYPES.JOB_UPDATED, job });
      await store.saveSnapshot(job);
      logger.debug(`UPDATED: ${job.title} at ${company}`);
    }
  }

  await store.touchJobs(company, unchanged, new Date().toISOString(), board);
  const removedJobs = partial ? [] : await store.markRemovedJobs(company, currentActiveJobIds, source, board);

  for (const job of removedJobs) {
    changes.push({ type: EVENT_TYPES.JOB_REMOVED, job });
    logger.debug(`REMOVED: ${job.title} at ${company}`);
  }

  return changes;
}

module.exports = { detectChanges, EVENT_TYPES };

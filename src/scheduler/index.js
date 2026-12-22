const cron = require('node-cron');
const config = require('../config');
const { logger, delay } = require('../utils');
const { runPipeline, retryDigest, sendDailyDigest, backfillWorkdayDetails } = require('./pipeline');
const store = require('../store');
const linkedin = require('../linkedin');

function startScheduler() {
  const cronExpr = config.schedule.cron;
  logger.info(`Scheduler starting with cron: "${cronExpr}"`);

  const task = cron.schedule(cronExpr, async () => {
    const jitterMs = Math.random() * config.schedule.jitterMaxMinutes * 60 * 1000;
    logger.info(`Scheduled run triggered. Jitter delay: ${Math.round(jitterMs / 1000)}s`);

    await delay(jitterMs);
    await runPipeline();
  });

  // Workday descriptions and posting dates, a few a minute (pipeline.js), only
  // outside the nightly scrape (00:00 UTC, ~75 min): both use the same
  // per-IP Workday allowance.
  cron.schedule('* 3-22 * * *', () => backfillWorkdayDetails()
    .catch((err) => logger.error(`Workday details backfill failed: ${err.message}`)), { timezone: 'UTC', noOverlap: true });

  logger.info('Scheduler is running. Press Ctrl+C to stop.');
  return task;
}

// The digest's retries and deadline, and the LinkedIn posts it queues, as their
// times come. Apart from startScheduler so it starts before the startup scrape,
// which can take hours (2026-12-14: 8 h, and it cost the 21:00 IST post).
function startPosting() {
  // Retries the digest before the 09:00 IST post when the nightly run's failed
  // (2026-12-02: a statement timeout cost the day's posts). A no-op once
  // today's has gone out.
  cron.schedule('0,20,40 2 * * *', () => retryDigest()
    .catch((err) => logger.error(`Digest retry failed: ${err.message}`)), { timezone: 'UTC' });
  // The post is at 03:30 UTC: a scrape still going by now doesn't hold it up
  // (2026-12-19 ran until 04:16). The next digest covers what this one misses.
  cron.schedule('10 3 * * *', sendDailyDigest, { timezone: 'UTC' });

  if (!linkedin.enabled()) return;
  cron.schedule('*/10 * * * *', () => linkedin.postDue(store.getPool())
    .catch((err) => logger.error(`LinkedIn posting failed: ${err.message}`)));
  logger.info('LinkedIn posting is on');
}

module.exports = { startScheduler, startPosting };

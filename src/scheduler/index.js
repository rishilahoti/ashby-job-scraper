const cron = require('node-cron');
const config = require('../config');
const { logger, delay } = require('../utils');
const { runPipeline, retryDigest } = require('./pipeline');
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

  // Retries the digest before the 09:00 IST post when the nightly run's failed
  // (2026-12-02: a statement timeout cost the day's posts). A no-op once
  // today's has gone out.
  cron.schedule('0,20,40 2 * * *', () => retryDigest()
    .catch((err) => logger.error(`Digest retry failed: ${err.message}`)), { timezone: 'UTC' });

  // Publishes the LinkedIn posts the digest queued, as their times come.
  if (linkedin.enabled()) {
    cron.schedule('*/10 * * * *', () => linkedin.postDue(store.getPool())
      .catch((err) => logger.error(`LinkedIn posting failed: ${err.message}`)));
    logger.info('LinkedIn posting is on');
  }

  logger.info('Scheduler is running. Press Ctrl+C to stop.');
  return task;
}

module.exports = { startScheduler, runPipeline };

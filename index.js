const { program } = require('commander');
// Before anything that loads the logger: it reads LOG_LEVEL from the .env this loads.
const config = require('./src/config');
const { logger } = require('./src/utils');

program
  .name('ashby-scraper')
  .description('AshbyHQ Job Scraper — track job listings and surface opportunities')
  .version('1.0.0');

program
  .command('run')
  .description('Run a single scrape cycle immediately')
  .action(async () => {
    const { runPipeline } = require('./src/scheduler/pipeline');
    try {
      await runPipeline();
    } catch (err) {
      logger.error(`Run failed: ${err.message}`);
      process.exit(1);
    } finally {
      const { closeDb } = require('./src/store');
      await closeDb();
    }
  });

program
  .command('start')
  .description('Start the cron-based scheduler')
  .action(async () => {
    const { startScheduler, startPosting } = require('./src/scheduler');
    const { runPipeline } = require('./src/scheduler/pipeline');
    startPosting();
    logger.info('Running initial scrape before starting scheduler...');
    try {
      // Runs on every container restart (each new image the update cron pulls), so it
      // only sends the digest when none went out today (see sendDailyDigest).
      const today = () => new Date().toISOString().slice(0, 10);
      const started = today();
      await runPipeline();
      // Still running at 00:00 UTC, when the nightly cron didn't exist yet: do that run now.
      if (today() !== started) await runPipeline();
    } catch (err) {
      logger.error(`Initial run failed: ${err.message}`);
    }
    startScheduler();
  });

program
  .command('report')
  .description('Generate a Markdown report from existing data')
  .action(async () => {
    const store = require('./src/store');
    const intelligence = require('./src/intelligence');
    const { generateReportFromDb } = require('./src/notify/markdown');
    try {
      await store.initDb();
      const reportPath = await generateReportFromDb(store, intelligence);
      logger.info(`Report generated: ${reportPath}`);
    } catch (err) {
      logger.error(`Report generation failed: ${err.message}`);
      process.exit(1);
    } finally {
      await store.closeDb();
    }
  });

program
  .command('digest')
  .description('Email the daily digest now (everything since the last one), or preview it with --dry-run')
  .option('--hours <n>', 'look back N hours instead of to the last digest', (v) => parseInt(v, 10))
  .option('--dry-run', 'write the email to the reports folder instead of sending it')
  .action(async (options) => {
    const store = require('./src/store');
    const { runDigest } = require('./src/digest');
    try {
      // No initDb: the digest only reads, apart from recording when it was sent.
      const since = options.hours ? new Date(Date.now() - options.hours * 60 * 60 * 1000) : undefined;
      await runDigest(store.getPool(), { since, dryRun: !!options.dryRun });
    } catch (err) {
      logger.error(`Digest failed: ${err.message}`);
      process.exit(1);
    } finally {
      await store.closeDb();
    }
  });

program
  .command('migrate')
  .description('Set up the schema, then re-score and regroup jobs if the rules changed')
  .action(async () => {
    const store = require('./src/store');
    try {
      await store.initDb();
      // The scraper does this on its next run too; doing it here fills new
      // columns (e.g. department_group) before a web deploy starts reading them.
      await store.rescoreJobsIfRulesChanged(config.intelligence.rules);
    } catch (err) {
      logger.error(`Migration failed: ${err.message}`);
      process.exit(1);
    } finally {
      await store.closeDb();
    }
  });

program
  .command('add <slug>')
  .description('Add a company to the source registry')
  .option('-n, --name <name>', 'Company display name')
  .option('-s, --source <source>', 'ATS source: ashby, lever, greenhouse, workable, recruitee, teamtailor, pinpoint, smartrecruiters, workday, keka, rippling, personio, breezy, yc (Y Combinator), or wellfound', 'ashby')
  .action((slug, options) => {
    const { addCompany } = require('./src/sources');
    const success = addCompany(slug, options.name, options.source);
    if (success) {
      console.log(`Added "${options.name || slug}" (${slug}, ${options.source}) to registry.`);
    } else {
      console.log(`Company with slug "${slug}" already exists for source "${options.source}", or the input is invalid.`);
    }
  });

program
  .command('discover')
  .description('Crawl Common Crawl for new company boards, verify against the live API, and add them')
  .requiredOption('-s, --source <source>', 'ashby, greenhouse, workable, smartrecruiters, recruitee, teamtailor, pinpoint, workday, keka, rippling, personio, breezy, wellfound, or yc (Lever blocks Common Crawl\'s bot, so it needs --from)')
  .option('--from <file>', 'read candidate boards from a file (one "slug" or "slug<TAB>name" per line) instead of Common Crawl')
  .option('--cdx-limit <n>', 'max Common Crawl URLs to scan (path-based sources; subdomain sources read every page)', (v) => parseInt(v, 10), 3000)
  .option('--verify-limit <n>', 'max new candidates to verify against the live API', (v) => parseInt(v, 10), 1000)
  .option('--dry-run', 'print what would be added without writing to the database')
  .action(async (options) => {
    const { discoverCompanies } = require('./src/discovery');
    try {
      await discoverCompanies({
        source: options.source,
        cdxLimit: options.cdxLimit,
        verifyLimit: options.verifyLimit,
        dryRun: !!options.dryRun,
        fromFile: options.from,
      });
    } catch (err) {
      logger.error(`Discovery failed: ${err.message}`);
      process.exit(1);
    } finally {
      const { closeDb } = require('./src/store');
      await closeDb();
    }
  });

program.parse();

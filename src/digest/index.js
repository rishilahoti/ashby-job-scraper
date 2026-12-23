const fs = require('fs');
const path = require('path');
const config = require('../config');
const { logger, timeLimit } = require('../utils');
const { smtpTransport } = require('../utils/smtp');
const { buildDigest, copyFacts } = require('./content');
const { writeCopy } = require('./writer');
const linkedin = require('../linkedin');

const REPO = 'rishilahoti/ashby-job-scraper';

// What shipped, for the build-in-public post. Public repo, so no token needed;
// dependabot bumps aren't news. Best effort: the digest goes out without it.
async function fetchShipped(since) {
  try {
    const res = await timeLimit(fetch(
      `https://api.github.com/repos/${REPO}/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=30`,
      { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ashby-jobs-digest' }, signal: AbortSignal.timeout(10000) }
    ), 10000);
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    const pulls = await timeLimit(res.json(), 10000);
    return pulls
      .filter((p) => p.merged_at && new Date(p.merged_at) >= since && !p.user?.login?.endsWith('[bot]'))
      .map((p) => ({ number: p.number, title: p.title, url: p.html_url }));
  } catch (err) {
    logger.warn(`Digest: couldn't list merged PRs (${err.message})`);
    return [];
  }
}

// Right after a scrape has churned ~80K rows, the scans over all live jobs can
// outlast the pool's 30 s statement_timeout (the 2026-12-02 digest died that
// way). They only read, so they get up to the pool's 120 s query_timeout.
async function slowQuery(pool, sql, params) {
  const client = await pool.connect();
  let ok = false;
  try {
    await client.query("SET statement_timeout = '110s'");
    const result = await client.query(sql, params);
    await client.query('RESET statement_timeout');
    ok = true;
    return result;
  } finally {
    client.release(!ok); // a client that may still have the long timeout is dropped
  }
}

async function collectDigestData(pool, { since }) {
  // Same score as web/lib/query.ts SCORE_EXPR, so "highest score" means what the feed shows.
  const { freshnessBoostHours, freshnessBoost } = config.intelligence.rules;
  const hours = Number(freshnessBoostHours) || 0;
  const boost = Number(freshnessBoost) || 0;
  const score = hours && boost
    ? `base_score + CASE WHEN published_at >= date_trunc('day', NOW()) - INTERVAL '${hours} hours' THEN ${boost} ELSE 0 END`
    : 'base_score';

  const [candidates, run, failures, newCompanies, totals, users, shipped, linkedinErrors, boards] = await Promise.all([
    // Only jobs that newly appeared on a board we already tracked. A company
    // added in this window brings its whole backlog, months-old postings that
    // are new to us but not to job seekers, and Workday and Pinpoint give no
    // posting date (the adapters stamp the scrape time), so the date check
    // alone can't catch those. Day-truncated because several ATSs give only a
    // posting date, which lands on midnight UTC.
    slowQuery(pool,
      `SELECT job_id AS "jobId", company, title, location, remote, team, department, (${score})::int AS score
       FROM jobs
       WHERE is_active = TRUE AND created_at >= $1
         AND (published_at IS NULL OR published_at >= date_trunc('day', $1::timestamptz))
         AND NOT EXISTS (SELECT 1 FROM companies c WHERE c.name = jobs.company AND c.created_at >= $1)
       ORDER BY score DESC, published_at DESC NULLS LAST
       LIMIT 500`,
      [since]
    ),
    // A window can hold several runs (each scraper restart runs one), so
    // companies are counted once. Job counts can be summed: each change
    // happens in exactly one run. "New" skips boards added in this window,
    // for the same backlog reason as above: the posts call these jobs "posted
    // yesterday". By completed_at: a board still being read when a digest goes
    // out (its 03:10 UTC deadline) has no counts yet and belongs to the next one.
    pool.query(
      `SELECT COUNT(DISTINCT company)::int AS scraped,
              COALESCE(SUM(jobs_inserted) FILTER (WHERE NOT EXISTS (
                SELECT 1 FROM companies c WHERE c.name = scrape_runs.company AND c.created_at >= $1
              )), 0)::int AS new,
              COALESCE(SUM(jobs_updated), 0)::int AS updated,
              COALESCE(SUM(jobs_removed), 0)::int AS removed
       FROM scrape_runs WHERE completed_at >= $1`,
      [since]
    ),
    // Companies whose latest attempt failed. last_ok (last_scraped_at only
    // moves on success) separates boards that just broke from long-dead ones.
    pool.query(
      `SELECT l.company, l.error_message,
              (SELECT MAX(c.last_scraped_at) FROM companies c WHERE c.name = l.company) AS last_ok
       FROM (
         SELECT DISTINCT ON (company) company, status, error_message
         FROM scrape_runs WHERE completed_at >= $1
         ORDER BY company, started_at DESC
       ) l
       WHERE l.status = 'error'
       ORDER BY last_ok DESC NULLS LAST, l.company`,
      [since]
    ),
    pool.query(
      `SELECT c.name, c.source,
              (SELECT COUNT(*) FROM jobs j WHERE j.company = c.name AND j.is_active = TRUE)::int AS jobs
       FROM companies c WHERE c.created_at >= $1 ORDER BY jobs DESC, c.name`,
      [since]
    ),
    slowQuery(pool, 
      `SELECT COUNT(*)::int AS jobs,
              COUNT(DISTINCT LOWER(TRIM(company)))::int AS companies,
              ARRAY_AGG(DISTINCT source ORDER BY source) AS sources
       FROM jobs WHERE is_active = TRUE`
    ),
    // The web app's auth table; absent in a scraper-only database.
    pool.query('SELECT COUNT(*)::int AS count FROM users').then((r) => r.rows[0].count, () => null),
    fetchShipped(since),
    // Posts that failed or were skipped since the last digest (src/linkedin).
    pool.query('SELECT target, post_at, error FROM linkedin_posts WHERE error IS NOT NULL AND post_at >= $1 ORDER BY post_at', [since])
      .then((r) => r.rows, () => []),
    // How much of last night's scrape worked. Not `run`: its window also holds
    // yesterday's restarts, so a night that did 654 boards showed 24,460.
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE last_scraped_at >= date_trunc('day', NOW(), 'UTC'))::int AS scraped
       FROM companies`
    ),
  ]);

  return {
    date: new Date(),
    run: { ...run.rows[0], failed: failures.rows.length },
    failures: failures.rows,
    newCompanies: newCompanies.rows,
    totals: totals.rows[0],
    users,
    shipped,
    linkedinErrors,
    expiringTokens: linkedin.expiringTokens(),
    boards: boards.rows[0],
    candidates: candidates.rows,
  };
}

const SENT_KEY = 'digest_sent_at';

// When the previous digest went out, or null before the first one.
async function lastDigestAt(pool) {
  const { rows } = await pool.query('SELECT value FROM app_state WHERE key = $1', [SENT_KEY]);
  return rows[0] ? new Date(rows[0].value) : null;
}

// Each digest covers everything since the previous one was sent: nothing
// shows up twice, and jobs a restart run found during the day aren't missed.
// Without a previous send, it covers the last 23 hours.
async function runDigest(pool, { since, dryRun = false } = {}) {
  const until = new Date();
  if (!since) since = (await lastDigestAt(pool)) || new Date(until - 23 * 60 * 60 * 1000);
  const data = await collectDigestData(pool, { since });
  const { copy, note } = await writeCopy(copyFacts(data));
  // The Page, every day: the update, then the jobs post twice; a day without
  // new software jobs uses only the first slot, and a late digest only the
  // slots still ahead.
  const slots = linkedin.enabled('page') ? linkedin.postSlots(3, until) : [];
  const late = linkedin.enabled('page') && !slots.length ? ' LinkedIn: nothing posts itself on the page today (its times have passed).' : '';
  // The profile, four days a week: the same update at noon, with the Page tagged.
  let profileSlots = linkedin.enabled('profile') ? linkedin.profileSlots(until) : [];
  let email = buildDigest({ ...data, copy, copyNote: note + late, postAt: slots.length ? slots : null, profileAt: profileSlots[0] });

  if (dryRun) {
    fs.mkdirSync(config.notify.reportsDir, { recursive: true });
    const base = path.join(config.notify.reportsDir, `digest-${new Date().toISOString().slice(0, 10)}`);
    fs.writeFileSync(`${base}.html`, email.html);
    fs.writeFileSync(`${base}.txt`, email.text);
    logger.info(`Digest preview written to ${base}.html and ${base}.txt`);
    return email;
  }

  const transport = smtpTransport();
  if (!transport) {
    logger.warn('Daily digest not sent: set EMAIL_SERVER_HOST, EMAIL_SERVER_USER and EMAIL_SERVER_PASSWORD');
    return email;
  }
  const from = process.env.EMAIL_FROM || process.env.EMAIL_SERVER_USER;
  const to = process.env.DIGEST_EMAIL_TO || 'rishilahoti99@gmail.com';
  // Queued before the email goes out, so the email says what actually
  // happened. Best effort: when nothing is queued, it has the posts to copy.
  let problem = null;
  if (slots.length) {
    try {
      if (await linkedin.schedulePosts(pool, email.posts, slots, 'page')) logger.info(`Queued ${slots.slice(0, email.posts.length).filter(Boolean).length} LinkedIn page posts`);
      else problem = 'an earlier digest already queued today\'s page posts';
    } catch (err) {
      problem = `queueing the page posts failed (${err.message})`;
      logger.error(`Queueing LinkedIn page posts failed: ${err.message}`);
    }
  }
  let profileQueued = true;
  if (profileSlots.length) {
    try {
      profileQueued = await linkedin.schedulePosts(pool, [email.profilePost], profileSlots, 'profile');
      if (profileQueued) logger.info('Queued the LinkedIn profile post');
    } catch (err) {
      profileQueued = false;
      logger.error(`Queueing the LinkedIn profile post failed: ${err.message}`);
    }
    if (!profileQueued) profileSlots = [];
  }
  if (problem || !profileQueued) {
    const copyNote = problem ? `${note} LinkedIn: ${problem}, so they don't post themselves.` : note + late;
    email = buildDigest({ ...data, copy, copyNote, postAt: problem || !slots.length ? null : slots, profileAt: profileSlots[0] });
  }
  await transport.sendMail({ from: `Ashby Jobs <${from}>`, to, subject: email.subject, text: email.text, html: email.html });
  logger.info(`Daily digest sent to ${to}`);
  // Where the next digest starts. `until` is when this one began collecting,
  // so nothing that arrived while it was being built is skipped.
  await pool.query(
    `INSERT INTO app_state (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [SENT_KEY, until.toISOString()]
  );
  return email;
}

module.exports = { runDigest, collectDigestData, lastDigestAt };

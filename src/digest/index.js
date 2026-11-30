const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const config = require('../config');
const { logger, timeLimit } = require('../utils');
const { buildDigest, buildWeeklyPost, copyFacts } = require('./content');
const { writeCopy } = require('./writer');
const linkedin = require('../linkedin');

const REPO = 'rishilahoti/ashby-job-scraper';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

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

async function collectDigestData(pool, { since }) {
  // Same score as web/lib/query.ts SCORE_EXPR, so "highest score" means what the feed shows.
  const { freshnessBoostHours, freshnessBoost } = config.intelligence.rules;
  const hours = Number(freshnessBoostHours) || 0;
  const boost = Number(freshnessBoost) || 0;
  const score = hours && boost
    ? `base_score + CASE WHEN published_at >= date_trunc('day', NOW()) - INTERVAL '${hours} hours' THEN ${boost} ELSE 0 END`
    : 'base_score';

  const [candidates, run, failures, newCompanies, totals, users, shipped, linkedinErrors] = await Promise.all([
    // Only jobs that newly appeared on a board we already tracked. A company
    // added in this window brings its whole backlog, months-old postings that
    // are new to us but not to job seekers, and Workday and Pinpoint give no
    // posting date (the adapters stamp the scrape time), so the date check
    // alone can't catch those. Day-truncated because several ATSs give only a
    // posting date, which lands on midnight UTC.
    pool.query(
      `SELECT job_id, company, title, location, remote, team, department, (${score})::int AS score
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
    // yesterday".
    pool.query(
      `SELECT COUNT(DISTINCT company)::int AS scraped,
              COALESCE(SUM(jobs_inserted) FILTER (WHERE NOT EXISTS (
                SELECT 1 FROM companies c WHERE c.name = scrape_runs.company AND c.created_at >= $1
              )), 0)::int AS new,
              COALESCE(SUM(jobs_updated), 0)::int AS updated,
              COALESCE(SUM(jobs_removed), 0)::int AS removed
       FROM scrape_runs WHERE started_at >= $1`,
      [since]
    ),
    // Companies whose latest attempt failed. last_ok (last_scraped_at only
    // moves on success) separates boards that just broke from long-dead ones.
    pool.query(
      `SELECT l.company, l.error_message,
              (SELECT MAX(c.last_scraped_at) FROM companies c WHERE c.name = l.company) AS last_ok
       FROM (
         SELECT DISTINCT ON (company) company, status, error_message
         FROM scrape_runs WHERE started_at >= $1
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
    pool.query(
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
    candidates: candidates.rows.map((r) => ({
      jobId: r.job_id,
      company: r.company,
      title: r.title,
      location: r.location,
      remote: r.remote,
      team: r.team,
      department: r.department,
      score: r.score,
    })),
  };
}

// Same env vars as the web app's mailer (web/lib/mailer.ts).
function smtpTransport() {
  const host = process.env.EMAIL_SERVER_HOST;
  const user = process.env.EMAIL_SERVER_USER;
  const pass = process.env.EMAIL_SERVER_PASSWORD;
  if (!host || !user || !pass) return null;
  const port = Number(process.env.EMAIL_SERVER_PORT || 587);
  // Bounded waits: the scrape keeps its run lock until the digest is sent.
  return nodemailer.createTransport({
    host, port, secure: port === 465, auth: { user, pass },
    connectionTimeout: 30000, greetingTimeout: 30000, socketTimeout: 60000,
  });
}

const SENT_KEY = 'digest_sent_at';

// When the previous digest went out, or null before the first one.
async function lastDigestAt(pool) {
  const { rows } = await pool.query('SELECT value FROM app_state WHERE key = $1', [SENT_KEY]);
  return rows[0] ? new Date(rows[0].value) : null;
}

// Weekends: one post on the user's profile about the last 7 days, Saturday's
// a recap and Sunday's the week's best jobs. Built even when the profile
// can't post, so the email has it to copy. Null on weekdays or when Sunday
// has no jobs; best effort, the daily digest goes out without it.
async function weeklyPost(pool, until) {
  if (!linkedin.isWeekend(until)) return null;
  try {
    const kind = until.getUTCDay() === 6 ? 'recap' : 'jobs';
    const data = { ...(await collectDigestData(pool, { since: new Date(until - WEEK_MS) })), date: until, week: true };
    const { copy } = await writeCopy(copyFacts(data));
    const text = buildWeeklyPost({ ...data, copy }, kind);
    return text && { kind, text };
  } catch (err) {
    logger.error(`Weekly LinkedIn post failed: ${err.message}`);
    return null;
  }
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
  let weekly = await weeklyPost(pool, until);
  // The profile, every day: the same update at 09:00 IST, and on weekends the
  // weekly post after it at 15:00. A late digest drops the weekly one first.
  let profileSlots = linkedin.enabled('profile') ? linkedin.postSlots(weekly ? 2 : 1, until) : [];
  if (weekly) weekly = { ...weekly, postAt: profileSlots[1] || null };
  let email = buildDigest({ ...data, copy, copyNote: note + late, postAt: slots.length ? slots : null, weekly, profileAt: profileSlots[0] });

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
      if (await linkedin.schedulePosts(pool, email.posts, slots, 'page')) logger.info(`Queued ${Math.min(email.posts.length, slots.length)} LinkedIn page posts`);
      else problem = 'an earlier digest already queued today\'s page posts';
    } catch (err) {
      problem = `queueing the page posts failed (${err.message})`;
      logger.error(`Queueing LinkedIn page posts failed: ${err.message}`);
    }
  }
  let profileQueued = true;
  if (profileSlots.length) {
    try {
      profileQueued = await linkedin.schedulePosts(pool, [email.posts[0], weekly?.text], profileSlots, 'profile');
      if (profileQueued) logger.info(`Queued ${profileSlots.length} LinkedIn profile posts`);
    } catch (err) {
      profileQueued = false;
      logger.error(`Queueing the LinkedIn profile posts failed: ${err.message}`);
    }
    if (!profileQueued) {
      profileSlots = [];
      if (weekly) weekly = { ...weekly, postAt: null };
    }
  }
  if (problem || !profileQueued) {
    const copyNote = problem ? `${note} LinkedIn: ${problem}, so they don't post themselves.` : note + late;
    email = buildDigest({ ...data, copy, copyNote, postAt: problem || !slots.length ? null : slots, weekly, profileAt: profileSlots[0] });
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

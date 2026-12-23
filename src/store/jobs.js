const { getPool } = require('./db');
const { logger } = require('../utils');
const config = require('../config');
const crypto = require('crypto');
const { computeStoredScore, TAGGING_VERSION } = require('../intelligence/rules-engine');
const { departmentGroup, DEPARTMENT_RULES_VERSION } = require('../normalize/departments');

const MAX_SNAPSHOTS_PER_JOB = 2;

// Cheap lookup used to skip re-sending unchanged descriptions over the wire.
// Scoped to the board (its slug), not just the company name: 2,318 boards share
// a name with another board on the same ATS (a Workday tenant's career sites are
// all "Alterra"), and each one's scrape deactivated the others' jobs (2026-11).
// Rows with no board yet predate the column; they get it on their next scrape.
async function getContentHashesForCompany(company, source, board) {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT job_id, content_hash FROM jobs
     WHERE company = $1 AND source = $2 AND (board = $3 OR board IS NULL) AND is_active = TRUE`,
    [company, source, board]
  );
  return new Map(rows.map(r => [r.job_id, r.content_hash]));
}

// Bumps scraped_at/is_active without re-sending the (large) description
// column: one query per board instead of one per job. The location text and
// places are rewritten too, so a places.js change re-tags every job on the next
// scrape (and the first scrape after the columns were added filled them).
// A row is only written when one of those changed or its scraped_at is over
// 36 h old: rewriting all ~830K active jobs every night was ~1 GB of WAL every
// 3 minutes on the A1's boot volume, and the scrape's own writes hit the 30 s
// statement timeout (2026-12-02, 12-12). Every other night halves that;
// deactivateUnseenJobs waits a day longer to match.
// In chunks, so one statement's work doesn't grow with the board (a Workday
// tenant lists thousands) toward the 30 s statement timeout.
const TOUCH_CHUNK = 250;

async function touchJobs(company, jobs, scrapedAt, board) {
  const pool = getPool();
  for (let i = 0; i < jobs.length; i += TOUCH_CHUNK) {
    const rows = jobs.slice(i, i + TOUCH_CHUNK)
      .map((job) => ({ job_id: job.jobId, location_raw: job.locationRaw ?? null, places: job.places ?? null }));
    await pool.query(
      `UPDATE jobs j SET scraped_at = $1, is_active = TRUE, updated_at = NOW(), board = $4,
         location_raw = t.location_raw, places = t.places
       FROM jsonb_to_recordset($3::jsonb) AS t(job_id TEXT, location_raw TEXT, places TEXT[])
       WHERE j.company = $2 AND j.job_id = t.job_id
         AND (j.scraped_at < $1::timestamptz - INTERVAL '36 hours' OR j.board IS DISTINCT FROM $4
              OR j.location_raw IS DISTINCT FROM t.location_raw OR j.places IS DISTINCT FROM t.places)`,
      [scrapedAt, company, JSON.stringify(rows), board]
    );
  }
}

async function upsertJob(job) {
  const pool = getPool();
  const { baseScore, matchedKeywords, minYears } = computeStoredScore(job, config.intelligence.rules);

  const { rows } = await pool.query(
    `WITH old_hash AS (
        SELECT content_hash FROM jobs WHERE company = $2 AND job_id = $1
      )
      INSERT INTO jobs (
        job_id, company, source, title, location, team, department,
        employment_type, remote, description,
        apply_url, job_url, published_at, scraped_at,
        compensation_summary, compensation_min, compensation_max, compensation_currency, compensation_interval,
        content_hash, is_active, base_score, matched_keywords, department_group, min_years, board,
        location_raw, places
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10,
        $11, $12, $13, $14,
        $15, $16, $17, $18, $19,
        $20, TRUE, $21, $22, $23, $24, $25,
        $26, $27
      )
      ON CONFLICT (company, job_id) DO UPDATE SET
        source            = EXCLUDED.source,
        title             = EXCLUDED.title,
        location          = EXCLUDED.location,
        team              = EXCLUDED.team,
        department        = EXCLUDED.department,
        employment_type   = EXCLUDED.employment_type,
        remote            = EXCLUDED.remote,
        description       = CASE
                              WHEN jobs.content_hash = EXCLUDED.content_hash THEN jobs.description
                              ELSE EXCLUDED.description
                            END,
        apply_url         = EXCLUDED.apply_url,
        job_url           = EXCLUDED.job_url,
        -- Workday gives no date, so the scrape time stands in for one: a job that
        -- drops off the list and returns must not count as posted today.
        published_at      = CASE
                              WHEN jobs.content_hash = EXCLUDED.content_hash THEN COALESCE(jobs.published_at, EXCLUDED.published_at)
                              ELSE EXCLUDED.published_at
                            END,
        scraped_at        = EXCLUDED.scraped_at,
        compensation_summary  = EXCLUDED.compensation_summary,
        compensation_min      = EXCLUDED.compensation_min,
        compensation_max      = EXCLUDED.compensation_max,
        compensation_currency = EXCLUDED.compensation_currency,
        compensation_interval = EXCLUDED.compensation_interval,
        content_hash      = EXCLUDED.content_hash,
        is_active         = TRUE,
        base_score        = EXCLUDED.base_score,
        matched_keywords  = EXCLUDED.matched_keywords,
        department_group  = EXCLUDED.department_group,
        min_years         = EXCLUDED.min_years,
        board             = EXCLUDED.board,
        location_raw      = EXCLUDED.location_raw,
        places            = EXCLUDED.places,
        updated_at        = NOW()
      RETURNING
        (xmax = 0)                                               AS was_inserted,
        (xmax <> 0 AND (SELECT content_hash FROM old_hash) = $20) AS was_unchanged`,
    [
      job.jobId, job.company, job.source || 'ashby', job.title, job.location, job.team, job.department,
      job.employmentType, !!job.remote, job.description,
      job.applyUrl, job.jobUrl, job.publishedAt, job.scrapedAt,
      job.compensationSummary, job.compensationMin ?? null, job.compensationMax ?? null, job.compensationCurrency ?? null,
      job.compensationInterval ?? null, job.contentHash, baseScore, matchedKeywords,
      departmentGroup(job.department, job.team, job.title), minYears, job.board ?? null,
      job.locationRaw ?? null, job.places ?? null,
    ]
  );

  const { was_inserted, was_unchanged } = rows[0];
  if (was_inserted) return 'inserted';
  if (was_unchanged) return 'unchanged';
  return 'updated';
}

// Deactivates the company's active jobs missing from this scrape and returns
// them shaped like normalized jobs, for the JOB_REMOVED events.
async function markRemovedJobs(company, activeJobIds, source, board) {
  const pool = getPool();
  const { rows } = await pool.query(
    `UPDATE jobs
       SET is_active = FALSE, updated_at = NOW()
     WHERE company = $1
       AND source = $3
       AND (board = $4 OR board IS NULL)
       AND is_active = TRUE
       AND NOT (job_id = ANY($2::text[]))
     RETURNING job_id AS "jobId", company, title, location, team, department,
               employment_type AS "employmentType", remote,
               apply_url AS "applyUrl", job_url AS "jobUrl"`,
    [company, activeJobIds, source, board]
  );

  if (rows.length > 0) logger.debug(`Marked ${rows.length} jobs as removed for ${company}`);

  return rows;
}

async function saveSnapshot(job) {
  const pool = getPool();

  const { rows: existing } = await pool.query(
    'SELECT id FROM job_snapshots WHERE company = $1 AND job_id = $2 AND content_hash = $3 LIMIT 1',
    [job.company, job.jobId, job.contentHash]
  );
  if (existing.length > 0) return;

  // Strip description — it's already in the jobs table, no need to duplicate in JSONB.
  const { description: _desc, ...snapshotData } = job;

  await pool.query(
    `INSERT INTO job_snapshots (job_id, company, content_hash, snapshot_data)
     VALUES ($1, $2, $3, $4)`,
    [job.jobId, job.company, job.contentHash, snapshotData]
  );

  await pool.query(
    `DELETE FROM job_snapshots
     WHERE company = $1 AND job_id = $2
       AND id NOT IN (
         SELECT id FROM job_snapshots
         WHERE company = $1 AND job_id = $2
         ORDER BY captured_at DESC
         LIMIT $3
       )`,
    [job.company, job.jobId, MAX_SNAPSHOTS_PER_JOB]
  );
}

// The run summary and `report`: the best-scored jobs, not all of them. All of them
// was 674K rows (2026-11), past the 30 s statement timeout and the scraper's memory.
const SUMMARY_JOBS = 2000;

async function getTopActiveJobs() {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT
       job_id AS "jobId", company, source, title, location, team, department,
       employment_type AS "employmentType", remote,
       LEFT(description, 500) AS description,
       apply_url AS "applyUrl", job_url AS "jobUrl", published_at AS "publishedAt",
       compensation_summary AS "compensationSummary",
       compensation_min AS "compensationMin", compensation_max AS "compensationMax",
       compensation_currency AS "compensationCurrency", compensation_interval AS "compensationInterval"
     FROM jobs
     WHERE is_active = TRUE
     ORDER BY base_score DESC
     LIMIT $1`,
    [SUMMARY_JOBS]
  );
  // Callers re-rank these with the freshness boost (filterAndRank).
  return rows;
}

// Scrape run tracking

async function startScrapeRun(company) {
  const pool = getPool();
  const { rows } = await pool.query(
    `INSERT INTO scrape_runs (company, started_at, status)
     VALUES ($1, NOW(), 'running')
     RETURNING id`,
    [company]
  );
  return rows[0].id;
}

async function completeScrapeRun(id, { status, jobsFetched, jobsInserted, jobsUpdated, jobsRemoved, errorMessage }) {
  const pool = getPool();
  await pool.query(
    `UPDATE scrape_runs SET
       completed_at = NOW(),
       status = $2,
       jobs_fetched = $3,
       jobs_inserted = $4,
       jobs_updated = $5,
       jobs_removed = $6,
       error_message = $7
     WHERE id = $1`,
    [id, status, jobsFetched ?? null, jobsInserted ?? null, jobsUpdated ?? null, jobsRemoved ?? null, errorMessage ?? null]
  );
}

// Stored base_score, matched_keywords and department_group go stale when
// rules.json or the department groups change:
// detectChanges only touches jobs whose content is unchanged, never re-scores
// them. So once per rules version, re-score every active job. Batched by id;
// the version is saved last, so a crash midway just redoes the pass on the next run.
async function rescoreJobsIfRulesChanged(rules) {
  const pool = getPool();
  const version = crypto.createHash('sha256')
    .update(JSON.stringify({ rules, TAGGING_VERSION, DEPARTMENT_RULES_VERSION }))
    .digest('hex');
  const { rows: state } = await pool.query(`SELECT value FROM app_state WHERE key = 'rules_version'`);
  if (state[0]?.value === version) return 0;

  let lastId = 0;
  let total = 0;
  for (;;) {
    const { rows } = await pool.query(
      `SELECT id, title, description, location, remote, department, team
       FROM jobs WHERE is_active = TRUE AND id > $1 ORDER BY id LIMIT 500`,
      [lastId]
    );
    if (rows.length === 0) break;
    lastId = rows[rows.length - 1].id;
    const values = [];
    const placeholders = rows.map((row, i) => {
      const { baseScore, matchedKeywords, minYears } = computeStoredScore(row, rules);
      values.push(row.id, baseScore, matchedKeywords, departmentGroup(row.department, row.team, row.title), minYears);
      return `($${i * 5 + 1}::int, $${i * 5 + 2}::int, $${i * 5 + 3}::text[], $${i * 5 + 4}::text, $${i * 5 + 5}::smallint)`;
    });
    // Only rows whose score, tags, group or years change. Most jobs aren't dev
    // roles and get no new tags; rewriting them would just bloat the table.
    const { rowCount } = await pool.query(
      `UPDATE jobs SET base_score = v.base_score, matched_keywords = v.tags, department_group = v.department_group,
         min_years = v.min_years
       FROM (VALUES ${placeholders.join(', ')}) AS v(id, base_score, tags, department_group, min_years)
       WHERE jobs.id = v.id
         AND (jobs.base_score, jobs.matched_keywords, jobs.department_group, jobs.min_years)
             IS DISTINCT FROM (v.base_score, v.tags, v.department_group, v.min_years)`,
      values
    );
    total += rowCount ?? 0;
  }

  await pool.query(
    `INSERT INTO app_state (key, value) VALUES ('rules_version', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [version]
  );
  logger.info(`Rules changed: updated the score, tags or department of ${total} active jobs`);
  return total;
}

// Whole-table writes go in ranges of jobs.id: each statement then reads at most
// ID_RANGE rows by the primary key, however big the table gets. As single
// statements, the cleanup (2026-12-05) and the unseen-jobs pass (12-05, 12-06)
// ran past the 30 s statement timeout at 1.2M rows. Small, because flipping
// is_active is never a HOT update: each row hidden writes every index, the
// search GIN included.
const ID_RANGE = 5000;

async function forIdRanges(fn) {
  const { rows } = await getPool().query('SELECT COALESCE(MAX(id), 0) AS max FROM jobs');
  for (let lo = 0; lo < rows[0].max; lo += ID_RANGE) await fn(lo, lo + ID_RANGE);
}

// Delete inactive jobs older than retentionDays to keep Neon storage under control.
async function cleanupOldInactiveJobs(retentionDays = 30) {
  const pool = getPool();
  // A job someone marked Applied or Ignored stays: their list shows it from this
  // row, and a third of all marks had lost theirs by 2026-12-22. The web app owns
  // the table (web/lib/auth-schema.sql), so a scraper-only database has none.
  const { rows: [{ marks }] } = await pool.query(`SELECT to_regclass('user_job_status') IS NOT NULL AS marks`);
  const keepMarked = marks
    ? 'AND NOT EXISTS (SELECT 1 FROM user_job_status m WHERE m.job_id = jobs.job_id)'
    : '';
  // The deleted jobs' snapshots go in the same statement (135K were left behind by
  // 2026-11). A NOT EXISTS sweep over all snapshots took past the 30 s timeout.
  let rowCount = 0;
  let snapshots = 0;
  await forIdRanges(async (lo, hi) => {
    const { rows: [counts] } = await pool.query(
      `WITH gone AS (
         DELETE FROM jobs
         WHERE id > $2 AND id <= $3
           AND is_active = FALSE AND updated_at < NOW() - ($1 || ' days')::INTERVAL
           ${keepMarked}
         RETURNING company, job_id
       ), snaps AS (
         DELETE FROM job_snapshots s USING gone g
         WHERE s.company = g.company AND s.job_id = g.job_id
         RETURNING 1
       )
       SELECT (SELECT COUNT(*) FROM gone)::int AS jobs, (SELECT COUNT(*) FROM snaps)::int AS snapshots`,
      [retentionDays, lo, hi]
    );
    rowCount += counts.jobs;
    snapshots += counts.snapshots;
  });
  if (rowCount > 0) {
    logger.info(`Cleaned up ${rowCount} inactive jobs older than ${retentionDays} days`);
  }
  // The per-board run log grows by one row per board per run (~18K a day at 18K boards).
  const { rowCount: runs } = await pool.query(
    `DELETE FROM scrape_runs WHERE started_at < NOW() - ($1 || ' days')::INTERVAL`,
    [retentionDays]
  );
  if (snapshots > 0 || runs > 0) logger.info(`Cleaned up ${snapshots} snapshots of those jobs and ${runs} old scrape runs`);
  return rowCount;
}

// A board whose fetch keeps failing (HTTP 404 once the company leaves the ATS,
// 429s, timeouts) never reaches markRemovedJobs, so its jobs stayed listed
// forever. Successful scrapes keep scraped_at within 36 h (touchJobs), so a job unseen for this
// many days is one we can no longer vouch for. It comes back on the next
// successful scrape that lists it. `cappedDays` is for the sources read only up to
// a page cap, where an open job goes unseen once newer ones push it past the cap.
// No index on scraped_at: it would stop every nightly touch being a cheap HOT
// update. Ranged by id (forIdRanges) instead, so no one statement scans it all.
const CAPPED_SOURCES = ['workday', 'smartrecruiters', 'teamtailor'];

async function deactivateUnseenJobs(days, cappedDays = days) {
  const pool = getPool();
  let total = 0;
  await forIdRanges(async (lo, hi) => {
    const { rowCount } = await pool.query(
      `UPDATE jobs SET is_active = FALSE, updated_at = NOW()
       WHERE id > $2 AND id <= $3
         AND is_active = TRUE
         AND scraped_at < NOW() - (CASE WHEN source = ANY($4) THEN $5 ELSE $1 END || ' days')::INTERVAL`,
      [days, lo, hi, CAPPED_SOURCES, cappedDays]
    );
    total += rowCount;
  });
  if (total > 0) logger.info(`Deactivated ${total} jobs not seen for ${days} days (${cappedDays} for ${CAPPED_SOURCES.join(', ')})`);
  return total;
}

// Workday jobs still waiting for their details: a random few of the newest
// 200, so jobs whose requests keep failing can't jam the head of the queue.
// '' means not tried yet (the list has no description); NULL means tried and
// the posting had none or was gone. A scrape that changes a job resets it to ''.
async function getWorkdayJobsWithoutDescription(limit) {
  const { rows } = await getPool().query(
    `SELECT * FROM (
       SELECT id, job_url, title, location, remote, department, team FROM jobs
       WHERE is_active = TRUE AND source = 'workday' AND description = ''
       ORDER BY created_at DESC LIMIT 200
     ) newest ORDER BY random() LIMIT $1`,
    [limit]
  );
  return rows;
}

// Stores a job's description and real posting date, and re-scores it: the
// score's keywords come mostly from the description. The scrape keeps both
// while the list's content hash doesn't change.
async function saveJobDetail(job, description, publishedAt) {
  const { baseScore, matchedKeywords, minYears } = computeStoredScore({ ...job, description }, config.intelligence.rules);
  await getPool().query(
    `UPDATE jobs SET description = $2, published_at = COALESCE($3, published_at),
       base_score = $4, matched_keywords = $5, min_years = $6
     WHERE id = $1`,
    [job.id, description, publishedAt, baseScore, matchedKeywords, minYears]
  );
}

module.exports = {
  getWorkdayJobsWithoutDescription,
  saveJobDetail,
  getContentHashesForCompany,
  touchJobs,
  deactivateUnseenJobs,
  upsertJob,
  markRemovedJobs,
  saveSnapshot,
  getTopActiveJobs,
  startScrapeRun,
  completeScrapeRun,
  rescoreJobsIfRulesChanged,
  cleanupOldInactiveJobs,
};

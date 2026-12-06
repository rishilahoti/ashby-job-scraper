const crypto = require('crypto');
const { Pool, Client } = require('pg');
const config = require('../config');
const { logger } = require('../utils');
const { normalizeLocation } = require('../normalize/shared');

let pool = null;

function connectionOptions() {
  const url = config.db.url;
  if (!url) {
    throw new Error(
      'DATABASE_URL is not set. ' +
      'In GitHub Actions, add it under Settings → Secrets and variables → Actions. ' +
      'Locally, add it to your .env file.'
    );
  }
  return {
    connectionString: url,
    ssl: url.includes('sslmode=require') ? { rejectUnauthorized: false } : false,
  };
}

function getPool() {
  if (pool) return pool;

  pool = new Pool({
    ...connectionOptions(),
    max: 15,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    // The execution limit, enforced by the server.
    statement_timeout: 30000,
    // Client-side backstop for what the server can't report: a connection
    // that silently died mid-query. It's a wall-clock timer in this process,
    // so it must outlast statement_timeout plus an event-loop stall — at 30s
    // it failed 4 companies' queries the server had already answered after a
    // ~41s stall parsing a 992-job board on the 1-OCPU VM.
    query_timeout: 120000,
    // Probe idle connections after 10s, not the OS default of 2 hours.
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  });
  pool.on('error', (err) => {
    logger.error(`Unexpected pool error: ${err.message}`);
  });

  return pool;
}

// Schema setup runs on its own connection, not the pool: the pool's 30s
// statement/query timeouts are for scrape queries, while a one-time migration
// step (e.g. building the search GIN index over every job) legitimately takes
// minutes. Under the pool it was cancelled at 30s — and since every pipeline
// run starts with initDb, every run failed.
async function initDb() {
  const client = new Client({ ...connectionOptions(), connectionTimeoutMillis: 10000 });
  client.on('error', (err) => logger.error(`Schema setup connection error: ${err.message}`));
  await client.connect();
  try {
    // Work is unbounded, waiting is not. A stuck session must not hang every
    // later setup, and a waiting ALTER TABLE queues every read of that table
    // (the site's) behind it — so fail after 30s of waiting for any lock; the
    // next run retries (every step is idempotent).
    await client.query(`SET lock_timeout = '30s'`);
    // Serializes concurrent setups (scraper boot, discovery job): two sessions
    // racing CREATE INDEX IF NOT EXISTS on one name can fail with a duplicate.
    // Session-level lock, released when the connection closes.
    await client.query('SELECT pg_advisory_lock(20260924)');
    // Every scrape and discover run calls this, and each ALTER TABLE in it takes
    // an ACCESS EXCLUSIVE lock on jobs even when the column exists, so the site's
    // reads queued behind it (and on 2026-12-05 discover's waited out the 30 s).
    // So migrate only when migrateSchema's code changed since the last success.
    // A hand edit to prod's schema isn't seen: change this function to re-run it.
    const version = crypto.createHash('sha256').update(migrateSchema.toString()).digest('hex');
    const { rows } = await client.query(`SELECT value FROM app_state WHERE key = 'schema_version'`)
      .catch((err) => { if (err.code === '42P01') return { rows: [] }; throw err; }); // 42P01: a new database
    if (rows[0]?.value === version) return;
    await migrateSchema(client);
    await client.query(
      `INSERT INTO app_state (key, value) VALUES ('schema_version', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [version]
    );
  } finally {
    await client.end();
  }
  logger.info('PostgreSQL database initialized');
}

async function migrateSchema(p) {

  await p.query(`
    CREATE TABLE IF NOT EXISTS companies (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'ashby',
      last_scraped_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await p.query(`
    CREATE TABLE IF NOT EXISTS jobs (
      id SERIAL PRIMARY KEY,
      job_id TEXT NOT NULL,
      company TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'ashby',
      title TEXT NOT NULL,
      location TEXT,
      team TEXT,
      department TEXT,
      employment_type TEXT,
      remote BOOLEAN NOT NULL DEFAULT FALSE,
      description TEXT,
      apply_url TEXT,
      job_url TEXT,
      published_at TIMESTAMPTZ,
      scraped_at TIMESTAMPTZ NOT NULL,
      compensation_summary TEXT,
      content_hash TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      status TEXT DEFAULT 'new',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Room on each page for a row's next version, so the nightly touch of every
  // unchanged job is a HOT update (no index writes). At 100, only 42% were, and
  // the rest wrote all 15 indexes, the 1.3 GB search GIN too (2026-12-06).
  // Applies to pages as they're rewritten; prod was switched by hand the same day.
  await p.query(`ALTER TABLE jobs SET (fillfactor = 85)`);

  await p.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_company_jobid
      ON jobs (company, job_id)
  `);

  await p.query(`
    CREATE INDEX IF NOT EXISTS idx_jobs_active ON jobs (is_active)
  `);

  await p.query(`
    CREATE INDEX IF NOT EXISTS idx_jobs_company ON jobs (company)
  `);

  await p.query(`
    CREATE TABLE IF NOT EXISTS job_snapshots (
      id SERIAL PRIMARY KEY,
      job_id TEXT NOT NULL,
      company TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      snapshot_data JSONB NOT NULL,
      captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await p.query(`
    CREATE INDEX IF NOT EXISTS idx_snapshots_job
      ON job_snapshots (company, job_id)
  `);

  await p.query(`
    CREATE TABLE IF NOT EXISTS scrape_runs (
      id SERIAL PRIMARY KEY,
      company TEXT NOT NULL,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ,
      status TEXT,
      jobs_fetched INT,
      jobs_inserted INT,
      jobs_updated INT,
      jobs_removed INT,
      error_message TEXT
    )
  `);

  await p.query(`
    CREATE INDEX IF NOT EXISTS idx_scrape_runs_company
      ON scrape_runs (company, started_at DESC)
  `);

  // Pipeline bookkeeping, e.g. which rules.json version the stored scores
  // and tags were computed with (rescoreJobsIfRulesChanged).
  await p.query(`
    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // LinkedIn posts the digest queued (src/linkedin): published when post_at
  // comes, then marked with posted_at or the error. (day, position) is how
  // schedulePosts claims a UTC day: one set of posts per day (and target, below).
  await p.query(`
    CREATE TABLE IF NOT EXISTS linkedin_posts (
      id SERIAL PRIMARY KEY,
      day DATE NOT NULL,
      position INT NOT NULL,
      text TEXT NOT NULL,
      post_at TIMESTAMPTZ NOT NULL,
      posted_at TIMESTAMPTZ,
      post_urn TEXT,
      error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (day, position)
    )
  `);

  // Two targets since the Page got the daily posts: each claims its own day.
  await p.query(`ALTER TABLE linkedin_posts ADD COLUMN IF NOT EXISTS target TEXT NOT NULL DEFAULT 'profile'`);
  await p.query(`ALTER TABLE linkedin_posts DROP CONSTRAINT IF EXISTS linkedin_posts_day_position_key`);
  await p.query(`CREATE UNIQUE INDEX IF NOT EXISTS linkedin_posts_day_target_position ON linkedin_posts (day, target, position)`);

  // --- one-time migrations for existing deployments ---

  // structured salary data (min/max/currency), where the source exposes it —
  // compensation_summary stays as the free-text display string
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS compensation_min NUMERIC`);
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS compensation_max NUMERIC`);
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS compensation_currency TEXT`);
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS compensation_interval TEXT`);

  // UNIQUE(slug, source): the same slug string can exist under different ATSes.
  await p.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_companies_slug_source
      ON companies (slug, source)
  `);

  // precomputed relevance score (minus time-decaying freshness boost, added back
  // in SQL at query time) + matched keywords — lets the web app push filter/sort/
  // pagination into Postgres instead of loading + scoring the whole table per request
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS base_score INT NOT NULL DEFAULT 0`);
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS matched_keywords TEXT[] NOT NULL DEFAULT '{}'`);
  // src/normalize/departments.js's group, for the feed's department filter.
  // Filled by upsertJob and, for jobs already stored, rescoreJobsIfRulesChanged.
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS department_group TEXT`);
  // rules-engine.js minYears: years of experience the job asks for, NULL when it
  // doesn't say. For the feed's experience filter; filled like department_group.
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS min_years SMALLINT`);
  // The board (companies.slug) a job was scraped from; the diff is per board (store/jobs.js).
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS board TEXT`);
  // The feed's location filter (web/lib/query.ts): the location text as the board
  // wrote it, and the places normalize/places.js reads in it ("Bengaluru (India)",
  // "Karnataka (India)", "India"). Written on every scrape, unchanged jobs too.
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS location_raw TEXT`);
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS places TEXT[]`);
  // fastupdate off: every job's first touch adds its places, and with GIN's
  // pending list the unlucky update that flushed it ran past the 30 s statement
  // timeout (19 boards' touches failed on the 2026-11-28 backfill). Prod was
  // switched by hand (ALTER INDEX ... SET (fastupdate = off)); this is for new DBs.
  await p.query(`CREATE INDEX IF NOT EXISTS idx_jobs_active_places ON jobs USING GIN (places) WITH (fastupdate = off) WHERE is_active = TRUE`);

  // The Workday details backfill's queue (getWorkdayJobsWithoutDescription); it
  // shrinks as jobs get theirs. Built CONCURRENTLY on prod by hand (2026-12-02).
  await p.query(`CREATE INDEX IF NOT EXISTS idx_jobs_workday_nodesc ON jobs (created_at DESC) WHERE is_active = TRUE AND source = 'workday' AND description = ''`);
  await p.query(`CREATE INDEX IF NOT EXISTS idx_jobs_active_published ON jobs (published_at DESC) WHERE is_active = TRUE`);
  await p.query(`CREATE INDEX IF NOT EXISTS idx_jobs_active_score ON jobs (base_score DESC) WHERE is_active = TRUE`);
  await p.query(`CREATE INDEX IF NOT EXISTS idx_jobs_remote ON jobs (remote)`);
  // Nothing filters on the raw department/team/location columns (0 index scans in a month,
  // 2026-11), yet every nightly upsert kept these up to date.
  await p.query(`DROP INDEX IF EXISTS idx_jobs_department, idx_jobs_team, idx_jobs_location, idx_jobs_active_location`);
  // The feed's location filter matches places now (idx_jobs_active_places), so the
  // LOWER(TRIM(location)) index it used until 2026-11-28 only cost writes.
  await p.query(`DROP INDEX IF EXISTS idx_jobs_active_location_lower`);
  // The feed's company filter (web/lib/query.ts) matches LOWER(TRIM(company)); without
  // this, every company page scanned all of jobs (10 s at 660K rows, 2026-11).
  await p.query(`CREATE INDEX IF NOT EXISTS idx_jobs_active_company_lower ON jobs (LOWER(TRIM(company))) WHERE is_active = TRUE`);
  // sitemap.ts takes the newest active jobs with a description; without this it read every
  // description (59 s at 470K jobs, which failed the web build's 60 s page limit, 2026-11).
  await p.query(`CREATE INDEX IF NOT EXISTS idx_jobs_active_created ON jobs (created_at DESC) WHERE is_active = TRUE`);
  await p.query(`CREATE INDEX IF NOT EXISTS idx_jobs_employment_type ON jobs (employment_type)`);
  await p.query(`CREATE INDEX IF NOT EXISTS idx_jobs_matched_keywords ON jobs USING GIN (matched_keywords)`);
  // web's getJobById / getJobsByIds (job pages, Applied/Ignored batches) look
  // up by job_id alone — the (company, job_id) unique index can't serve that,
  // so each lookup was a full table scan.
  await p.query(`CREATE INDEX IF NOT EXISTS idx_jobs_job_id ON jobs (job_id)`);

  // Full-text keyword search (web/lib/query.ts): words match in any order,
  // descriptions included, title/company hits rank first. Trigger-maintained
  // rather than a GENERATED column: upsertJob rewrites every row on every
  // scrape, and re-parsing ~28k descriptions nightly is minutes of CPU on this
  // 1-OCPU box — the trigger only recomputes when the searchable text changed.
  // search_tsv is for matching only; title_tsv (small, stored inline in the
  // row — search_tsv averages ~2.6KB and lives out of line in TOAST) is for
  // ranking, so ranking thousands of matches never reads TOAST.
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS search_tsv tsvector`);
  await p.query(`ALTER TABLE jobs ADD COLUMN IF NOT EXISTS title_tsv tsvector`);
  // Postgres's parser tokenizes "Node.js"/"Vue.js"/"ASP.NET"-shaped text as one
  // "host"-like lexeme distinct from "node"/"vue"/"asp" — searching the bare
  // name misses every job whose title only has the dotted form. Splitting on
  // a letter-dot-letter boundary before to_tsvector gives both a "node" and a
  // "js" lexeme; decimals ("3.5") and leading dots (".NET") are untouched
  // since both sides of the dot must be letters.
  await p.query(`
    CREATE OR REPLACE FUNCTION split_compound_words(t text) RETURNS text
    LANGUAGE sql IMMUTABLE AS $$
      SELECT regexp_replace(t, '([[:alpha:]])\\.([[:alpha:]])', '\\1 \\2', 'g')
    $$
  `);
  await p.query(`
    CREATE OR REPLACE FUNCTION jobs_search_tsv() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'INSERT' OR NEW.search_tsv IS NULL
         OR (NEW.title, NEW.company, NEW.department, NEW.team, NEW.location, NEW.description)
            IS DISTINCT FROM (OLD.title, OLD.company, OLD.department, OLD.team, OLD.location, OLD.description) THEN
        NEW.search_tsv :=
          setweight(to_tsvector('english', split_compound_words(concat_ws(' ', NEW.title, NEW.company))), 'A') ||
          setweight(to_tsvector('english', split_compound_words(concat_ws(' ', NEW.department, NEW.team, NEW.location))), 'B') ||
          setweight(to_tsvector('english', split_compound_words(coalesce(NEW.description, ''))), 'D');
      END IF;
      IF TG_OP = 'INSERT' OR NEW.title_tsv IS NULL
         OR (NEW.title, NEW.company) IS DISTINCT FROM (OLD.title, OLD.company) THEN
        NEW.title_tsv := to_tsvector('english', split_compound_words(concat_ws(' ', NEW.title, NEW.company)));
      END IF;
      RETURN NEW;
    END $$
  `);
  await p.query(`CREATE OR REPLACE TRIGGER jobs_search_tsv BEFORE INSERT OR UPDATE ON jobs FOR EACH ROW EXECUTE FUNCTION jobs_search_tsv()`);
  // Backfill via the trigger: it fills whichever vector is NULL (and never
  // yields NULL, so this terminates). Setting title_tsv NULL makes it
  // recompute that cheap one; search_tsv is only re-parsed where it's NULL
  // too. Batched so a first boot is many short transactions, not one
  // multi-minute UPDATE locking every row, and a crash keeps finished
  // batches. Every boot after that it's a single no-match scan.
  for (;;) {
    const { rowCount } = await p.query(
      `UPDATE jobs SET title_tsv = NULL
       WHERE id IN (SELECT id FROM jobs WHERE search_tsv IS NULL OR title_tsv IS NULL LIMIT 1000)`
    );
    if (rowCount === 0) break;
  }
  await p.query(`CREATE INDEX IF NOT EXISTS idx_jobs_search ON jobs USING GIN (search_tsv)`);
  // The one way web/lib/query.ts matches a search. Evaluating search_tsv @@
  // on a row reads its tsvector from TOAST; the planner doesn't cost that and
  // picked plans doing it for every row (7-15s for common words). This
  // function's only condition is the GIN-indexed one and it disables seq
  // scans, so the index is its only possible plan; callers never reference
  // search_tsv themselves.
  await p.query(`
    CREATE OR REPLACE FUNCTION job_search_ids(q tsquery) RETURNS SETOF int
    LANGUAGE sql STABLE
    SET enable_seqscan = off
    AS $$ SELECT id FROM jobs WHERE search_tsv @@ q $$
  `);
}

// One-time backfill for job rows written before the shared location
// normalizer existed. Not run automatically by initDb(): on a large table
// this is a real full-table scan, not something that should silently ride
// along on every scraper boot. Run explicitly via `node index.js migrate`
// once per database — the schema_migrations marker makes every run after
// the first a single cheap row lookup.
async function canonicalizeJobLocations() {
  const p = getPool();

  await p.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const locationMigration = await p.query(
    `SELECT 1 FROM schema_migrations WHERE name = 'canonical-job-locations-v4'`
  );
  if (locationMigration.rowCount > 0) {
    logger.info('Job locations already canonicalized — nothing to do');
    return;
  }

  // Advisory lock (same pattern as the pipeline's run lock) stops two
  // concurrent `migrate` runs from racing this backfill. Held on one
  // dedicated connection so lock and unlock can't land on different pooled
  // sessions and leak the lock.
  const client = await p.connect();
  try {
    const { rows: lockRows } = await client.query('SELECT pg_try_advisory_lock(20260421) AS locked');
    if (!lockRows[0].locked) {
      logger.warn('Location canonicalization already running elsewhere — skipping');
      return;
    }
    try {
      // Chunked by id, not one SELECT * FROM jobs: bounds memory to one
      // page and avoids holding a single long transaction over the whole
      // table. normalizeLocation() is idempotent, so a crash mid-backfill
      // (marker only inserted at the end) just redoes the scan on the next
      // `migrate` run rather than corrupting anything.
      // ponytail: full rescan on restart rather than an id checkpoint —
      // fine at tens of thousands of rows, revisit if the table grows
      // enough that redoing the scan gets expensive.
      let lastId = 0;
      let totalUpdated = 0;
      for (;;) {
        const { rows } = await client.query(
          'SELECT id, location, remote FROM jobs WHERE id > $1 ORDER BY id LIMIT 1000',
          [lastId]
        );
        if (rows.length === 0) break;
        lastId = rows[rows.length - 1].id;

        const updates = [];
        for (const row of rows) {
          const normalized = normalizeLocation(row.location, row.remote);
          if (normalized.location !== row.location || normalized.remote !== row.remote) {
            updates.push([normalized.location, normalized.remote, row.id]);
          }
        }
        if (updates.length > 0) {
          const values = [];
          const placeholders = updates.map((update, index) => {
            const base = index * 3;
            values.push(...update);
            return `($${base + 1}, $${base + 2}, $${base + 3})`;
          });
          await client.query(
            `UPDATE jobs AS jobs
             SET location = updates.location, remote = updates.remote::boolean
             FROM (VALUES ${placeholders.join(', ')}) AS updates(location, remote, id)
             WHERE jobs.id = updates.id::integer`,
            values
          );
          totalUpdated += updates.length;
        }
        logger.info(`Canonicalizing job locations: scanned up to id ${lastId}, ${totalUpdated} updated so far`);
      }
      await client.query(
        `INSERT INTO schema_migrations (name) VALUES ('canonical-job-locations-v4')`
      );
      logger.info(`Canonicalized ${totalUpdated} existing job locations`);
    } finally {
      await client.query('SELECT pg_advisory_unlock(20260421)');
    }
  } finally {
    client.release();
  }
}

// One-time backfill for job rows written before the trigger split dotted
// compound words (Node.js, ASP.NET, ...) into separate lexemes — plain
// jobs_search_tsv() firing on future writes never touches existing rows.
// Not run automatically by initDb() for the same reason as
// canonicalizeJobLocations above. Run via `node index.js migrate`.
async function resplitCompoundSearchTerms() {
  const p = getPool();

  await p.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const done = await p.query(
    `SELECT 1 FROM schema_migrations WHERE name = 'compound-word-tsvector-v1'`
  );
  if (done.rowCount > 0) {
    logger.info('Compound search terms already resplit — nothing to do');
    return;
  }

  // Ranged by id, not "WHERE <pattern> LIMIT 1000": the pattern isn't
  // indexed, so paging by match count would re-scan the whole remaining
  // table on every batch. This touches each row exactly once. Setting the
  // two vectors NULL re-triggers jobs_search_tsv, which recomputes them with
  // split_compound_words applied. No advisory lock: that recompute is
  // idempotent, so an overlapping second run only repeats work.
  const { rows } = await p.query('SELECT COALESCE(MAX(id), 0) AS max_id FROM jobs');
  let totalUpdated = 0;
  for (let lastId = 0; lastId < rows[0].max_id; lastId += 1000) {
    const { rowCount } = await p.query(
      `UPDATE jobs SET search_tsv = NULL, title_tsv = NULL
       WHERE id > $1 AND id <= $2
         AND (title || ' ' || company || ' ' || coalesce(department, '') || ' '
              || coalesce(team, '') || ' ' || coalesce(location, '') || ' '
              || coalesce(description, '')) ~ '[[:alpha:]]\\.[[:alpha:]]'`,
      [lastId, lastId + 1000]
    );
    totalUpdated += rowCount ?? 0;
    logger.info(`Resplitting compound search terms: scanned up to id ${lastId + 1000}, ${totalUpdated} updated so far`);
  }
  await p.query(
    `INSERT INTO schema_migrations (name) VALUES ('compound-word-tsvector-v1') ON CONFLICT DO NOTHING`
  );
  logger.info(`Resplit compound search terms for ${totalUpdated} existing jobs`);
}

async function closeDb() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = { getPool, initDb, canonicalizeJobLocations, resplitCompoundSearchTerms, closeDb };

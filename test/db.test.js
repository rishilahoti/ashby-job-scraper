const test = require('node:test');
const assert = require('node:assert/strict');

const { getPool, initDb, closeDb } = require('../src/store/db');
const { upsertJob } = require('../src/store/jobs');
const config = require('../src/config');

// These tests write to the database: test rows, a temporary trigger, and a
// re-score of every active job with fake rules. CI points DATABASE_URL at a
// throwaway postgres container, but a local .env points at production — run
// there, this file once wiped the scores and tags of ~20K live jobs.
const dbTest = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(config.db.url) ? test : test.skip;

// The jobs of a company that the site's search finds for a text, in its order.
async function search(db, company, text, near) {
  const { buildSearchSql, searchOrderSql } = await import('../web/lib/search-terms.ts');
  const params = [company];
  const { rows } = await db.query(
    `SELECT job_id FROM jobs WHERE company = $1 AND is_active AND ${buildSearchSql(params, text)}
     ORDER BY ${searchOrderSql(params, text, [], near).join(', ')}, job_id`,
    params
  );
  return rows.map((r) => r.job_id);
}

dbTest('getPool().query executes a simple query against the configured database', async () => {
  const pool = getPool();
  const { rows } = await pool.query('SELECT 1 AS one');
  assert.equal(rows[0].one, 1);
});

dbTest('getPool().query surfaces real SQL errors (does not swallow them as connection failures)', async () => {
  const pool = getPool();
  await assert.rejects(() => pool.query('SELECT * FROM this_table_does_not_exist'));
});

dbTest('search_tsv: words match in any order, title hits rank first, unrelated updates keep it', async () => {
  await initDb();
  const pool = getPool();
  const insert = (jobId, title, description) =>
    pool.query(
      `INSERT INTO jobs (job_id, company, title, description, scraped_at, content_hash)
       VALUES ($1, 'SearchTestCo', $2, $3, NOW(), 'h')`,
      [jobId, title, description]
    );
  await pool.query(`DELETE FROM jobs WHERE company = 'SearchTestCo'`);
  await insert('fts-1', 'Office Manager', 'Some remote work, we also use Python.');
  await insert('fts-2', 'Senior Python Developer', 'Fully remote role.');
  // Mirrors upsertJob: every column rewritten, searchable text unchanged.
  await pool.query(`UPDATE jobs SET scraped_at = NOW(), updated_at = NOW() WHERE company = 'SearchTestCo' AND job_id = 'fts-1'`);

  // Ranked against the OR'd terms: the AND form scored this partial title hit
  // 1e-20, the same as no title hit.
  assert.deepEqual(await search(pool, 'SearchTestCo', 'role python'), ['fts-2']);
  assert.deepEqual(await search(pool, 'SearchTestCo', 'python work OR developer'), ['fts-2', 'fts-1']);

  const inTitle = async () =>
    (await pool.query(
      `SELECT title_tsv @@ to_tsquery('english', 'python') AS hit FROM jobs WHERE company = 'SearchTestCo' AND job_id = 'fts-1'`
    )).rows[0].hit;
  assert.equal(await inTitle(), false);
  await pool.query(`UPDATE jobs SET title = 'Python Office Manager' WHERE company = 'SearchTestCo' AND job_id = 'fts-1'`);
  assert.equal(await inTitle(), true, 'title_tsv must follow title changes');
  await pool.query(`DELETE FROM jobs WHERE company = 'SearchTestCo'`);
});

dbTest('search_tsv splits dotted compound words so a bare search still matches "Node.js"', async () => {
  await initDb();
  const pool = getPool();
  await pool.query(`DELETE FROM jobs WHERE company = 'CompoundTestCo'`);
  await pool.query(
    `INSERT INTO jobs (job_id, company, title, description, scraped_at, content_hash)
     VALUES ('cw-1', 'CompoundTestCo', 'Node.js Engineer', '', NOW(), 'h')`
  );

  const matches = (term) => search(pool, 'CompoundTestCo', term);

  assert.deepEqual(await matches('node'), ['cw-1'], 'bare "node" must match a "Node.js" title');
  assert.deepEqual(await matches('js'), ['cw-1'], 'the split must also leave a separate "js" lexeme');
  assert.deepEqual(await matches('Node.js'), ['cw-1'], 'the dotted query itself must still match');
  assert.deepEqual(await matches('"node.js engineer"'), ['cw-1'], 'and so must a quoted phrase containing it');
  await pool.query(`DELETE FROM jobs WHERE company = 'CompoundTestCo'`);
});

dbTest('search distinguishes technical terms and internships, including on reopened jobs', async () => {
  await initDb();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      INSERT INTO jobs (company, job_id, title, description, scraped_at, content_hash) VALUES
        ('TermsCo', 'cpp', 'AI/ML Intern', 'C++17, ASP.NET and Node.js', now(), 'h'),
        ('TermsCo', 'sharp', 'Full-stack C# Developer', 'Front-end and backend, C#/.NET', now(), 'h'),
        ('TermsCo', 'other', 'Internal Audit', 'International, net revenue and C', now(), 'h')
    `);
    const matches = async (term) => (await search(client, 'TermsCo', term)).sort();
    for (const term of ['C++', 'c++', 'nodejs', 'AI', 'ML', 'AI/ML', 'intern', 'internships', '"ML intern"']) {
      assert.deepEqual(await matches(term), ['cpp'], term);
    }
    for (const term of ['C#', 'frontend', 'front end', 'back-end', 'fullstack', '"full stack c#"']) {
      assert.deepEqual(await matches(term), ['sharp'], term);
    }
    assert.deepEqual(await matches('.NET'), ['cpp', 'sharp']);
    assert.deepEqual(await matches('.NET -C#'), ['cpp']);
    // A phrase needs its words side by side; the index only knows that both are there.
    assert.deepEqual(await matches('"developer stack"'), []);
    assert.deepEqual(await matches('"net revenue"'), ['other']);
    assert.deepEqual(await matches('internal -"revenue net"'), ['other']);
    await client.query("UPDATE jobs SET is_active = false WHERE company = 'TermsCo'");
    assert.deepEqual(await matches('.NET'), []);
    await client.query("UPDATE jobs SET search_tsv = ''::tsvector, title_tsv = ''::tsvector WHERE company = 'TermsCo'");
    await client.query("UPDATE jobs SET is_active = true WHERE company = 'TermsCo'");
    assert.deepEqual(await matches('C++'), ['cpp']);
    assert.equal((await client.query("SELECT title_tsv @@ to_tsquery('english','internship') AS hit FROM jobs WHERE company = 'TermsCo' AND job_id = 'cpp'")).rows[0].hit, true);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});

dbTest('upsertJob reports insert vs. update correctly, not "unchanged" for every real update', async () => {
  await initDb();
  const pool = getPool();
  await pool.query(`DELETE FROM jobs WHERE company = 'UpsertTestCo'`);

  const baseJob = {
    jobId: 'up-1', company: 'UpsertTestCo', source: 'ashby', title: 'Engineer',
    location: 'Remote', team: null, department: null, employmentType: 'FullTime',
    remote: true, description: 'v1', applyUrl: 'https://x', jobUrl: 'https://x',
    publishedAt: new Date().toISOString(), scrapedAt: new Date().toISOString(),
    compensationSummary: null, compensationMin: null, compensationMax: null,
    compensationCurrency: null, compensationInterval: null, contentHash: 'hash-v1',
  };

  assert.equal(await upsertJob(baseJob), 'inserted');
  // RETURNING used to compare content_hash against the row's own just-written
  // value, so this always came back 'unchanged' — JOB_UPDATED never fired.
  assert.equal(
    await upsertJob({ ...baseJob, description: 'v2', contentHash: 'hash-v2' }),
    'updated'
  );

  await pool.query(`DELETE FROM jobs WHERE company = 'UpsertTestCo'`);
});

dbTest('initDb survives a schema statement that runs longer than the pool timeout', { timeout: 120000 }, async () => {
  // Production incident: the search GIN index build ran for minutes and was
  // cancelled by the pool's 30s statement timeout, failing every pipeline run.
  // Reproduce a long-running (not lock-waiting) statement: make initDb's
  // search backfill UPDATE hit one row whose trigger sleeps 31s.
  const pool = getPool();
  await initDb();
  await pool.query(`DELETE FROM jobs WHERE company = 'SlowTestCo'`);
  await pool.query(`ALTER TABLE jobs DISABLE TRIGGER jobs_search_tsv`);
  await pool.query(
    `INSERT INTO jobs (job_id, company, title, scraped_at, content_hash)
     VALUES ('slow-1', 'SlowTestCo', 'Slow', NOW(), 'h')`
  );
  await pool.query(`ALTER TABLE jobs ENABLE TRIGGER jobs_search_tsv`);
  await pool.query(`
    CREATE OR REPLACE FUNCTION slow_test_sleep() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.company = 'SlowTestCo' THEN PERFORM pg_sleep(31); END IF;
      RETURN NEW;
    END $$
  `);
  await pool.query(
    `CREATE OR REPLACE TRIGGER slow_test_sleep BEFORE UPDATE ON jobs FOR EACH ROW EXECUTE FUNCTION slow_test_sleep()`
  );
  try {
    // initDb skips an unchanged schema; forget the version so it migrates again.
    await pool.query(`DELETE FROM app_state WHERE key = 'schema_version'`);
    await initDb();
    const { rows } = await pool.query(`SELECT search_tsv IS NOT NULL AS filled FROM jobs WHERE job_id = 'slow-1'`);
    assert.equal(rows[0].filled, true);
  } finally {
    await pool.query(`DROP TRIGGER IF EXISTS slow_test_sleep ON jobs`);
    await pool.query(`DROP FUNCTION IF EXISTS slow_test_sleep()`);
    await pool.query(`DELETE FROM jobs WHERE company = 'SlowTestCo'`);
  }
});

dbTest('a search reaches rows only through the search index', async () => {
  // Evaluating search_tsv @@ on a row reads its ~2.6KB tsvector from TOAST;
  // the planner doesn't cost that, and in production chose seq/index-walk
  // plans doing it for all ~75k rows (7-15s searches).
  const client = await getPool().connect();
  const stats = async () =>
    (await client.query(
      `SELECT
         (SELECT coalesce(sum(seq_scan), 0) FROM pg_stat_xact_user_tables WHERE relname = 'jobs')::int AS seq,
         pg_stat_get_xact_numscans('idx_jobs_active_search_places'::regclass)::int AS gin`
    )).rows[0];
  const q = `websearch_to_tsquery('english', 'engineer')`;
  try {
    await client.query('BEGIN');
    // Control: prove the counters see a seq scan when one happens.
    await client.query('SET LOCAL enable_indexscan = off');
    await client.query('SET LOCAL enable_bitmapscan = off');
    let before = await stats();
    await client.query(`SELECT count(*) FROM jobs WHERE search_tsv @@ ${q}`);
    assert.ok((await stats()).seq > before.seq, 'control: forced seq scan must register');
    await client.query('RESET enable_indexscan');
    await client.query('RESET enable_bitmapscan');

    const { buildSearchSql, SEARCH_SETTINGS } = await import('../web/lib/search-terms.ts');
    for (const [, name, value] of SEARCH_SETTINGS.matchAll(/-c (\w+)=(\S+)/g)) await client.query(`SET LOCAL ${name} = ${value}`);
    for (const text of ['engineer', '"data engineer"', 'engineer india']) {
      const params = [];
      const where = buildSearchSql(params, text, ['India']);
      before = await stats();
      await client.query(`SELECT count(*) FROM jobs WHERE is_active AND ${where}`, params);
      const after = await stats();
      assert.equal(after.seq, before.seq, `"${text}" must not seq-scan jobs`);
      assert.ok(after.gin > before.gin, `"${text}" must use the search index`);
    }
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});

dbTest("a search puts the visitor's country first, then remote jobs that name no place", async () => {
  await initDb();
  const pool = getPool();
  await pool.query(`DELETE FROM jobs WHERE company = 'NearTestCo'`);
  const insert = (jobId, title, places, remote) =>
    pool.query(
      `INSERT INTO jobs (job_id, company, title, description, places, remote, scraped_at, published_at, content_hash)
       VALUES ($1, 'NearTestCo', $2, 'Our product.', $3, $4, NOW(), NOW(), 'h')`,
      [jobId, title, places, remote]
    );
  await insert('1-us-remote', 'Product Designer', ['United States'], true);
  await insert('2-anywhere', 'Product Designer', [], true);
  await insert('3-unplaced', 'Product Designer', null, true);
  await insert('4-office', 'Product Designer', [], false);
  await insert('5-india', 'Product Designer', ['Pune (India)', 'India'], false);
  await insert('6-india-weaker', 'Design Lead', ['India'], false);
  await pool.query(`UPDATE jobs SET remote = NULL WHERE job_id = '4-office' AND company = 'NearTestCo'`);

  // The title still comes first: a local job that says less of it is last.
  assert.deepEqual(await search(pool, 'NearTestCo', 'product designer', 'India'),
    ['5-india', '2-anywhere', '3-unplaced', '1-us-remote', '4-office', '6-india-weaker']);
  assert.deepEqual(await search(pool, 'NearTestCo', 'product designer', 'United States'),
    ['1-us-remote', '2-anywhere', '3-unplaced', '4-office', '5-india', '6-india-weaker']);
  await pool.query(`DELETE FROM jobs WHERE company = 'NearTestCo'`);
});

dbTest('a scrape query survives the Node process stalling like production did', { timeout: 120000 }, async () => {
  // Production incident: the scraper's event loop stalled ~41s on CPU-heavy
  // parsing, and the pool's 30s client-side query_timeout (a wall-clock
  // timer) then failed queries the server had long since answered.
  const client = await getPool().connect();
  try {
    const query = client.query('SELECT 1 AS one'); // any client-side timer starts here
    query.catch(() => {}); // awaited below; don't let an early rejection go unhandled
    const until = Date.now() + 45000;
    while (Date.now() < until) {
      // Busy-wait: block the event loop like the scraper's stall did.
    }
    const { rows } = await query;
    assert.equal(rows[0].one, 1);
  } finally {
    client.release();
  }
});

dbTest('rescoreJobsIfRulesChanged re-tags stored jobs once per rules version', async () => {
  await initDb();
  const pool = getPool();
  const { rescoreJobsIfRulesChanged } = require('../src/store/jobs');
  await pool.query(`DELETE FROM jobs WHERE company = 'RescoreTestCo'`);
  await pool.query(`DELETE FROM app_state WHERE key = 'rules_version'`);
  // Scored under old rules: no tags. Unchanged content, so a scrape would only touch it.
  await pool.query(
    `INSERT INTO jobs (job_id, company, title, description, scraped_at, content_hash, base_score, matched_keywords)
     VALUES ('rescore-1', 'RescoreTestCo', 'Senior iOS Engineer', 'We run Kubernetes.', NOW(), 'h', 0, '{}')`
  );
  try {
    const rules = { keywords: { kubernetes: 2 }, niches: { mobile: ['ios'] }, tags: ['kubernetes'] };
    assert.ok((await rescoreJobsIfRulesChanged(rules)) >= 1);
    const { rows } = await pool.query(`SELECT base_score, matched_keywords FROM jobs WHERE company = 'RescoreTestCo'`);
    assert.equal(rows[0].base_score, 2);
    assert.deepEqual(rows[0].matched_keywords, ['mobile', 'kubernetes']);
    assert.equal(await rescoreJobsIfRulesChanged(rules), 0, 'same rules: no second pass');
  } finally {
    await pool.query(`DELETE FROM jobs WHERE company = 'RescoreTestCo'`);
    await pool.query(`DELETE FROM app_state WHERE key = 'rules_version'`);
  }
});

dbTest('digest jobs: only fresh postings on boards tracked before the window', async () => {
  await initDb();
  const pool = getPool();
  const { collectDigestData } = require('../src/digest');
  const cleanup = async () => {
    await pool.query(`DELETE FROM jobs WHERE company IN ('DigestOldCo', 'DigestNewCo')`);
    await pool.query(`DELETE FROM companies WHERE name IN ('DigestOldCo', 'DigestNewCo')`);
    await pool.query(`DELETE FROM scrape_runs WHERE company IN ('DigestOldCo', 'DigestNewCo')`);
  };
  await cleanup();
  await pool.query(
    `INSERT INTO companies (name, slug, source, created_at) VALUES
       ('DigestOldCo', 'digestoldco', 'ashby', NOW() - INTERVAL '2 days'),
       ('DigestNewCo', 'digestnewco', 'workday', NOW())`
  );
  await pool.query(`UPDATE companies SET last_scraped_at = NOW() WHERE name = 'DigestOldCo'`);
  const job = (jobId, company, created, published) => pool.query(
    `INSERT INTO jobs (job_id, company, title, scraped_at, content_hash, created_at, published_at)
     VALUES ($1, $2, 'Engineer', NOW(), 'h', NOW() - $3::interval, NOW() - $4::interval)`,
    [jobId, company, created, published]
  );
  try {
    await job('dg-fresh', 'DigestOldCo', '0 hours', '0 hours');
    // A board discovered in this window: its backlog, stamped with the scrape time.
    await job('dg-backlog', 'DigestNewCo', '0 hours', '0 hours');
    // New to us, but posted days ago.
    await job('dg-stale', 'DigestOldCo', '0 hours', '5 days');
    // In an earlier digest already.
    await job('dg-seen', 'DigestOldCo', '2 days', '2 days');
    await pool.query(
      `INSERT INTO scrape_runs (company, status, jobs_inserted, jobs_updated, jobs_removed, started_at, completed_at) VALUES
         ('DigestOldCo', 'success', 2, 0, 0, NOW(), NOW()), ('DigestNewCo', 'success', 50, 0, 0, NOW(), NOW()),
         -- Still being read when the last digest went out: this one counts it.
         ('DigestOldCo', 'success', 3, 0, 0, NOW() - INTERVAL '61 minutes', NOW() - INTERVAL '59 minutes')`
    );
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const data = await collectDigestData(pool, { since });
    const ours = data.candidates.filter((c) => c.company.startsWith('Digest')).map((c) => c.jobId);
    assert.deepEqual(ours, ['dg-fresh']);
    // The new board's 50-job backlog isn't counted as new jobs (CI's database
    // has no other scrape runs).
    assert.equal(data.run.new, 5);
    assert.ok(data.boards.scraped >= 1 && data.boards.scraped < data.boards.total, JSON.stringify(data.boards));
    assert.ok(data.newCompanies.some((c) => c.name === 'DigestNewCo'), 'the new board is still listed as a new company');
  } finally {
    await cleanup();
  }
});

test.after(async () => {
  await closeDb();
});

dbTest('two boards with one company name keep their own jobs, and unseen jobs are hidden', async () => {
  await initDb();
  const pool = getPool();
  const { detectChanges } = require('../src/diff');
  const { deactivateUnseenJobs } = require('../src/store/jobs');
  await pool.query(`DELETE FROM jobs WHERE company = 'TwoBoardsCo'`);

  const job = (jobId, source) => ({
    jobId, company: 'TwoBoardsCo', source, title: 'Engineer',
    location: 'Remote', team: null, department: null, employmentType: null,
    remote: true, description: 'd', applyUrl: 'https://x', jobUrl: 'https://x',
    publishedAt: new Date().toISOString(), scrapedAt: new Date().toISOString(),
    compensationSummary: null, compensationMin: null, compensationMax: null,
    compensationCurrency: null, compensationInterval: null, contentHash: `hash-${jobId}`,
  });
  const active = async () => (await pool.query(
    `SELECT job_id FROM jobs WHERE company = 'TwoBoardsCo' AND is_active ORDER BY 1`
  )).rows.map((r) => r.job_id);

  await detectChanges([job('a-1', 'ashby')], 'TwoBoardsCo', 'ashby', 'twoboards');
  await detectChanges([job('g-1', 'greenhouse')], 'TwoBoardsCo', 'greenhouse', 'twoboards');
  // Used to deactivate a-1: the Greenhouse board "didn't list it".
  assert.deepEqual(await active(), ['a-1', 'g-1']);
  // Same name, same ATS, two boards (a Workday tenant's career sites): each keeps its own.
  await detectChanges([job('w-1', 'workday')], 'TwoBoardsCo', 'workday', 'twoboards/wd1/careers');
  await detectChanges([job('w-2', 'workday')], 'TwoBoardsCo', 'workday', 'twoboards/wd1/students');
  assert.deepEqual(await active(), ['a-1', 'g-1', 'w-1', 'w-2']);

  // Both look 4 days unseen; then a-1's board lists it again, unchanged. The batch
  // touch must mark it seen, or the cleanup below would hide it too.
  await pool.query(`UPDATE jobs SET scraped_at = NOW() - INTERVAL '4 days' WHERE company = 'TwoBoardsCo'`);
  const changes = await detectChanges([job('a-1', 'ashby')], 'TwoBoardsCo', 'ashby', 'twoboards');
  assert.equal(changes.length, 0);

  await deactivateUnseenJobs(3);
  assert.deepEqual(await active(), ['a-1']);

  await pool.query(`DELETE FROM jobs WHERE company = 'TwoBoardsCo'`);
});

dbTest('a Workday job past the page cap stays listed for two weeks, and keeps its date when it comes back', async () => {
  await initDb();
  const pool = getPool();
  const { deactivateUnseenJobs } = require('../src/store/jobs');
  await pool.query(`DELETE FROM jobs WHERE company = 'CappedCo'`);
  await pool.query(
    `INSERT INTO jobs (job_id, company, source, title, scraped_at, published_at, content_hash) VALUES
       ('w-10', 'CappedCo', 'workday', 'Engineer', NOW() - INTERVAL '10 days', '2026-12-01T12:00:00Z', 'h'),
       ('w-15', 'CappedCo', 'workday', 'Engineer', NOW() - INTERVAL '15 days', '2026-12-01T12:00:00Z', 'h'),
       ('a-10', 'CappedCo', 'ashby',   'Engineer', NOW() - INTERVAL '10 days', '2026-12-01T12:00:00Z', 'h')`
  );
  await deactivateUnseenJobs(4, 14);
  const { rows } = await pool.query(`SELECT job_id FROM jobs WHERE company = 'CappedCo' AND is_active ORDER BY 1`);
  assert.deepEqual(rows.map((r) => r.job_id), ['w-10']);

  // Listed again: Workday gives no date, so the adapter sends the scrape time.
  const relisted = (contentHash) => upsertJob({
    jobId: 'w-15', company: 'CappedCo', source: 'workday', title: 'Engineer', contentHash,
    publishedAt: '2026-12-23T00:30:00Z', scrapedAt: '2026-12-23T00:30:00Z',
  });
  const published = async () => (await pool.query(`SELECT published_at FROM jobs WHERE job_id = 'w-15' AND company = 'CappedCo'`)).rows[0].published_at.toISOString().slice(0, 10);
  await relisted('h');
  assert.equal(await published(), '2026-12-01');
  await relisted('changed');
  assert.equal(await published(), '2026-12-23');
  await pool.query(`DELETE FROM jobs WHERE company = 'CappedCo'`);
});

dbTest('batched writes reach every row: touch past one chunk, cleanup in a later id range', async () => {
  await initDb();
  const pool = getPool();
  const { touchJobs, deactivateUnseenJobs, cleanupOldInactiveJobs } = require('../src/store/jobs');
  const { rows: [schema] } = await pool.query(`SELECT value FROM app_state WHERE key = 'schema_version'`);
  assert.ok(schema, 'initDb records the schema version it applied');
  await pool.query(`DELETE FROM jobs WHERE company IN ('ChunkCo', 'OldCo')`);

  // 260 jobs: more than one touch chunk (250). All look 4 days unseen.
  await pool.query(
    `INSERT INTO jobs (job_id, company, title, scraped_at, content_hash, board)
     SELECT 'c-' || n, 'ChunkCo', 'Engineer', NOW() - INTERVAL '4 days', 'h', 'chunkco' FROM generate_series(1, 260) n`
  );
  const jobs = Array.from({ length: 260 }, (_, i) => ({ jobId: `c-${i + 1}`, locationRaw: null, places: null }));
  await touchJobs('ChunkCo', jobs, new Date().toISOString(), 'chunkco');
  await deactivateUnseenJobs(3);
  const { rows: [{ n }] } = await pool.query(`SELECT COUNT(*)::int AS n FROM jobs WHERE company = 'ChunkCo' AND is_active`);
  assert.equal(n, 260, 'the job past the first chunk was touched too');

  // A long-closed job past the first id range (ranges are 5,000 ids), with a snapshot.
  await pool.query(`SELECT setval('jobs_id_seq', (SELECT MAX(id) FROM jobs) + 12000)`);
  await pool.query(
    `INSERT INTO jobs (job_id, company, title, scraped_at, content_hash, is_active, updated_at)
     VALUES ('o-1', 'OldCo', 'Engineer', NOW(), 'h', FALSE, NOW() - INTERVAL '40 days')`
  );
  await pool.query(`INSERT INTO job_snapshots (job_id, company, content_hash, snapshot_data) VALUES ('o-1', 'OldCo', 'h', '{}')`);
  await cleanupOldInactiveJobs(30);
  const left = async (table) => (await pool.query(`SELECT COUNT(*)::int AS n FROM ${table} WHERE company = 'OldCo'`)).rows[0].n;
  assert.equal(await left('jobs'), 0);
  assert.equal(await left('job_snapshots'), 0);

  await pool.query(`DELETE FROM jobs WHERE company = 'ChunkCo'`);
});

dbTest('cleanup keeps closed jobs that someone marked Applied or Ignored', async () => {
  await initDb();
  const pool = getPool();
  const { cleanupOldInactiveJobs } = require('../src/store/jobs');
  // The web app owns this table (web/lib/auth-schema.sql); initDb doesn't create it.
  await pool.query(`CREATE TABLE user_job_status ("userId" INTEGER, job_id TEXT, status TEXT)`);
  try {
    await pool.query(
      `INSERT INTO jobs (job_id, company, title, scraped_at, content_hash, is_active, updated_at)
       SELECT id, 'MarkedCo', 'Engineer', NOW(), 'h', FALSE, NOW() - INTERVAL '40 days' FROM unnest(ARRAY['m-1', 'm-2']) id`
    );
    await pool.query(`INSERT INTO user_job_status VALUES (1, 'm-1', 'applied')`);
    await cleanupOldInactiveJobs(30);
    const { rows } = await pool.query(`SELECT job_id FROM jobs WHERE company = 'MarkedCo'`);
    assert.deepEqual(rows.map((r) => r.job_id), ['m-1']);
  } finally {
    await pool.query('DROP TABLE user_job_status');
    await pool.query(`DELETE FROM jobs WHERE company = 'MarkedCo'`);
  }
});

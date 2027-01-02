const test = require('node:test');
const assert = require('node:assert/strict');

// The pipeline alone: every module it calls is replaced, so no database or network.
function stub(path, exports) {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

class FetchError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.statusCode = statusCode;
  }
}

const boards = [
  { company: 'Limited', slug: 'limited', source: 'workday' },
  { company: 'Gone', slug: 'gone', source: 'ashby' },
  { company: 'Fine', slug: 'fine', source: 'ashby' },
];
let fetches = [];
let digests = 0;
let lastDigest = null;
let unseenArgs = null;
let detailBatches = 0;
let duringScrape = async () => {};
const held = new Set(); // advisory locks another session holds

const client = {
  async query(sql) {
    const key = sql.match(/\((\d+)\)/)?.[1];
    if (sql.includes('pg_try_advisory_lock')) {
      if (held.has(key)) return { rows: [{ locked: false }] };
      held.add(key);
      return { rows: [{ locked: true }] };
    }
    if (sql.includes('pg_advisory_unlock')) held.delete(key);
    return { rows: [] };
  },
  release() {},
};

stub('../src/sources', { getEnabledCompaniesWithDb: async () => boards, getDueCompanies: (_, all) => all });
stub('../src/fetch/client', {
  FetchError,
  fetchJobBoard: async (slug) => {
    fetches.push(slug);
    if (slug === 'gone') throw new FetchError('HTTP 404', 404);
    if (slug === 'limited' && fetches.filter((s) => s === slug).length === 1) throw new FetchError('HTTP 429', 429);
    return { jobs: [] };
  },
});
stub('../src/normalize', { normalizeResponse: () => [], ADAPTERS: {} });
stub('../src/normalize/places', { tagPlaces() {} });
stub('../src/diff', { detectChanges: async () => [] });
stub('../src/digest', { runDigest: async () => { digests++; lastDigest = new Date(); }, lastDigestAt: async () => lastDigest });
stub('../src/store', {
  getPool: () => ({ connect: async () => client }),
  initDb: async () => {},
  startScrapeRun: async () => 1,
  completeScrapeRun: async () => {},
  upsertCompany: async () => {},
  updateLastScraped: async () => {},
  getAllCompaniesLastScraped: async () => ({}),
  rescoreJobsIfRulesChanged: async () => {},
  deactivateUnseenJobs: async (...args) => { unseenArgs = args; await duringScrape(); },
  getWorkdayJobsWithoutDescription: async () => { detailBatches++; return []; },
  getTopActiveJobs: async () => [],
  cleanupOldInactiveJobs: async () => {},
});

const { runPipeline, sendDailyDigest, backfillWorkdayDetails } = require('../src/scheduler/pipeline');

test('a rate-limited board is tried once more after the rest; other failures are not', async () => {
  await runPipeline();
  assert.deepEqual([...fetches].sort(), ['fine', 'gone', 'limited', 'limited']);
  assert.equal(fetches.at(-1), 'limited');
  assert.equal(digests, 1);
  assert.deepEqual(unseenArgs, [4, 14]);
});

test('the digest goes out at its deadline while a scrape still runs, and only once', async () => {
  digests = 0;
  lastDigest = null;
  held.add('20260420'); // the scrape's run lock
  await Promise.all([sendDailyDigest(), sendDailyDigest()]);
  await sendDailyDigest();
  assert.equal(digests, 1);
  held.clear();
});

test('the daytime Workday details wait for a scrape that is still running', async () => {
  duringScrape = backfillWorkdayDetails;
  await runPipeline();
  assert.equal(detailBatches, 0);
  await backfillWorkdayDetails();
  assert.equal(detailBatches, 1);
});

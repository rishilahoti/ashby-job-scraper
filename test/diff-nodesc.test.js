const test = require('node:test');
const assert = require('node:assert/strict');

// A job stored without a description is retried on only some runs: the rest
// count it unchanged and fetch nothing. Store and adapter are stubbed.
const calls = { fetched: 0, upserted: 0, touched: 0 };
require.cache[require.resolve('../src/store')] = {
  exports: {
    getContentHashesForCompany: async () => new Map([['w-1', 'h:nodesc']]),
    upsertJob: async () => { calls.upserted++; return 'unchanged'; },
    touchJobs: async (c, jobs) => { calls.touched += jobs.length; },
    markRemovedJobs: async () => [],
    saveSnapshot: async () => {},
  },
};
const { ADAPTERS } = require('../src/normalize');
ADAPTERS.wellfound.fetchDescription = async () => { calls.fetched++; return null; };
const { detectChanges } = require('../src/diff');

const job = () => ({ jobId: 'w-1', contentHash: 'h', description: null, jobUrl: 'https://wellfound.com/jobs/1' });

test('a no-description job is skipped on most runs and retried on some', async () => {
  const random = Math.random;
  try {
    Math.random = () => 0.9;
    await detectChanges([job()], 'Acme', 'wellfound', 'acme');
    assert.deepEqual(calls, { fetched: 0, upserted: 0, touched: 1 });

    Math.random = () => 0.01;
    await detectChanges([job()], 'Acme', 'wellfound', 'acme');
    assert.deepEqual(calls, { fetched: 1, upserted: 1, touched: 1 });
  } finally {
    Math.random = random;
  }
});

test('a job skipped for budget is retried next run, not 1 in 7', async () => {
  const { getContentHashesForCompany } = require('../src/store');
  const random = Math.random;
  require('../src/store').getContentHashesForCompany = async () => new Map([['w-1', 'h:nottried']]);
  try {
    Math.random = () => 0.9;
    await detectChanges([job()], 'Acme', 'wellfound', 'acme');
    assert.equal(calls.fetched, 2);
  } finally {
    Math.random = random;
    require('../src/store').getContentHashesForCompany = getContentHashesForCompany;
  }
});

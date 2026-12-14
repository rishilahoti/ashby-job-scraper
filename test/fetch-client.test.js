const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const config = require('../src/config');
const { fetchJobBoard, FetchError } = require('../src/fetch/client');

// Tests hit a local server instead of the real ATS APIs — fetch is pointed at
// it for the duration of each test, restored after.
async function withServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function withAshbyBaseUrl(baseUrl, run) {
  const originalFetch = global.fetch;
  global.fetch = (url, options) => originalFetch(String(url).replace('https://api.ashbyhq.com/posting-api/job-board', baseUrl), options);
  try {
    await run();
  } finally {
    global.fetch = originalFetch;
  }
}

test('fetchJobBoard parses an ashby-shaped { jobs: [...] } response', async () => {
  await withServer(
    (req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jobs: [{ id: 1 }, { id: 2 }] }));
    },
    (baseUrl) =>
      withAshbyBaseUrl(baseUrl, async () => {
        const { jobs } = await fetchJobBoard('acme', 'ashby');
        assert.equal(jobs.length, 2);
      })
  );
});

test('fetchJobBoard sends includeCompensation query param for ashby', async () => {
  let receivedQuery;
  await withServer(
    (req, res) => {
      receivedQuery = new URL(req.url, 'http://x').search;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jobs: [] }));
    },
    (baseUrl) =>
      withAshbyBaseUrl(baseUrl, async () => {
        await fetchJobBoard('acme', 'ashby');
        assert.match(receivedQuery, /includeCompensation=true/);
      })
  );
});

test('fetchJobBoard retries on 5xx and succeeds once the server recovers', async () => {
  let attempts = 0;
  await withServer(
    (req, res) => {
      attempts++;
      if (attempts < 3) {
        res.writeHead(500);
        res.end('boom');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jobs: [{ id: 1 }] }));
    },
    (baseUrl) =>
      withAshbyBaseUrl(baseUrl, async () => {
        const originalRetryBaseMs = config.fetch.retryBaseMs;
        config.fetch.retryBaseMs = 5; // keep the test fast
        try {
          const { jobs } = await fetchJobBoard('acme', 'ashby');
          assert.equal(attempts, 3);
          assert.equal(jobs.length, 1);
        } finally {
          config.fetch.retryBaseMs = originalRetryBaseMs;
        }
      })
  );
});

test('fetchJobBoard throws without retrying on a 404', async () => {
  let attempts = 0;
  await withServer(
    (req, res) => {
      attempts++;
      res.writeHead(404);
      res.end('not found');
    },
    (baseUrl) =>
      withAshbyBaseUrl(baseUrl, async () => {
        await assert.rejects(() => fetchJobBoard('acme', 'ashby'), FetchError);
        assert.equal(attempts, 1);
      })
  );
});

test('fetchJobBoard gives up without retrying on a body over the size cap', async () => {
  const original = config.fetch.maxBodyBytes;
  config.fetch.maxBodyBytes = 1024;
  let attempts = 0;
  try {
    await withServer(
      (req, res) => {
        attempts++;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jobs: [{ id: 1, description: 'x'.repeat(4096) }] }));
      },
      (baseUrl) =>
        withAshbyBaseUrl(baseUrl, async () => {
          await assert.rejects(() => fetchJobBoard('acme', 'ashby'), /too large/);
          assert.equal(attempts, 1);
        })
    );
  } finally {
    config.fetch.maxBodyBytes = original;
  }
});

test('fetchJobBoard drops inline base64 images wherever the chunks split', async () => {
  const originalFetch = global.fetch;
  const html = '<p>Hi</p><img src="data:image/png;base64,iVBORw0KGgo+/AAA=="><p>Bye 💼</p>';
  const bytes = Buffer.from(JSON.stringify({ jobs: [{ id: 1, html }] }));
  let split;
  global.fetch = async () => ({
    ok: true,
    status: 200,
    body: (async function* () { yield bytes.subarray(0, split); yield bytes.subarray(split); })(),
  });
  try {
    for (split = 0; split <= bytes.length; split++) {
      const { jobs } = await fetchJobBoard('acme', 'ashby');
      assert.equal(jobs[0].html, '<p>Hi</p><img src="data:image/png;base64,"><p>Bye 💼</p>', `split at ${split}`);
    }
  } finally {
    global.fetch = originalFetch;
  }
});

test('fetchJobBoard throws when the response shape is invalid', async () => {
  await withServer(
    (req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ notJobs: [] }));
    },
    (baseUrl) =>
      withAshbyBaseUrl(baseUrl, async () => {
        await assert.rejects(() => fetchJobBoard('acme', 'ashby'), FetchError);
      })
  );
});

// 2026-10-09: one board's fetch never settled, abort signal or not, and the
// nightly run, its cleanup and the digest waited on it for three hours.
test('fetchJobBoard gives up on a response that never settles', { timeout: 5000 }, async () => {
  const originalFetch = global.fetch;
  const { timeoutMs, retryBaseMs } = config.fetch;
  let attempts = 0;
  global.fetch = async () => {
    attempts++;
    const body = { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) };
    return { ok: true, status: 200, body };
  };
  Object.assign(config.fetch, { timeoutMs: 20, retryBaseMs: 1 });
  try {
    await assert.rejects(() => fetchJobBoard('acme', 'ashby'), /no response within/);
    assert.equal(attempts, config.fetch.maxRetries);
  } finally {
    global.fetch = originalFetch;
    Object.assign(config.fetch, { timeoutMs, retryBaseMs });
  }
});

test('fetchJobBoard throws FetchError for an unknown source', async () => {
  await assert.rejects(() => fetchJobBoard('acme', 'bogus'), FetchError);
});

test('paceHost spaces requests to a rate-limited host and leaves others alone', async () => {
  const { paceHost } = require('../src/utils');
  const t0 = Date.now();
  await paceHost('https://api.ashbyhq.com/x');
  await paceHost('https://api.ashbyhq.com/y');
  assert.ok(Date.now() - t0 < 50);
  await paceHost('https://www.ycombinator.com/companies/a/jobs');
  const t1 = Date.now();
  await paceHost(new URL('https://www.ycombinator.com/companies/b/jobs'));
  assert.ok(Date.now() - t1 >= 4900);
});

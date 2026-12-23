const config = require('../config');
const { logger, delay, timeLimit, paceHost } = require('../utils');
const { fetchHttp2 } = require('../utils/http2');
const yc = require('../normalize/adapters/yc');
const wellfound = require('../normalize/adapters/wellfound');

const DEFAULT_HEADERS = {
  'User-Agent': config.fetch.userAgent,
  'Accept': 'application/json',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept-Encoding': 'gzip, deflate, br',
  'Cache-Control': 'no-cache',
};
const HTML_HEADERS = { ...DEFAULT_HEADERS, Accept: 'text/html' };

class FetchError extends Error {
  constructor(message, statusCode, retryable) {
    super(message);
    this.name = 'FetchError';
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

// Each ATS has a different URL shape, query params, and response envelope
// (Ashby/Greenhouse wrap jobs in `{ jobs: [...] }`, Lever returns a bare array).
// buildUrl() normalizes the request; extractJobs() normalizes the response
// down to a plain array so the rest of the pipeline never has to branch on source.
// name(data, jobs): the company's display name where the board gives one (the
// +Add route names new companies with it).
const SOURCE_REQUESTS = {
  ashby: {
    buildUrl: (slug) => new URL(`https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`),
    extractJobs: (data) => (Array.isArray(data?.jobs) ? data.jobs : null),
    name: (data) => data.jobBoard?.title,
  },
  lever: {
    buildUrl: (slug) => new URL(`https://api.lever.co/v0/postings/${slug}?mode=json`),
    extractJobs: (data) => (Array.isArray(data) ? data : null),
  },
  greenhouse: {
    buildUrl: (slug) => new URL(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`),
    extractJobs: (data) => (Array.isArray(data?.jobs) ? data.jobs : null),
    name: (data, jobs) => jobs[0]?.company_name,
  },
  workable: {
    buildUrl: (slug) => new URL(`https://apply.workable.com/api/v1/widget/accounts/${slug}?details=true`),
    extractJobs: (data) => (Array.isArray(data?.jobs) ? data.jobs : null),
    name: (data) => data.name,
  },
  recruitee: {
    buildUrl: (slug) => new URL(`https://${slug}.recruitee.com/api/offers/`),
    extractJobs: (data) => (Array.isArray(data?.offers) ? data.offers : null),
    name: (data, jobs) => jobs[0]?.company_name,
  },
  teamtailor: {
    buildUrl: (slug, page) => new URL(`https://${slug}.teamtailor.com/jobs.json?page=${page + 1}&per_page=100`),
    hasMore: (data) => Boolean(data.next_url),
    extractJobs: (data) => (Array.isArray(data?.items) ? data.items : null),
    name: (data) => data.title,
  },
  pinpoint: {
    buildUrl: (slug) => new URL(`https://${slug}.pinpointhq.com/postings.json`),
    extractJobs: (data) => (Array.isArray(data?.data) ? data.data : null),
  },
  // The XML feed carries full descriptions; Personio's JSON (search.json) doesn't.
  // Postings stay XML strings here and the adapter reads their fields.
  personio: {
    // Default language first: ?language=en blanks every posting with no English
    // version (fetchPersonioJobBoard adds the English feed only when needed).
    buildUrl: (slug) => new URL(`https://${slug}.jobs.personio.de/xml`),
    parse: (text) => text,
    extractJobs: (xml, slug) => (typeof xml === 'string' && xml.includes('<workzag-jobs')
      ? (xml.match(/<position>[\s\S]*?<\/position>/g) ?? []).map((posting) => ({ posting, slug }))
      : null),
  },
  breezy: {
    buildUrl: (slug) => new URL(`https://${slug}.breezy.hr/json`),
    extractJobs: (data) => (Array.isArray(data) ? data : null),
    name: (data, jobs) => jobs[0]?.company?.name,
  },
  rippling: {
    // One request returns the whole board, unpaged (its /api/v2 list pages by 20).
    buildUrl: (slug) => new URL(`https://api.rippling.com/platform/api/ats/v1/board/${slug}/jobs`),
    extractJobs: (data) => (Array.isArray(data) ? data : null),
  },
  // Job boards, not ATS APIs: the jobs come out of each company's page, read
  // by the adapter so the +Add route parses it the same way.
  yc: {
    buildUrl: (slug) => new URL(`https://www.ycombinator.com/companies/${slug}/jobs`),
    headers: HTML_HEADERS,
    parse: (html) => html,
    extractJobs: yc.jobsFromPage,
    name: (html, jobs) => jobs[0]?.companyName,
  },
  wellfound: {
    buildUrl: (slug) => new URL(`https://wellfound.com/company/${slug}/jobs`),
    headers: HTML_HEADERS,
    parse: (html) => html,
    extractJobs: wellfound.jobsFromPage,
    name: (html, jobs) => jobs[0]?.companyName,
  },
  smartrecruiters: {
    // 100 is SmartRecruiters' own max `limit`.
    buildUrl: (slug, page) => new URL(`https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=100&offset=${page * 100}`),
    hasMore: (data) => data.offset + data.content.length < data.totalFound,
    extractJobs: (data) => (Array.isArray(data?.content) ? data.content : null),
    name: (data, jobs) => jobs[0]?.company?.name,
  },
};

// Inline images (src="data:image/png;base64,...") can dwarf a whole board: one
// Teamtailor posting carried 90 MB of them. sanitizeDescription strips every
// tag anyway, so drop the base64 bytes as they stream in. Removing plain
// characters from inside a JSON string never breaks the JSON.
const BASE64_MARKER = Buffer.from(';base64,');
const isBase64Byte = (b) =>
  (b >= 65 && b <= 90) || (b >= 97 && b <= 122) || (b >= 47 && b <= 57) || b === 43 || b === 61; // A-Z a-z / 0-9 + =

function stripBase64(state, chunk) {
  const kept = [];
  let start = 0;
  for (let i = 0; i < chunk.length; i++) {
    const b = chunk[i];
    if (state.skipping) {
      if (isBase64Byte(b)) continue;
      state.skipping = false;
      start = i;
    }
    if (b === BASE64_MARKER[state.matched]) {
      if (++state.matched === BASE64_MARKER.length) {
        kept.push(Buffer.from(chunk.subarray(start, i + 1)));
        state.skipping = true;
        state.matched = 0;
      }
    } else {
      state.matched = b === BASE64_MARKER[0] ? 1 : 0;
    }
  }
  if (!state.skipping) kept.push(Buffer.from(chunk.subarray(start)));
  // Copies, not views: a view keeps its whole raw chunk alive, base64 and all,
  // which the size cap below would never see.
  return kept;
}

// response.json() buffers the whole body, so one huge board can take the
// process down. Count the kept bytes while streaming and give up past the cap.
// Not retryable: the board will be just as big a second later.
async function readJsonCapped(response, slug, source, parse = JSON.parse) {
  const { maxBodyBytes } = config.fetch;
  const chunks = [];
  const state = { matched: 0, skipping: false };
  let size = 0;
  for await (const raw of response.body) {
    for (const chunk of stripBase64(state, raw)) {
      size += chunk.length;
      if (size > maxBodyBytes) {
        throw new FetchError(
          `Response too large for ${slug} (${source}): over ${Math.round(maxBodyBytes / 1048576)} MB`,
          response.status, false
        );
      }
      chunks.push(chunk);
    }
  }
  return parse(Buffer.concat(chunks).toString('utf8'));
}

// One request/response cycle with the existing retry+backoff policy. Shared by
// the single-page sources and Workday's paginated loop below.
async function fetchOnce(url, options, slug, source, { extractJobs, parse = JSON.parse, name, hasMore }, { maxRetries, timeoutMs }) {
  let lastError;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      logger.debug(`Fetching ${slug} (${source}, attempt ${attempt}/${maxRetries})`);
      const { http2, ...requestOptions } = options;
      await paceHost(url);
      const response = await timeLimit((http2 ? fetchHttp2 : fetch)(url, {
        headers: DEFAULT_HEADERS,
        signal: AbortSignal.timeout(timeoutMs),
        ...requestOptions,
      }), timeoutMs);

      if (!response.ok) {
        const retryable = response.status >= 500 || response.status === 429;
        throw new FetchError(
          `Fetch failed for ${slug} (${source}): HTTP ${response.status}`,
          response.status, retryable
        );
      }

      const data = await timeLimit(readJsonCapped(response, slug, source, parse), timeoutMs);
      const jobs = extractJobs(data, slug);
      if (jobs === null) {
        throw new FetchError(
          `Invalid response structure for ${slug} (${source})`,
          response.status, false
        );
      }

      return { jobs, name: name?.(data, jobs) || null, more: Boolean(hasMore?.(data)), totalFound: data?.totalFound };
    } catch (err) {
      // Network failures, timeouts, and bad JSON aren't FetchErrors — treat
      // them as retryable, same as the old "no status code" axios case.
      const fetchErr = err instanceof FetchError
        ? err
        : new FetchError(`Fetch failed for ${slug} (${source}): ${err.message}`, null, true);

      if (!fetchErr.retryable) {
        logger.error(`Non-retryable error for ${slug} (${source}, HTTP ${fetchErr.statusCode})`);
        throw fetchErr;
      }

      lastError = fetchErr;

      if (attempt < maxRetries) {
        const backoff = config.fetch.retryBaseMs * Math.pow(2, attempt - 1);
        const jitter = Math.random() * backoff * 0.5;
        // A 429 retried 1-2 s later is just another 429: give rate limits 15 s, then 30 s.
        const waitMs = fetchErr.statusCode === 429 ? 15000 * attempt + jitter : backoff + jitter;
        logger.warn(`Retrying ${slug} (${source}) in ${Math.round(waitMs)}ms (attempt ${attempt}/${maxRetries})`);
        await delay(waitMs);
      }
    }
  }

  throw lastError;
}

const WORKDAY_PAGE_SIZE = 20; // API-enforced max per page (HTTP 400 above it)
// ponytail: caps every Workday board at 200 jobs (10 requests) per scrape so one
// mega-employer (NVIDIA-scale boards run 2000+) can't blow up the VM's per-cycle
// request budget. Raise the page cap if smaller/typical boards ever need more.
const WORKDAY_MAX_PAGES = 10;

async function fetchWorkdayJobBoard(slug, source, limits) {
  const [tenant, wdHost, site] = slug.split('/');
  if (!tenant || !wdHost || !site) {
    throw new FetchError(`Malformed workday slug "${slug}" (expected tenant/wdHost/site)`, null, false);
  }

  const boardUrl = `https://${tenant}.${wdHost}.myworkdayjobs.com/${site}`;
  const apiUrl = new URL(`https://${tenant}.${wdHost}.myworkdayjobs.com/wday/cxs/${tenant}/${site}/jobs`);

  // ponytail: Workday's `total` field is unreliable across stateless requests
  // (observed dropping to 0 on the 2nd+ page without a session cookie) — a
  // short page (fewer than WORKDAY_PAGE_SIZE results) is the only trustworthy
  // "no more pages" signal, backstopped by WORKDAY_MAX_PAGES either way.
  const jobs = [];
  for (let page = 0; page < WORKDAY_MAX_PAGES; page++) {
    const body = JSON.stringify({ appliedFacets: {}, limit: WORKDAY_PAGE_SIZE, offset: page * WORKDAY_PAGE_SIZE, searchText: '' });
    const { jobs: pageJobs } = await fetchOnce(
      apiUrl,
      // HTTP/2: Workday's Cloudflare 429s every HTTP/1.1 request from Node (see utils/http2.js).
      { method: 'POST', headers: { ...DEFAULT_HEADERS, 'Content-Type': 'application/json' }, body, http2: true },
      slug, source,
      { extractJobs: (data) => (Array.isArray(data?.jobPostings) ? data.jobPostings : null) },
      limits
    );
    // Each posting only carries a relative externalPath — bake in the board's
    // base URL here so the adapter can build an absolute apply/job URL.
    for (const job of pageJobs) jobs.push({ ...job, _boardUrl: boardUrl });
    if (pageJobs.length < WORKDAY_PAGE_SIZE) break;
  }

  logger.info(`Fetched ${jobs.length} jobs from ${slug} (${source})`);
  // At the cap the list was cut off: the diff mustn't close the jobs past it.
  // Those 938 boards closed and re-added ~45K open jobs a day (2026-12-02).
  // No company name in the API: the tenant ("nvidia" -> "Nvidia") is the best guess.
  return {
    jobs,
    truncated: jobs.length >= WORKDAY_MAX_PAGES * WORKDAY_PAGE_SIZE,
    name: tenant.charAt(0).toUpperCase() + tenant.slice(1),
  };
}

// Keka's careers page is an HTML shell that loads its jobs from a JSON
// endpoint keyed by the organization's id, and that id only appears in the
// page. So two requests per board: the page, then the jobs.
async function fetchKekaJobBoard(slug, source, limits) {
  const boardUrl = `https://${slug}.keka.com/careers/`;
  const { jobs: [orgId] } = await fetchOnce(boardUrl, { headers: HTML_HEADERS }, slug, source, {
    parse: (html) => html,
    extractJobs: (html) => [html.match(/\/ats\/documents\/([0-9a-f-]{36})\//i)?.[1]],
  }, limits);
  if (!orgId) throw new FetchError(`No Keka careers portal for ${slug}`, 404, false);

  const { jobs } = await fetchOnce(
    new URL(`${boardUrl}api/embedjobs/default/active/${orgId}`), {}, slug, source,
    { extractJobs: (data) => (Array.isArray(data) ? data : null) },
    limits
  );
  logger.info(`Fetched ${jobs.length} jobs from ${slug} (${source})`);
  // Postings carry only an id; the adapter builds their URLs from this.
  return { jobs: jobs.map((job) => ({ ...job, _boardUrl: boardUrl })), name: null };
}

// Personio's feed is in the company's default language, and a posting written
// only in another language comes back blank. When some are, the English feed
// is read too and the adapter's filterRaw keeps whichever copy has text.
async function fetchPersonioJobBoard(slug, source, limits) {
  const request = SOURCE_REQUESTS.personio;
  const { jobs } = await fetchOnce(request.buildUrl(slug), {}, slug, source, request, limits);
  if (jobs.some(({ posting }) => /<jobDescriptions>\s*<\/jobDescriptions>/.test(posting))) {
    const url = request.buildUrl(slug);
    url.searchParams.set('language', 'en');
    // Only descriptions depend on it: the board's jobs are already listed, and
    // failing here would leave them unseen (and hidden after 3 days).
    try {
      jobs.push(...(await fetchOnce(url, {}, slug, source, request, limits)).jobs);
    } catch (err) {
      logger.warn(`English feed failed for ${slug} (${source}), keeping the default one: ${err.message}`);
    }
  }
  logger.info(`Fetched ${jobs.length} postings from ${slug} (${source})`);
  return { jobs, name: null };
}

// ponytail: 500 jobs a board. Dominos alone lists 25,000 on SmartRecruiters; raise it
// once the database has room for them.
const MAX_PAGES = 5;

// { jobs, name, truncated? }. Throws a FetchError (statusCode: the HTTP status, if any).
// `limits` default to the scraper's; the +Add route, which is public, asks for
// one try and a shorter timeout.
async function fetchJobBoard(slug, source = 'ashby', limits = { maxRetries: config.fetch.maxRetries, timeoutMs: config.fetch.timeoutMs }) {
  if (source === 'workday') return fetchWorkdayJobBoard(slug, source, limits);
  if (source === 'personio') return fetchPersonioJobBoard(slug, source, limits);
  if (source === 'keka') return fetchKekaJobBoard(slug, source, limits);

  const request = SOURCE_REQUESTS[source];
  if (!request) {
    throw new FetchError(`Unknown source "${source}" for ${slug}`, null, false);
  }

  const options = request.headers ? { headers: request.headers } : {};
  const jobs = [];
  let board;
  let totalChanged = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    const previousTotal = board?.totalFound;
    board = await fetchOnce(request.buildUrl(slug, page), options, slug, source, request, limits);
    // A changing SmartRecruiters total can shift a live job behind the next offset.
    if (page > 0 && board.totalFound !== previousTotal) totalChanged = true;
    jobs.push(...board.jobs);
    if (!board.more) break;
  }
  logger.info(`Fetched ${jobs.length} jobs from ${slug} (${source})`);
  // Cut off at the cap: the diff mustn't close the jobs past it. 189 boards read only
  // to their first 100 jobs closed ~2,000 open ones a weeknight (2026-12-22).
  return { jobs, name: board.name, truncated: board.more || totalChanged };
}

module.exports = { fetchJobBoard, FetchError };

const { contentHash } = require('../../utils');
const { fetchHttp2 } = require('../../utils/http2');
const { normalizeLocation, sanitizeDescription } = require('../shared');

// The public /wday/cxs/{tenant}/{site}/jobs list endpoint has no description
// and only a relative date ("Posted 30+ Days Ago"); both live on each posting's
// detail record (fetchDetail), one request per job. Not a fetchDescription:
// Workday's Cloudflare allows this server only a few detail requests a minute,
// shared with the scrape's list requests, so the diff can't make them; a
// daytime trickle does (backfillWorkdayDetails).
// `_boardUrl` is injected by the fetch layer (not part of Workday's own response) —
// it's the only way to turn `externalPath` into an absolute URL, since Workday embeds
// no host/tenant info in each job.
// Some boards send no locationsText, and a multi-location job's is "3 Locations".
// The job's path still names its main location: /job/Kansas-City-MO/Clerk_JR1.
function placeText(raw) {
  const text = (raw.locationsText || '').trim();
  if (text && !/^\d+ Locations?$/i.test(text)) return text;
  const parts = (raw.externalPath || '').split('/').filter(Boolean);
  return [parts.length === 3 ? parts[1].replace(/-/g, ' ') : '', text].filter(Boolean).join('; ');
}

// "Posted Today", "Posted Yesterday", "Posted 3 Days Ago", "Posted 30+ Days Ago", as that
// day's midnight. Half a day for "Today": the nightly scrape reads it just after 00:00 UTC,
// when "Today" is still the day before in the Americas. Stamped with the scrape time, each
// night's 20,000 Workday jobs filled the first 16 pages of "Newest first".
function postedAt(postedOn = '') {
  const daysAgo = /today/i.test(postedOn) ? 0.5
    : /yesterday/i.test(postedOn) ? 1
      : Number(/(\d+)\+? days? ago/i.exec(postedOn)?.[1] ?? 0);
  const date = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  if (daysAgo) date.setUTCHours(0, 0, 0, 0);
  return date.toISOString();
}

function normalizeJob(raw) {
  // externalPath ("/job/Santa-Clara/Engineer_JR123") has slashes, but jobId
  // must pass /jobs/[jobId] and /api/jobs/batch's ^[a-zA-Z0-9_-]{1,64}$ check.
  // The last segment is a title slug ending in Workday's requisition id, so
  // other characters become "-" and a long title is trimmed from the front.
  const segment = (raw.externalPath || '').split('/').filter(Boolean).pop();
  if (!segment) return null;
  const jobId = segment.replace(/[^\w-]/g, '-').slice(-64);

  const normalizedLocation = normalizeLocation(raw.locationsText, /remote/i.test(raw.remoteType || ''));
  const url = raw._boardUrl ? `${raw._boardUrl}${raw.externalPath}` : null;

  return {
    jobId,
    title: raw.title || 'Untitled',
    location: normalizedLocation.location,
    locationRaw: placeText(raw),
    remote: normalizedLocation.remote,
    description: '',
    applyUrl: url,
    jobUrl: url,
    publishedAt: postedAt(raw.postedOn),
    contentHash: contentHash(
      raw.title,
      normalizedLocation.location,
      raw.remoteType,
      String(normalizedLocation.remote)
    ),
  };
}

// A posting's detail record, /wday/cxs/{tenant}/{site}/job/...: its
// description and its real posting date (the list only has "Posted 3 Days Ago").
// A failed request throws an error carrying its HTTP `status`.
async function fetchDetail(jobUrl) {
  const url = new URL(jobUrl);
  const tenant = url.hostname.split('.')[0];
  // HTTP/2: Workday's Cloudflare 429s Node's HTTP/1.1 (utils/http2.js).
  const res = await fetchHttp2(`${url.origin}/wday/cxs/${tenant}${url.pathname}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    res.body.resume(); // drain, so the stream closes
    throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  }
  const info = (await res.json())?.jobPostingInfo;
  return {
    description: sanitizeDescription(info?.jobDescription) || null,
    publishedAt: /^\d{4}-\d{2}-\d{2}$/.test(info?.startDate || '') ? `${info.startDate}T00:00:00.000Z` : null,
  };
}

// No filterRaw: the CXS jobs endpoint only ever lists live/public postings.
module.exports = { normalizeJob, fetchDetail };

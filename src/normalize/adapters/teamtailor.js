const { contentHash } = require('../../utils');
const { sanitizeDescription, sanitizeUrl, normalizeLocation } = require('../shared');

function formatLocation(jobLocation) {
  const place = Array.isArray(jobLocation) ? jobLocation[0] : jobLocation;
  const addr = place?.address;
  if (!addr) return 'Unknown';
  return [addr.addressLocality, addr.addressRegion, addr.addressCountry].filter(Boolean).join(', ') || 'Unknown';
}

// Teamtailor's public feed is a generic JSON Feed (jsonfeed.org) with ATS-specific
// data tucked into the `_jobposting` schema.org extension — no ATS-specific fields
// live on the top-level item itself.
function normalizeJob(raw) {
  const jobId = raw.id;
  if (!jobId) return null;

  const jp = raw._jobposting || {};
  const normalizedLocation = normalizeLocation(formatLocation(jp.jobLocation), /remote/i.test(raw.title || ''));
  const description = sanitizeDescription(raw.content_html || jp.description);
  // No remote flag in the feed — infer the same way the Greenhouse adapter does.

  const publishedAt = jp.datePosted || raw.date_published
    ? new Date(jp.datePosted || raw.date_published).toISOString()
    : new Date().toISOString();

  // No pay: schema.org baseSalary is rarely filled in, and its sub-shape varies
  // across Teamtailor tenants, so it's left unset rather than guessed at.
  return {
    jobId,
    title: raw.title || 'Untitled',
    location: normalizedLocation.location,
    locationRaw: normalizedLocation.raw,
    employmentType: jp.employmentType || null,
    remote: normalizedLocation.remote,
    description,
    applyUrl: sanitizeUrl(raw.url),
    jobUrl: sanitizeUrl(raw.url),
    publishedAt,
    contentHash: contentHash(raw.title, normalizedLocation.location, description, String(normalizedLocation.remote)),
  };
}

// No filterRaw: jobs.json only ever lists currently live postings.
module.exports = { normalizeJob };

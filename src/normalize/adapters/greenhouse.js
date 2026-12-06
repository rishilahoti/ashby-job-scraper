const { contentHash } = require('../../utils');
const { sanitizeDescription, decodeHtmlEntities, sanitizeUrl, normalizeLocation } = require('../shared');

function normalizeJob(raw) {
  const jobId = raw.id != null ? String(raw.id) : null;
  if (!jobId) return null;

  const normalizedLocation = normalizeLocation(raw.location?.name);
  const description = sanitizeDescription(decodeHtmlEntities(raw.content));

  const publishedAt = raw.first_published || raw.updated_at
    ? new Date(raw.first_published || raw.updated_at).toISOString()
    : new Date().toISOString();

  // No team, department or employment type: Greenhouse's public board API doesn't expose them.
  return {
    jobId,
    title: raw.title || 'Untitled',
    location: normalizedLocation.location,
    locationRaw: normalizedLocation.raw,
    remote: normalizedLocation.remote,
    description,
    applyUrl: sanitizeUrl(raw.absolute_url),
    jobUrl: sanitizeUrl(raw.absolute_url),
    publishedAt,
    contentHash: contentHash(raw.title, normalizedLocation.location, description, String(normalizedLocation.remote)),
  };
}

// No filterRaw: Greenhouse's board endpoint only lists open, published jobs already.
module.exports = { normalizeJob };

const fs = require('fs');
const path = require('path');
const { logger } = require('../utils');
const { ADAPTERS } = require('../normalize');

const REGISTRY_PATH = path.resolve(__dirname, 'registry.json');
const SUPPORTED_SOURCES = Object.keys(ADAPTERS);
// `start` runs the pipeline on every container restart; this gate is what
// stops those runs re-scraping companies the nightly run just did.

function loadRegistry() {
  const raw = fs.readFileSync(REGISTRY_PATH, 'utf-8');
  return JSON.parse(raw);
}

async function getEnabledCompaniesWithDb(pool) {
  const enabled = loadRegistry();

  const key = c => `${c.source || 'ashby'}:${c.slug.toLowerCase()}`;
  const enabledKeys = new Set(enabled.map(key));

  try {
    const { rows } = await pool.query(
      'SELECT name, slug, source FROM companies'
    );

    let dbOnlyCount = 0;
    for (const row of rows) {
      const source = row.source || 'ashby';
      const rowKey = `${source}:${row.slug.toLowerCase()}`;
      if (!enabledKeys.has(rowKey)) {
        enabled.push({
          company: row.name,
          slug: row.slug,
          source,
        });
        enabledKeys.add(rowKey);
        dbOnlyCount++;
      }
    }

    if (dbOnlyCount > 0) {
      logger.info(`Discovered ${dbOnlyCount} companies from DB not in registry`);
    }
  } catch (err) {
    logger.warn(`Could not read companies from DB, using registry only: ${err.message}`);
  }

  return enabled;
}

const SLUG_MAX_LEN = 128;
const SLUG_REGEX = /^[a-zA-Z0-9_-]+$/;
const WORKDAY_SLUG_REGEX = /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/;
// North American Teamtailor boards only answer on acme.na.teamtailor.com
// (acme.teamtailor.com 404s), so the region stays in the slug.
const TEAMTAILOR_SLUG_REGEX = /^[a-zA-Z0-9_-]+(\.na)?$/;
const SLUG_REGEX_BY_SOURCE = { workday: WORKDAY_SLUG_REGEX, teamtailor: TEAMTAILOR_SLUG_REGEX };

function isValidSlug(slug, source = 'ashby') {
  return (
    typeof slug === 'string' &&
    slug.length > 0 &&
    slug.length <= SLUG_MAX_LEN &&
    (SLUG_REGEX_BY_SOURCE[source] || SLUG_REGEX).test(slug)
  );
}

function addCompany(slug, name, source = 'ashby') {
  const normalizedSource = typeof source === 'string' ? source.trim().toLowerCase() : source;

  if (!isValidSlug(slug, normalizedSource)) {
    const format = normalizedSource === 'workday'
      ? 'tenant/wdHost/site (each segment may contain alphanumeric characters, hyphens, or underscores)'
      : 'alphanumeric, hyphen, underscore only';
    logger.warn(`Invalid slug rejected: "${slug}" (${format}; max ${SLUG_MAX_LEN} chars)`);
    return false;
  }
  if (!SUPPORTED_SOURCES.includes(normalizedSource)) {
    logger.warn(`Invalid source rejected: "${source}" (expected one of ${SUPPORTED_SOURCES.join(', ')})`);
    return false;
  }

  const normalizedSlug = slug.toLowerCase();
  const registry = loadRegistry();
  const exists = registry.find(c => c.slug.toLowerCase() === normalizedSlug && (c.source || 'ashby') === normalizedSource);
  if (exists) {
    logger.warn(`Company with slug "${slug}" already exists for source "${normalizedSource}"`);
    return false;
  }

  registry.push({
    company: name || slug,
    slug: normalizedSlug,
    source: normalizedSource,
  });

  fs.writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2) + '\n', 'utf-8');
  logger.info(`Added company "${name || slug}" (${normalizedSlug}, ${normalizedSource}) to registry`);
  return true;
}

// A board with no successful scrape for a week is dead (the company left the
// ATS: 404; its feed outgrew the size cap), and ~500 of them failed every
// night. They're tried on one day a week instead, picked from the key so the
// retries spread out; one that works again is back to daily from then on.
const DEAD_AFTER_HOURS = 7 * 24;

function weekday(key) {
  let sum = 0;
  for (const ch of key) sum += ch.charCodeAt(0);
  return sum % 7;
}

// Due = not scraped yet this UTC day. So the nightly run (00:00 UTC) covers every
// board and a restart only what that run missed. It was "not in the last 12 h":
// a restart the afternoon before left the 2026-12-15 night 658 of 25K boards.
// Longest wait first: in a fixed order the boards at the end met the rate limit
// every night (the same 34 Workable ones, 2026-12-20 to 22).
function getDueCompanies(companiesLastScraped, allCompanies, now = Date.now()) {
  const today = Math.floor(now / (24 * 60 * 60 * 1000)) % 7;

  const keyOf = (company) => `${company.source || 'ashby'}:${company.slug.toLowerCase()}`;
  const waitedSince = (company) => new Date(companiesLastScraped[keyOf(company)] ?? 0).getTime();

  return allCompanies.filter(company => {
    const key = keyOf(company);
    const lastScraped = companiesLastScraped[key];
    if (!lastScraped) return true;
    const elapsed = (now - new Date(lastScraped).getTime()) / (1000 * 60 * 60);
    if (elapsed >= DEAD_AFTER_HOURS) return weekday(key) === today;
    return new Date(lastScraped).getTime() < new Date(now).setUTCHours(0, 0, 0, 0);
  }).sort((a, b) => waitedSince(a) - waitedSince(b));
}

module.exports = {
  loadRegistry,
  getEnabledCompaniesWithDb,
  addCompany,
  getDueCompanies,
  isValidSlug,
  SUPPORTED_SOURCES,
};

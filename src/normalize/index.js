const { logger } = require('../utils');
const ashby = require('./adapters/ashby');
const lever = require('./adapters/lever');
const greenhouse = require('./adapters/greenhouse');
const workable = require('./adapters/workable');
const recruitee = require('./adapters/recruitee');
const teamtailor = require('./adapters/teamtailor');
const pinpoint = require('./adapters/pinpoint');
const smartrecruiters = require('./adapters/smartrecruiters');
const workday = require('./adapters/workday');
const keka = require('./adapters/keka');
const rippling = require('./adapters/rippling');
const personio = require('./adapters/personio');
const breezy = require('./adapters/breezy');
const yc = require('./adapters/yc');
const wellfound = require('./adapters/wellfound');

const ADAPTERS = { ashby, lever, greenhouse, workable, recruitee, teamtailor, pinpoint, smartrecruiters, workday, keka, rippling, personio, breezy, yc, wellfound };

// What an adapter leaves out: most boards have no team, type or structured pay.
const DEFAULTS = {
  team: null, department: null, employmentType: null,
  compensationSummary: null, compensationMin: null, compensationMax: null,
  compensationCurrency: null, compensationInterval: null,
};

// One raw posting as a job row, or null when the adapter can't read it. The
// scraper and the web app's +Add route both go through here.
function normalizeJob(source, raw, company) {
  const job = ADAPTERS[source].normalizeJob(raw, company);
  return job && { ...DEFAULTS, ...job, company, source, scrapedAt: new Date().toISOString() };
}

function normalizeResponse(apiResponse, company, source = 'ashby') {
  const adapter = ADAPTERS[source];
  if (!adapter) {
    logger.warn(`Unknown source "${source}" for ${company} — skipping`);
    return [];
  }

  if (!apiResponse || !Array.isArray(apiResponse.jobs)) {
    logger.warn(`No jobs array in response for ${company}`);
    return [];
  }

  const jobs = (adapter.filterRaw?.(apiResponse.jobs) ?? apiResponse.jobs)
    .map(j => normalizeJob(source, j, company))
    .filter(Boolean);

  logger.debug(`Normalized ${jobs.length} jobs for ${company} (${source})`);
  return jobs;
}

module.exports = { normalizeResponse, normalizeJob, ADAPTERS };

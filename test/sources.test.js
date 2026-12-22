const test = require('node:test');
const assert = require('node:assert/strict');

const { getDueCompanies, SUPPORTED_SOURCES } = require('../src/sources');

test('all implemented ATS providers can be registered', () => {
  assert.deepEqual(SUPPORTED_SOURCES, [
    'ashby',
    'lever',
    'greenhouse',
    'workable',
    'recruitee',
    'teamtailor',
    'pinpoint',
    'smartrecruiters',
    'workday',
    'keka',
    'rippling',
    'personio',
    'breezy',
    'yc',
    'wellfound',
  ]);
});

test('newly registered companies without scrape history are due immediately', () => {
  const companies = [
    {
      company: 'Acme',
      slug: 'acme',
      source: 'workable',
    },
  ];

  assert.deepEqual(getDueCompanies({}, companies), companies);
});

test('source-specific Workday slugs retain their tenant, host, and site segments', () => {
  const workdayCompany = {
    company: 'Acme',
    slug: 'acme/wd5/careers',
    source: 'workday',
  };

  assert.deepEqual(getDueCompanies({}, [workdayCompany]), [workdayCompany]);
});

test('scrape history is keyed by source and slug', () => {
  const companies = [
    {
      company: 'Acme Workable',
      slug: 'acme',
      source: 'workable',
    },
    {
      company: 'Acme Lever',
      slug: 'acme',
      source: 'lever',
    },
  ];

  const recentlyScraped = new Date().toISOString();
  assert.deepEqual(
    getDueCompanies({ 'workable:acme': recentlyScraped }, companies),
    [companies[1]]
  );
});

test('the nightly run covers every board, a restart only what it missed', () => {
  const company = { company: 'Acme', slug: 'acme', source: 'ashby' };
  const due = (last, now) => getDueCompanies({ 'ashby:acme': last }, [company], Date.parse(now)).length === 1;
  // 2026-12-15: a full scrape the afternoon before must not cost the night's.
  assert.equal(due('2026-12-14T14:30:00Z', '2026-12-15T00:01:00Z'), true);
  assert.equal(due('2026-12-15T00:40:00Z', '2026-12-15T14:14:00Z'), false);
  // Restarted halfway through the night: the rest are still due.
  assert.equal(due('2026-12-14T00:50:00Z', '2026-12-15T00:30:00Z'), true);
});

test('the boards that waited longest go first, so a rate limit does not cost the same ones every night', () => {
  const companies = ['fresh', 'old', 'new'].map((slug) => ({ company: slug, slug, source: 'ashby' }));
  const now = Date.parse('2026-12-23T00:01:00Z');
  const due = getDueCompanies({ 'ashby:fresh': '2026-12-22T01:00:00Z', 'ashby:old': '2026-12-20T01:00:00Z' }, companies, now);
  assert.deepEqual(due.map((c) => c.slug), ['new', 'old', 'fresh']);
});

test('a board dead for a week is retried on one day a week, not every run', () => {
  const company = { company: 'Gone', slug: 'gone', source: 'ashby' };
  const DAY = 24 * 60 * 60 * 1000;
  const start = Date.UTC(2026, 11, 14, 0, 30);
  const due = [];
  for (let d = 0; d < 7; d++) {
    const now = start + d * DAY;
    if (getDueCompanies({ 'ashby:gone': new Date(start - 8 * DAY).toISOString() }, [company], now).length) due.push(d);
  }
  assert.equal(due.length, 1);
  // Six days without a success is still daily.
  assert.deepEqual(getDueCompanies({ 'ashby:gone': new Date(start - 6 * DAY).toISOString() }, [company], start), [company]);
});

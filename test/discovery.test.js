const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('fs');
const os = require('os');
const path = require('path');
const { slugFromCrawledUrl, readSlugFile, fetchCandidateSlugs } = require('../src/discovery');
const { isValidSlug } = require('../src/sources');

test('subdomain sources take the company from the hostname', () => {
  assert.equal(slugFromCrawledUrl('recruitee', 'https://acme.recruitee.com/o/backend-engineer'), 'acme');
  assert.equal(slugFromCrawledUrl('pinpoint', 'https://acme.pinpointhq.com/en/postings/abc'), 'acme');
  assert.equal(slugFromCrawledUrl('teamtailor', 'https://Acme.teamtailor.com/jobs'), 'acme');
});

test("the providers' own subdomains are not company boards", () => {
  assert.equal(slugFromCrawledUrl('recruitee', 'https://www.recruitee.com/en/pricing'), null);
  assert.equal(slugFromCrawledUrl('recruitee', 'https://support.recruitee.com/articles/1'), null);
  assert.equal(slugFromCrawledUrl('recruitee', 'https://www.acme.recruitee.com/'), null);
  assert.equal(slugFromCrawledUrl('pinpoint', 'https://pinpointhq.com/pricing'), null);
});

test('North American Teamtailor boards keep their region in the slug', () => {
  assert.equal(slugFromCrawledUrl('teamtailor', 'https://acme.na.teamtailor.com/jobs/123-engineer'), 'acme.na');
  assert.equal(isValidSlug('acme.na', 'teamtailor'), true);
  assert.equal(isValidSlug('acme.eu', 'teamtailor'), false);
  assert.equal(isValidSlug('acme.na', 'recruitee'), false);
});

test('Workday slugs are tenant/wdHost/site, skipping a locale segment', () => {
  assert.equal(
    slugFromCrawledUrl('workday', 'https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/Santa-Clara/Engineer_JR123'),
    'nvidia/wd5/nvidiaexternalcareersite'
  );
  assert.equal(slugFromCrawledUrl('workday', 'https://acme.wd1.myworkdayjobs.com/Careers'), 'acme/wd1/careers');
  assert.equal(slugFromCrawledUrl('workday', 'https://acme.wd1.myworkdayjobs.com/'), null);
  assert.equal(slugFromCrawledUrl('workday', 'https://www.myworkdayjobs.com/en-US/Careers'), null);
});

test('Keka boards are only the /careers pages of a company subdomain', () => {
  assert.equal(slugFromCrawledUrl('keka', 'https://advantum.keka.com/careers/jobdetails/127554'), 'advantum');
  assert.equal(slugFromCrawledUrl('keka', 'https://acaindia.keka.com/careers/'), 'acaindia');
  // The same subdomain's HR app and the vendor's own site aren't job boards.
  assert.equal(slugFromCrawledUrl('keka', 'https://advantum.keka.com/robots.txt'), null);
  assert.equal(slugFromCrawledUrl('keka', 'https://www.keka.com/careers'), null);
});

test('path-based sources still take the first path segment', () => {
  assert.equal(slugFromCrawledUrl('ashby', 'https://jobs.ashbyhq.com/Notion/abc'), 'notion');
  assert.equal(slugFromCrawledUrl('ashby', 'https://jobs.ashbyhq.com/api/non-user-graphql'), null);
  assert.equal(slugFromCrawledUrl('smartrecruiters', 'https://jobs.smartrecruiters.com/BMWDealerCareers/123'), 'BMWDealerCareers');
});

test('garbage URLs yield no slug', () => {
  assert.equal(slugFromCrawledUrl('ashby', 'not a url'), null);
  assert.equal(slugFromCrawledUrl('ashby', 'https://jobs.ashbyhq.com/acme%22%3E'), null);
});

test('Rippling board URLs drop a locale or /embed prefix', () => {
  assert.equal(slugFromCrawledUrl('rippling', 'https://ats.rippling.com/arine/jobs'), 'arine');
  assert.equal(slugFromCrawledUrl('rippling', 'https://ats.rippling.com/en-GB/acme-co/jobs/abc'), 'acme-co');
  assert.equal(slugFromCrawledUrl('rippling', 'https://ats.rippling.com/embed/acme/jobs'), 'acme');
});

test('readSlugFile keeps valid slugs with their optional names', () => {
  const file = path.join(os.tmpdir(), `slugs-${process.pid}.txt`);
  fs.writeFileSync(file, 'Stripe\tStripe Inc\r\nbad slug!\n\nlinear\n');
  assert.deepEqual([...readSlugFile(file, 'greenhouse')], [['stripe', 'Stripe Inc'], ['linear', '']]);
  fs.writeFileSync(file, 'acme/wd5/Careers\tAcme\n');
  assert.deepEqual([...readSlugFile(file, 'workday')], [['acme/wd5/careers', 'Acme']]);
  fs.unlinkSync(file);
});

test('Personio and Breezy boards come from their subdomains', () => {
  assert.equal(slugFromCrawledUrl('personio', 'https://1nce.jobs.personio.de/job/2509340'), '1nce');
  assert.equal(slugFromCrawledUrl('breezy', 'https://nexthire.breezy.hr/p/abc'), 'nexthire');
  assert.equal(slugFromCrawledUrl('breezy', 'https://www.breezy.hr/pricing'), null);
});

test('Wellfound boards are the second segment of /company/ URLs', () => {
  assert.equal(slugFromCrawledUrl('wellfound', 'https://wellfound.com/company/fuzehq/jobs'), 'fuzehq');
  assert.equal(slugFromCrawledUrl('wellfound', 'https://wellfound.com/company/100ms'), '100ms');
  assert.equal(slugFromCrawledUrl('wellfound', 'https://wellfound.com/jobs/2448180-software-engineer'), null);
});

test('path discovery reads beyond the first page, deduplicates and honors an explicit URL limit', async (t) => {
  t.mock.method(global, 'fetch', async (url) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === '/collinfo.json') return Response.json([{ id: 'test' }]);
    if (searchParams.has('showNumPages')) return Response.json({ pages: 2 });
    const slug = searchParams.get('page') === '1' ? 'zebra' : 'alpha';
    return new Response(['alpha', slug].map((s) => JSON.stringify({ url: 'https://jobs.ashbyhq.com/' + s })).join('\n'));
  });
  assert.deepEqual(await fetchCandidateSlugs('ashby'), ['alpha', 'zebra']);
  assert.deepEqual(await fetchCandidateSlugs('ashby', 2), ['alpha']);
  await assert.rejects(fetchCandidateSlugs('ashby', NaN), /cdx-limit/);
});

test('the source deadline stops page retries and keeps earlier candidates', async (t) => {
  const controller = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => controller.signal);
  const pages = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === '/collinfo.json') return Response.json([{ id: 'test' }]);
    if (searchParams.has('showNumPages')) return Response.json({ pages: 10 });
    pages.push(searchParams.get('page'));
    if (pages.length === 2) controller.abort();
    options?.signal.throwIfAborted();
    return Response.json({ url: 'https://jobs.ashbyhq.com/first' });
  });
  assert.deepEqual(await fetchCandidateSlugs('ashby'), ['first']);
  assert.deepEqual(pages, ['0', '1']);
});

test('large indexes cover all pages in three weekly runs, with ten page requests per run', async (t) => {
  const seen = new Set();
  let week = 0;
  t.mock.method(Date, 'now', () => week * 7 * 86400000);
  t.mock.method(global, 'fetch', async (url) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === '/collinfo.json') return Response.json([{ id: 'test' }]);
    if (searchParams.has('showNumPages')) return Response.json({ pages: 29 });
    const page = Number(searchParams.get('page'));
    seen.add(page);
    return Response.json({ url: 'https://tenant' + page + '.wd1.myworkdayjobs.com/careers' });
  });
  for (; week < 3; week++) assert.equal((await fetchCandidateSlugs('workday')).length, 10);
  assert.equal(seen.size, 29);
});

import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { canShowReportAds, dateRange, REPORT_SQL, share, similarJobsHref } from "./insights.ts";

test("report dates cover seven complete UTC days, including across New Year", () => {
  assert.equal(dateRange("2027-01-03", 0), "Dec 27, 2026 – Jan 2, 2027");
  assert.equal(dateRange("2027-01-03", 7), "Dec 20, 2026 – Dec 26, 2026");
  assert.equal(dateRange("2027-01-03", 0, 14), "Dec 20, 2026 – Jan 2, 2027");
});

const localDb = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? "");
test("first discovery survives a company rename, even if the original copy closed", { skip: !localDb }, async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query(`
      WITH jobs AS (
        SELECT row_number() OVER () AS id, job_id, company, is_active,
          $1::timestamptz - age * interval '24 hours' AS created_at,
          'Engineering' AS department_group, false AS remote, NULL::int AS min_years,
          '{}'::text[] AS matched_keywords, 'USD' AS compensation_currency,
          'YEAR' AS compensation_interval, 100000 AS compensation_min, 120000 AS compensation_max
        FROM (VALUES ('old','A',20,true), ('old','AA',1,true),
                     ('prior','B',10,false), ('prior','BB',1,true),
                     ('latest','C',7,true), ('latest','CC',2,true),
                     ('closed','D',1,false), ('today','E',0,true)) v(job_id, company, age, is_active)
      )
      SELECT * FROM (${REPORT_SQL}) report`, ["2026-11-05T00:00:00Z", [], []]);
    assert.deepEqual(rows[0].departments, [{ name: "Engineering", recent: 1, previous: 1, remote: 0, known: 0, early: 0 }]);
    assert.deepEqual(rows[0].salaries, []);
  } finally {
    await db.end();
  }
});

test("a missing or thin report cannot carry ads", () => {
  const trend = (name: string) => ({ name, recent: 50, previous: 40 });
  const report = {
    departments: ["Engineering", "Sales", "IT"].map(name => ({ ...trend(name), remote: 10, known: 20, early: 5 })),
    skills: ["python", "java", "rust"].map(trend),
    employers: ["A", "B", "C"].map(trend),
  };
  assert.equal(canShowReportAds(report), true);
  assert.equal(canShowReportAds({ ...report, employers: [] }), false);
  assert.equal(canShowReportAds({ ...report, skills: [] }), false);
  assert.equal(canShowReportAds({ ...report, departments: [] }), false);
  assert.equal(canShowReportAds({ ...report, departments: report.departments.map(d => ({ ...d, name: "Other" })) }), false);
  assert.equal(canShowReportAds({ ...report, departments: report.departments.map(d => ({ ...d, previous: 0 })) }), false);
});

test("missing data is distinct from a measured zero", () => {
  assert.equal(share(0, 0), "—");
  assert.equal(share(0, 15), "0.0%");
  assert.equal(share(1, 3), "33.3%");
});

test("similar roles link to real feed filters, without claiming a resume match", () => {
  const link = similarJobsHref({ departmentGroup: "Data & AI", matchedKeywords: ["python", "ai"], remote: true, company: "A" });
  assert.equal(link, "/?department=Data+%26+AI&tags=python&remote=true&sort=newest");
  assert.equal(similarJobsHref({ departmentGroup: "Other", matchedKeywords: [], remote: false, company: "A&B" }),
    "/?company=A%26B&sort=newest");
  const href = (departmentGroup: string, matchedKeywords: string[]) =>
    similarJobsHref({ departmentGroup, matchedKeywords, remote: false, company: "A" });
  assert.equal(href("Healthcare", ["react"]), "/?department=Healthcare&sort=newest");
  assert.equal(href("Engineering", ["junior", "python"]), "/?department=Engineering&tags=python&sort=newest");
  assert.equal(href("Engineering", ["junior"]), "/?department=Engineering&sort=newest");
});

import test from "node:test";
import assert from "node:assert/strict";
import { canShowReportAds, dateRange, share, similarJobsHref } from "./insights.ts";

test("report dates cover seven complete UTC days, including across New Year", () => {
  assert.equal(dateRange("2027-01-03", 0), "Dec 27, 2026 – Jan 2, 2027");
  assert.equal(dateRange("2027-01-03", 7), "Dec 20, 2026 – Dec 26, 2026");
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
});

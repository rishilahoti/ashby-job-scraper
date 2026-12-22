import test from "node:test";
import assert from "node:assert/strict";
import { employmentTypes, employmentTypeSql } from "./employment-type.ts";

test("employmentTypes reads every source's spelling", () => {
  // Real values, one or more per source (2026-12).
  for (const t of ["FullTime", "Full-time", "FULL_TIME", "fulltime_permanent", "permanent, full-time", "Full Time Hybrid"]) {
    assert.deepEqual(employmentTypes(t), ["FullTime"], t);
  }
  for (const t of ["PartTime", "Part - Time", "PART_TIME", "parttime_permanent"]) assert.deepEqual(employmentTypes(t), ["PartTime"], t);
  for (const t of ["Contract", "CONTRACTOR", "freelance"]) assert.deepEqual(employmentTypes(t), ["Contract"], t);
  for (const t of ["Intern", "INTERN", "Internship"]) assert.deepEqual(employmentTypes(t), ["Intern"], t);
  assert.deepEqual(employmentTypes("Temporary"), ["Temporary"]);
  assert.deepEqual(employmentTypes("intern, part-time"), ["PartTime", "Intern"]);
  for (const t of ["permanent, full-or-part-time", "Full-time or Part-time", "Full Time/Part Time"]) {
    assert.deepEqual(employmentTypes(t), ["FullTime", "PartTime"], t);
  }
  // Says none of them: "International" is not an internship.
  for (const t of [null, "", "Permanent", "CDI", "Remote", "International"]) assert.deepEqual(employmentTypes(t), [], String(t));
});

const SPELLINGS = ["FullTime", "permanent, full-time", "Part-time", "Contract", "Seasonal", "Internship", "CDI"];

test("employmentTypeSql: Full Time keeps jobs that don't say, and puts them last", () => {
  const params: (string | number | boolean | string[])[] = [];
  const { where, unknownLast } = employmentTypeSql(params, "FullTime", SPELLINGS);
  assert.deepEqual(params[0], ["FullTime", "permanent, full-time"]);
  assert.deepEqual(params[1], ["Part-time", "Contract", "Seasonal", "Internship"]);
  assert.match(where, /employment_type IS NULL/);
  // Unless the title says it's something else: "Engineer (Contract)", "Marketing Intern".
  assert.equal(where.match(/title !~\*/g)?.length, 3);
  assert.match(unknownLast!, /IS NOT TRUE/);
});

test("employmentTypeSql: the other types need the type or the title to say so", () => {
  for (const [type, spellings] of [["Intern", ["Internship"]], ["Contract", ["Contract", "Seasonal"]], ["PartTime", ["Part-time"]]] as const) {
    const params: (string | number | boolean | string[])[] = [];
    const { where, unknownLast } = employmentTypeSql(params, type, SPELLINGS);
    assert.deepEqual(params[0], spellings, type);
    assert.match(where, /title ~\*/, type);
    assert.doesNotMatch(where, /IS NULL/, type);
    assert.equal(unknownLast, undefined, type);
  }
});

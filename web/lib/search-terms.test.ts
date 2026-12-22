import test from "node:test";
import assert from "node:assert/strict";
import { isSpecialTerm, buildSearchSql, cleanSearch } from "./search-terms.ts";

test("isSpecialTerm flags only symbols and acronyms lost by full-text search", () => {
  assert.equal(isSpecialTerm("A+"), true);
  for (const t of ["IT", "it", "It"]) assert.equal(isSpecialTerm(t), true, t);
  assert.equal(isSpecialTerm("C"), true);
  assert.equal(isSpecialTerm("of"), false); // lowercase filler, leave to FTS to drop
  assert.equal(isSpecialTerm("director"), false);
  assert.equal(isSpecialTerm("node"), false);
  // FTS handles these (and searches description/location too) — a title-only
  // literal match would lose "London, UK", "front-end" in descriptions, etc.
  for (const t of ["AI", "UK", "Node.js", "front-end", "Engineer,", "Sr."]) {
    assert.equal(isSpecialTerm(t), false, t);
  }
});

test("buildSearchSql: indexed languages search descriptions, bare C still requires a title word", () => {
  for (const text of ["C++", "c++17", "C#", "F#", "C/C++", "C# .NET", ".NET", "C++ engineer"]) {
    const sql = buildSearchSql([], text);
    assert.match(sql, /job_search_ids/, text);
    assert.doesNotMatch(sql, /title ~\*/, text);
  }
  const params: (string | number | boolean | string[])[] = [];
  assert.match(buildSearchSql(params, "C"), /title ~\*/);
  assert.equal(params[0], "(^|[^a-zA-Z0-9+#])C($|[^a-zA-Z0-9+#])");
});

test("buildSearchSql: mixed query ANDs a literal title match with FTS on the rest", () => {
  const params: (string | number | boolean | string[])[] = [];
  const sql = buildSearchSql(params, "Director of IT");
  assert.match(sql, /title ~\* \$1[\s\S]*AND[\s\S]*job_search_ids/);
  assert.equal(params[1], "Director of"); // "IT" pulled out; "of" left for FTS to drop as a stopword
});

test("buildSearchSql: quoted websearch syntax is left untouched", () => {
  const params: (string | number | boolean | string[])[] = [];
  const sql = buildSearchSql(params, '"machine learning"');
  // The array form (one bitmap scan), not IN (one primary-key probe per match).
  assert.match(sql, /^id = ANY\(ARRAY\(SELECT job_search_ids\(q\)/);
  assert.doesNotMatch(sql, /title ~\*/);
  assert.equal(params.length, 1);
  assert.equal(params[0], '"machine learning"');
});

test("buildSearchSql: every FTS query is compound-split to match the indexed side", () => {
  for (const q of ['"node.js engineer"', "Node.js developer"]) {
    const sql = buildSearchSql([], q);
    assert.match(sql, /websearch_to_tsquery\('english', split_compound_words\(\$1\)\)/, q);
  }
});

test("cleanSearch: a dash on its own is punctuation, not 'exclude the next word'", () => {
  for (const [typed, sent] of [
    ["Software Engineer - Backend", "Software Engineer Backend"],
    ["Engineer – Payments —", "Engineer Payments"],
    ["engineer -senior", "engineer -senior"],
    ["front-end", "front-end"],
    ["\0 - ", ""],
  ]) {
    assert.equal(cleanSearch(typed, 200), sent);
  }
});

test("buildSearchSql: only excluded words ('-senior') never reads the whole index", () => {
  assert.match(buildSearchSql([], "-senior"), /WHERE querytree\(q\) NOT IN \('', 'T'\)/);
});

test("exclusions still cover the whole term after splitting compound words", () => {
  for (const word of ["fullstack", "front-end", "Node.js", "AI/ML", "C++17"]) {
    const params: (string | number | boolean | string[])[] = [];
    buildSearchSql(params, `engineer -${word} -"data science" "a -b"`);
    assert.deepEqual(params, [`engineer -"${word}" -"data science" "a -b"`]);
  }
});

test("buildSearchSql: a typed place also finds that place's jobs, on top of the text matches", () => {
  const params: (string | number | boolean | string[])[] = [];
  const sql = buildSearchSql(params, "software engineer india", ["India"]);
  assert.deepEqual(params, ["software engineer india", ["India"], "software engineer"]);
  assert.match(sql, /UNION ALL SELECT id FROM jobs WHERE is_active = TRUE AND places && \$2::text\[\] AND id IN \(/);
  // One list of ids: OR-ing two made Postgres scan the table and time out.
  assert.equal(sql.match(/ANY\(ARRAY\(/g)?.length, 1);

  assert.match(buildSearchSql([], "remote"), /UNION ALL SELECT id FROM jobs WHERE is_active = TRUE AND remote = TRUE\)/);
  // Search syntax goes to Postgres as typed.
  for (const s of ['"new york" nurse', "engineer -india", "india OR nepal"]) {
    assert.doesNotMatch(buildSearchSql([], s, ["India", "New York (United States)"]), /UNION/, s);
  }
});

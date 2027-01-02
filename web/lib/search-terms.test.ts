import test from "node:test";
import assert from "node:assert/strict";
import { isSpecialTerm, buildSearchSql, cleanSearch, searchOrderSql } from "./search-terms.ts";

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
    assert.match(sql, /search_tsv @@/, text);
    assert.doesNotMatch(sql, /title ~\*/, text);
  }
  const params: (string | number | boolean | string[])[] = [];
  assert.match(buildSearchSql(params, "C"), /title ~\*/);
  assert.equal(params[0], "(^|[^a-zA-Z0-9+#])C($|[^a-zA-Z0-9+#])");
});

test("buildSearchSql: mixed query ANDs a literal title match with FTS on the rest", () => {
  const params: (string | number | boolean | string[])[] = [];
  const sql = buildSearchSql(params, "Director of IT");
  assert.match(sql, /title ~\* \$1 AND \(querytree[\s\S]*search_tsv @@/);
  assert.equal(params[1], "Director of"); // "IT" pulled out; "of" left for FTS to drop as a stopword
});

test("buildSearchSql: quoted websearch syntax is left untouched", () => {
  const params: (string | number | boolean | string[])[] = [];
  const sql = buildSearchSql(params, '"machine learning"');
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
  assert.match(buildSearchSql([], "-senior"), /^\(querytree\(.+?\) NOT IN \('', 'T'\) AND search_tsv/);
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
  assert.match(sql, / OR places && \$2::text\[\] AND querytree\(/);

  assert.match(buildSearchSql([], "remote"), / OR remote = TRUE\)\)$/);
  // Search syntax goes to Postgres as typed.
  for (const s of ['"new york" nurse', "engineer -india", "india OR nepal"]) {
    assert.doesNotMatch(buildSearchSql([], s, ["India", "New York (United States)"]), /places &&/, s);
  }
});

test("searchOrderSql: a typed place orders by where the job is, not by the title", () => {
  const params: (string | number | boolean | string[])[] = [];
  const sql = searchOrderSql(params, "ai engineer india", ["India"]).join(", ");
  // Whole words: "ai" is also in "maintenance".
  assert.deepEqual(params, ["ai engineer", ["India"], "(^|[^a-zA-Z0-9+#])ai engineer($|[^a-zA-Z0-9+#])"]);
  assert.match(sql, /^ts_rank\(.+ DESC, COALESCE\(places && \$2::text\[\], FALSE\) DESC, \(title_tsv @@ .+ AND title ~\* \$3\) DESC/);

  // The visitor's own country has no say once they name a place.
  assert.equal(searchOrderSql([], "ai engineer india", ["India"], "Germany").join(", "), sql);

  // Nothing but a place: no words to rank on.
  assert.doesNotMatch(searchOrderSql([], "jobs in india", ["India"]).join(), /ts_rank|title/);
  // A phrase is compared without its quotes.
  const quoted: (string | number | boolean | string[])[] = [];
  searchOrderSql(quoted, '"data scientist" -senior', []);
  assert.match(String(quoted[1]), /\)data scientist\(/);
});

test("searchOrderSql: the visitor's country comes after the title match, before the exact words", () => {
  const near = /^ts_rank\(.+ DESC, \(CASE WHEN places && \$2::text\[\] THEN 0 WHEN remote AND .+ THEN 1 ELSE 2 END\), \(title_tsv @@/;
  assert.match(searchOrderSql([], "designer", ["India"], "India").join(", "), near);
  assert.match(searchOrderSql([], '"product designer"', ["India"], "India").join(", "), near);
  assert.match(searchOrderSql([], "remote designer", ["India"], "India").join(", "), / remote DESC, \(CASE WHEN places/);
  assert.doesNotMatch(searchOrderSql([], "designer", ["India"]).join(), /places/);
});

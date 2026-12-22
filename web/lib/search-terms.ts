// Pure SQL-fragment builders for job search — split out of query.ts (which
// pulls in next/cache) so this logic is importable from a plain node:test
// file without a Next.js runtime.

import { splitPlaces } from "./location-filter.ts";

export type SqlParam = string | number | boolean | string[];

export function pushParam(params: SqlParam[], value: SqlParam): string {
  params.push(value);
  return `$${params.length}`;
}

// The search box text as typed, made safe to search with. Postgres rejects a NUL byte. A
// dash on its own is punctuation ("Engineer - Backend"), but websearch_to_tsquery reads it
// as "not": a pasted title excluded its own words.
export function cleanSearch(raw: string, maxLength: number): string {
  return raw.replaceAll("\0", "").slice(0, maxLength).replace(/(^|\s)[-–—]+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
}

// Postgres's two-letter english stopwords (share/tsearch_data/english.stop).
const SHORT_STOPWORDS = new Set([
  "me", "my", "we", "he", "it", "am", "is", "be", "do", "an", "if",
  "or", "as", "of", "at", "by", "to", "up", "in", "on", "no", "so",
]);

// Only the terms FTS actually loses: `+`/`#` are dropped during tokenization
// (so "C++", "C#", and "C" all collapse to the same "c" lexeme — tokenizer
// behavior, not fixed by switching dictionaries), and an all-caps acronym
// spelled like a stopword ("IT") is dropped outright. "it" counts in any case:
// in a job search it's the field, not the pronoun. Everything else —
// "AI", "UK", "front-end", "Engineer," — stays on FTS, which also searches
// description/location and ignores punctuation.
export function isSpecialTerm(raw: string): boolean {
  if (/[+#]/.test(raw)) return true;
  return /^[A-Z]$/.test(raw) || /^it$/i.test(raw) || (/^[A-Z]{2}$/.test(raw) && SHORT_STOPWORDS.has(raw.toLowerCase()));
}

// Documents are indexed with dotted compound words split ("Node.js" ->
// "node" "js", split_compound_words in src/store/db.js); queries must be
// split the same way or "Node.js" would look for a lexeme no row has.
export function tsquerySql(params: SqlParam[], text: string): string {
  return `websearch_to_tsquery('english', split_compound_words(${pushParam(params, text)}))`;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// `~*` word-boundary match, not ILIKE '%term%': ILIKE would let bare "C"
// match "Customer", "IT" match "Editor", etc. Boundary excludes only `+`/`#`
// (the characters that make "C++"/"C#" distinct terms in the first place) —
// a plain period still counts as a boundary, so this doesn't need to know
// about the title/search_tsv "Node.js" -> "node"+"js" split (src/store/db.js).
function titleWordBoundarySql(params: SqlParam[], term: string): string {
  const boundary = "[^a-zA-Z0-9+#]";
  const pattern = `(^|${boundary})${escapeRegex(term)}($|${boundary})`;
  return `title ~* ${pushParam(params, pattern)}`;
}

// Splits the search box text into FTS-friendly terms and fallback terms,
// combining "title must literally contain X" (fallback) with "full-text
// match on the rest" (AND) rather than replacing one with the other, so
// e.g. "Director of IT" still requires both "director" and literal "IT".
// Left alone (still goes straight through websearch_to_tsquery) when the
// query uses websearch syntax ("phrase", -exclude, OR) — splitting on
// whitespace would mangle that.
export function buildSearchSql(params: SqlParam[], search: string, places: string[] = []): string {
  if (search.includes('"') || /(^|\s)(-|OR\b)/.test(search)) {
    return `id = ANY(ARRAY(${matchingIdsSql(params, search)}))`;
  }

  const terms = search.split(/\s+/).filter(Boolean);
  const clauses = terms
    .filter((t) => isSpecialTerm(t))
    .map((t) => titleWordBoundarySql(params, t));

  const ftsText = terms.filter((t) => !isSpecialTerm(t)).join(" ");
  if (ftsText) {
    // = ANY(ARRAY(...)), not IN (SELECT ...): the array becomes one bitmap scan that reads
    // the matching rows in table order; IN probed the primary key once per match, at random
    // (12.7 s vs 4.6 s for "product manager" at 518K active jobs, 2026-11).
    clauses.push(`id = ANY(ARRAY(${matchingIdsSql(params, ftsText)}${typedPlaceIdsSql(params, ftsText, places)}))`);
  }

  return `(${clauses.join(" AND ")})`;
}

// querytree() is '' or 'T' for a query the index can't narrow down: "-senior" alone read
// the whole search index for over 20 s. It finds nothing instead.
function matchingIdsSql(params: SqlParam[], text: string): string {
  return `SELECT job_search_ids(q) FROM (SELECT ${tsquerySql(params, text)} AS q) s WHERE querytree(q) NOT IN ('', 'T')`;
}

// With a place in the text, also the jobs there that match the other words. Added to the
// one list of ids: as a second condition OR-ed to it, Postgres scanned the table (> 15 s).
function typedPlaceIdsSql(params: SqlParam[], text: string, places: string[]): string {
  const typed = splitPlaces(text, places);
  if (!typed) return "";
  const wheres = ["is_active = TRUE"];
  if (typed.places.length > 0) wheres.push(`places && ${pushParam(params, typed.places)}::text[]`);
  if (typed.remote) wheres.push("remote = TRUE");
  if (typed.rest) wheres.push(`id IN (${matchingIdsSql(params, typed.rest)})`);
  return ` UNION ALL SELECT id FROM jobs WHERE ${wheres.join(" AND ")}`;
}

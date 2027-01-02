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

// The index normalizes C++, C# and F# even in descriptions. Other symbols
// and acronyms that English search drops still need a literal title match.
export function isSpecialTerm(raw: string): boolean {
  if (/[+#]/.test(raw)) return !/\b(c\+\+|[cf]#)/i.test(raw);
  return /^[A-Z]$/.test(raw) || /^it$/i.test(raw) || (/^[A-Z]{2}$/.test(raw) && SHORT_STOPWORDS.has(raw.toLowerCase()));
}

// Documents are indexed with dotted compound words split ("Node.js" ->
// "node" "js", split_compound_words in src/store/db.js); queries must be
// split the same way or "Node.js" would look for a lexeme no row has.
export function tsquerySql(params: SqlParam[], text: string): string {
  // Keep -fullstack as -"full stack" after splitting. Skip already quoted text.
  const query = text.replace(/"[^"]*"|(^|\s)-([^"\s]+)/g, (match, space, word) =>
    word ? `${space}-"${word}"` : match
  );
  return `websearch_to_tsquery('english', split_compound_words(${pushParam(params, query)}))`;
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

// "phrase", -exclude or OR.
function hasSearchSyntax(search: string): boolean {
  return /"|(^|\s)(-|OR\b)/.test(search);
}

// Splits the search box text into FTS-friendly terms and fallback terms,
// combining "title must literally contain X" (fallback) with "full-text
// match on the rest" (AND) rather than replacing one with the other, so
// e.g. "Director of IT" still requires both "director" and literal "IT".
// Left alone (still goes straight through websearch_to_tsquery) when the
// query uses websearch syntax ("phrase", -exclude, OR) — splitting on
// whitespace would mangle that.
export function buildSearchSql(params: SqlParam[], search: string, places: string[] = []): string {
  if (hasSearchSyntax(search)) {
    return `(${matchesSql(params, search)})`;
  }

  const terms = search.split(/\s+/).filter(Boolean);
  const clauses = terms
    .filter((t) => isSpecialTerm(t))
    .map((t) => titleWordBoundarySql(params, t));

  const ftsText = terms.filter((t) => !isSpecialTerm(t)).join(" ");
  if (ftsText) {
    clauses.push(`(${matchesSql(params, ftsText)}${typedPlaceSql(params, ftsText, places)})`);
  }

  return `(${clauses.join(" AND ")})`;
}

// The connection settings every search runs with (searchQuery in db.ts). A job's search_tsv
// is stored outside its row, and the planner doesn't count what reading it costs: left
// alone it read the whole table. Compiling the query took longer than it saved.
export const SEARCH_SETTINGS = "-c enable_seqscan=off -c cpu_tuple_cost=0.5 -c jit=off";

// The jobs that match the text, found in idx_jobs_active_search_places (src/store/db.js).
// The index doesn't know where words stand, so for a phrase it gives every job with all the
// words; the title (stored in the row) settles many of them, and search_tsv is read only
// for the rest, after the other filters. querytree() is '' or 'T' for text the index can't
// narrow down: "-senior" alone read all of it for over 20 s. It finds nothing instead.
function matchesSql(params: SqlParam[], text: string): string {
  const q = tsquerySql(params, text);
  // Not with an exclusion: -"data science" would then exclude every job with both words.
  const words = `(CASE WHEN ${q}::text LIKE '%!%' THEN ${q} ELSE regexp_replace(${q}::text, '<[-0-9]+>', '&', 'g')::tsquery END)`;
  return `querytree(${q}) NOT IN ('', 'T') AND search_tsv @@ ${words} AND (${words} = ${q} OR title_tsv @@ ${q} OR search_tsv @@ ${q})`;
}

// With a place in the text, also the jobs there that match the other words.
function typedPlaceSql(params: SqlParam[], text: string, places: string[]): string {
  const typed = splitPlaces(text, places);
  if (!typed) return "";
  const wheres: string[] = [];
  if (typed.places.length > 0) wheres.push(`places && ${pushParam(params, typed.places)}::text[]`);
  if (typed.remote) wheres.push("remote = TRUE");
  if (typed.rest) wheres.push(matchesSql(params, typed.rest));
  return ` OR ${wheres.join(" AND ")}`;
}

// The ORDER BY keys of a search, best jobs first; the feed's usual order settles what is left.
// `near`: the visitor's country, for a search that doesn't name a place itself.
export function searchOrderSql(params: SqlParam[], search: string, places: string[], near?: string): string[] {
  const typed = hasSearchSyntax(search) ? null : splitPlaces(search, places);
  const words = typed ? typed.rest : search;
  const q = words && tsquerySql(params, words);
  const keys: string[] = [];
  if (words) {
    // How much of the text the title and company name hold. On title_tsv, not search_tsv,
    // which took 7 s to read for "AI". The words are OR'd: AND'd, a title with some of them
    // ranks the same 1e-20 as one with none. strip(): a title that says a word twice
    // ("Engineer II or Engineer III") is no better a match.
    keys.push(`ts_rank(strip(title_tsv), regexp_replace(${q}::text, ' (&|<[-0-9]+>) ', ' | ', 'g')::tsquery) DESC`);
  }
  // The place is not a title word: "India" in a title beat better jobs that are in India.
  if (typed?.places.length) keys.push(`COALESCE(places && ${pushParam(params, typed.places)}::text[], FALSE) DESC`);
  if (typed?.remote) keys.push("remote DESC");
  // Then remote jobs that name no place, which may be open to the visitor too. Not level with
  // the country's own: the score favours remote and would put them all above those.
  if (near && !typed?.places.length) {
    keys.push(`(CASE WHEN places && ${pushParam(params, [near])}::text[] THEN 0 WHEN remote AND COALESCE(cardinality(places), 0) = 0 THEN 1 ELSE 2 END)`);
  }
  if (words) {
    // Then titles that say it as typed: to the rank, "designer" is any "design" and the "AI"
    // of a company name counts. Only titles with the words at all are worth the slower look.
    keys.push(`(title_tsv @@ ${q} AND ${titleWordBoundarySql(params, words.match(/"([^"]+)"/)?.[1] ?? words)}) DESC`);
  }
  keys.push("(published_at < date_trunc('day', NOW()) - INTERVAL '1 year')");
  return keys;
}

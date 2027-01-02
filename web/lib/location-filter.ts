import { CITY_ALTERNATE_NAMES } from "../../src/normalize/city-alternate-names.js";

// What scripts and old links send as a location when they mean remote jobs.
const REMOTE_WORDS = new Set(["remote", "anywhere", "worldwide", "global"]);

// ?location= to place labels. `places` is busiest first, and old links name a bare
// city: "Bengaluru" (or "Bangalore") means that city's busiest label, "Bengaluru
// (India)". Unknown names are dropped while another one is known. When none is, the
// caller must not fall back to "no filter": that answered with every job on the site.
export function resolveLocations(raw: string, places: string[]): { locations: string[]; remote: boolean } {
  // A map, not a .find() per requested location: thousands of places x an uncapped
  // comma list was a CPU lever for any caller.
  const byLower = new Map<string, string>();
  for (const place of places) {
    const lower = place.toLowerCase();
    if (!byLower.has(lower)) byLower.set(lower, place);
    const city = lower.replace(/ \(.*\)$/, "");
    if (city !== lower && !byLower.has(city)) byLower.set(city, place);
  }
  const asked = parseLocationValues(raw).map((value) => value.toLowerCase());
  const locations = asked
    .map((value) => byLower.get(value) ?? byLower.get(CITY_ALTERNATE_NAMES.get(value)?.toLowerCase() ?? ""))
    .filter((place): place is string => Boolean(place));
  return {
    locations: [...new Set(locations)],
    remote: locations.length === 0 && asked.some((value) => REMOTE_WORDS.has(value)),
  };
}

// Only the busiest places: further down are towns named like ordinary words (Mobile, Reading).
const TYPED_PLACES = 300;
const SHORT_NAMES = [
  ["usa", "united states"], ["uk", "united kingdom"], ["uae", "united arab emirates"],
  // Old names and common misspellings: "software engineer banglore" found nothing.
  ["new delhi", "delhi"], ["banglore", "bengaluru"], ["bangalor", "bengaluru"], ["hyderbad", "hyderabad"],
  ["gurgoan", "gurugram"], ["bombay", "mumbai"], ["madras", "chennai"], ["calcutta", "kolkata"],
];
const FILLER = new Set(["job", "jobs", "in", "at", "near"]);

// A place typed in the search box: "react bangalore" is "react" in Bengaluru (India). The
// search index holds only a job's short location text, so "india" there missed over half
// of India's jobs. Null when the text names no place and isn't about remote jobs.
export function splitPlaces(search: string, places: string[]): { rest: string; places: string[]; remote: boolean } | null {
  const byName = new Map<string, string>();
  for (const place of places.slice(0, TYPED_PLACES)) {
    const name = place.toLowerCase().replace(/ \(.*\)$/, "").replace(/^the /, "");
    if (!byName.has(name)) byName.set(name, place);
  }
  for (const [alt, name] of [...CITY_ALTERNATE_NAMES, ...SHORT_NAMES]) {
    const place = byName.get(name.toLowerCase());
    if (place) byName.set(alt, place);
  }

  const words = search.split(/[\s,]+/).filter(Boolean);
  const rest: string[] = [];
  const found = new Set<string>();
  let remote = false;
  for (let i = 0; i < words.length; ) {
    // The longest name first: "New York City" before "New York".
    const length = [3, 2, 1].find((n) => i + n <= words.length && byName.has(words.slice(i, i + n).join(" ").toLowerCase()));
    if (length) found.add(byName.get(words.slice(i, i + length).join(" ").toLowerCase())!);
    else if (words[i].toLowerCase() === "remote") remote = true;
    else rest.push(words[i]);
    i += length ?? 1;
  }
  if (found.size === 0 && !remote) return null;
  return {
    rest: rest.filter((word) => !FILLER.has(word.toLowerCase())).join(" "),
    // "bangalore india" means the city, not all of India.
    places: [...found].filter((place) => ![...found].some((other) => other.endsWith(` (${place})`))),
    remote,
  };
}

// Places people type that are no place label. "US" isn't read as the United States: "US IT
// recruiter" and "US healthcare" are jobs in India.
const REGIONS = /\b(us|u\.s|america|americas|europe|eu|emea|apac|asia|africa|latam|mena)\b/i;

// Whether the text says where, so the visitor's own country shouldn't decide. Unlike
// splitPlaces' callers, also for "phrase", -word and OR; an excluded place doesn't count.
export function namesPlace(search: string, places: string[]): boolean {
  const text = search.replace(/(^|\s)-("[^"]*"|\S+)/g, " ").replace(/["()]/g, " ");
  return REGIONS.test(text) || Boolean(splitPlaces(text, places)?.places.length);
}

export function parseLocationValues(value: string | null | undefined): string[] {
  if (!value) return [];

  return [...new Set(value.split(",").map((location) => location.trim()).filter(Boolean))];
}

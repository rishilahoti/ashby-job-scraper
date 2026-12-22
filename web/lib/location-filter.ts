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

export function parseLocationValues(value: string | null | undefined): string[] {
  if (!value) return [];

  return [...new Set(value.split(",").map((location) => location.trim()).filter(Boolean))];
}

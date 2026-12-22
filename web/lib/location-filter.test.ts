import test from "node:test";
import assert from "node:assert/strict";
import { resolveLocations } from "./location-filter.ts";

const PLACES = ["India", "Bengaluru (India)", "London (United Kingdom)", "London (Canada)"];
const resolve = (raw: string) => resolveLocations(raw, PLACES);

test("resolveLocations: labels, bare cities and old names, busiest first", () => {
  assert.deepEqual(resolve("india,Bengaluru (India)").locations, ["India", "Bengaluru (India)"]);
  assert.deepEqual(resolve("London").locations, ["London (United Kingdom)"]);
  assert.deepEqual(resolve("Bangalore,bengaluru").locations, ["Bengaluru (India)"]);
});

test("resolveLocations: a place we don't have is never the same as no filter", () => {
  assert.deepEqual(resolve("zzznotaplace"), { locations: [], remote: false });
  assert.deepEqual(resolve("zzznotaplace,India"), { locations: ["India"], remote: false });
});

test("resolveLocations: 'remote' alone means remote jobs, but never widens a real place", () => {
  assert.deepEqual(resolve("Remote"), { locations: [], remote: true });
  assert.deepEqual(resolve("remote,India"), { locations: ["India"], remote: false });
});

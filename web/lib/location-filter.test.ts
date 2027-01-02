import test from "node:test";
import assert from "node:assert/strict";
import { resolveLocations, namesPlace, splitPlaces } from "./location-filter.ts";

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

const BUSY = ["United States", "New York (United States)", "India", "Karnataka (India)", "Bengaluru (India)", "The Netherlands"];
const split = (search: string) => splitPlaces(search, BUSY);

test("splitPlaces: takes a typed place out of the search text", () => {
  assert.deepEqual(split("software engineer india"), { rest: "software engineer", places: ["India"], remote: false });
  assert.deepEqual(split("Bangalore, react"), { rest: "react", places: ["Bengaluru (India)"], remote: false });
  assert.deepEqual(split("nurse New York"), { rest: "nurse", places: ["New York (United States)"], remote: false });
  assert.deepEqual(split("netherlands"), { rest: "", places: ["The Netherlands"], remote: false });
  assert.deepEqual(split("sales USA"), { rest: "sales", places: ["United States"], remote: false });
  assert.deepEqual(split("engineer banglore"), { rest: "engineer", places: ["Bengaluru (India)"], remote: false });
  assert.deepEqual(split("remote react"), { rest: "react", places: [], remote: true });
  assert.deepEqual(split("jobs in india"), { rest: "", places: ["India"], remote: false });
  // A city with its country means the city.
  assert.deepEqual(split("react bangalore india")?.places, ["Bengaluru (India)"]);
});

test("splitPlaces: nothing to take out", () => {
  assert.equal(split("software engineer"), null);
  assert.equal(split("indiana jones"), null); // part of a word
  // Only busy places: small towns are often ordinary words (Mobile, Reading).
  const many = [...Array.from({ length: 300 }, (_, i) => `Town ${i}`), "Mobile (United States)"];
  assert.equal(splitPlaces("mobile developer", many), null);
});

test("namesPlace: the visitor's country has no say once they say where", () => {
  for (const s of ["software engineer india", "software engineer US", "designer europe", '"data scientist" india',
    "react india -senior", "designer OR writer bangalore", "sales u.s."]) assert.equal(namesPlace(s, BUSY), true, s);
  for (const s of ["software engineer", "remote react", "designer -india", 'designer -"new york"', "customer success", "campus recruiter"]) {
    assert.equal(namesPlace(s, BUSY), false, s);
  }
});

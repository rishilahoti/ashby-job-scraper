import test from "node:test";
import assert from "node:assert/strict";
import { FEED_SPONSORS, sponsorFor, type FeedSponsor } from "./feed-sponsors.ts";

const campaign: FeedSponsor = {
  side: "left", start: "2027-01-01", end: "2027-01-07", name: "Example",
  logo: "/partners/example.png", message: "A short pitch", cta: "Learn more", href: "https://example.com",
};

test("sidebar bookings run independently through the last UTC day", () => {
  const right: FeedSponsor = { ...campaign, side: "right", start: "2027-01-07" };
  const bookings = [campaign, right];
  assert.equal(sponsorFor("left", "2026-12-31", bookings), undefined);
  assert.equal(sponsorFor("left", campaign.start, bookings), campaign);
  assert.equal(sponsorFor("right", campaign.start, bookings), undefined);
  assert.equal(sponsorFor("left", campaign.end, bookings), campaign);
  assert.equal(sponsorFor("right", campaign.end, bookings), right);
  assert.equal(sponsorFor("right", "2027-01-08", bookings), undefined);
});

test("configured campaigns have valid dates and never double book a side", () => {
  for (const c of FEED_SPONSORS) {
    for (const date of [c.start, c.end]) assert.equal(new Date(date).toISOString().slice(0, 10), date);
    assert.ok(c.start <= c.end);
    assert.equal(FEED_SPONSORS.filter(other =>
      c.side === other.side && c.start <= other.end && other.start <= c.end
    ).length, 1, c.name);
  }
});

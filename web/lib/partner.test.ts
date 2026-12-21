import test from "node:test";
import assert from "node:assert/strict";
import { PARTNER, partnerDismissId, partnerLive } from "./partner.ts";

const at = (day: string, time = "12:00:00") => new Date(`${day}T${time}Z`);

test("partnerLive: on from the first through the last UTC day, off either side", () => {
  assert.equal(partnerLive(at(PARTNER.start, "00:00:00")), true);
  assert.equal(partnerLive(at(PARTNER.end, "23:59:59")), true);
  const before = new Date(at(PARTNER.start, "00:00:00").getTime() - 1);
  const after = new Date(at(PARTNER.end, "23:59:59").getTime() + 1000);
  assert.equal(partnerLive(before), false);
  assert.equal(partnerLive(after), false);
});

test("partnerDismissId: same id all day, a new one after midnight UTC", () => {
  assert.equal(partnerDismissId(at("2026-12-22", "00:00:01")), partnerDismissId(at("2026-12-22", "23:59:59")));
  assert.notEqual(partnerDismissId(at("2026-12-22", "23:59:59")), partnerDismissId(at("2026-12-23", "00:00:00")));
});

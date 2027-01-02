import test from "node:test";
import assert from "node:assert/strict";
import { parseCountry, visitorCountry } from "./visitor-country.ts";

test("parseCountry: reads Cloudflare's answer, and nothing from any other page", () => {
  assert.equal(parseCountry("fl=1\nip=203.0.113.9\ncolo=SIN\nloc=IN\ntls=TLSv1.3\n"), "IN");
  assert.equal(parseCountry("colo=SIN\nloc=T1\n"), ""); // Tor
  assert.equal(parseCountry("<!DOCTYPE html><title>404</title>"), ""); // local development
});

test("visitorCountry: a browser without AbortSignal.timeout still searches", async (t) => {
  t.mock.method(AbortSignal, "timeout", () => { throw new TypeError("not a function"); });
  assert.equal(await visitorCountry(), "");
});

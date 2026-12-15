import test from "node:test";
import assert from "node:assert/strict";
import { MAX_FEEDBACK_CHARS, parseFeedback } from "./feedback.ts";

test("parseFeedback: trims, and the email is optional", () => {
  assert.deepEqual(parseFeedback({ message: "  more filters\n" }), { message: "more filters", email: null });
  assert.deepEqual(parseFeedback({ message: "a", email: "  " }), { message: "a", email: null });
  assert.deepEqual(parseFeedback({ message: "a\0b", email: " me@x.com " }), { message: "ab", email: "me@x.com" });
});

test("parseFeedback: refuses empty, oversized and malformed input", () => {
  for (const body of [null, [], "hi", 1, {}, { message: 5 }, { message: {} }, { message: " \n\t" }, { message: "\0" }]) {
    assert.ok("error" in parseFeedback(body), JSON.stringify(body));
  }
  assert.ok("message" in parseFeedback({ message: "x".repeat(MAX_FEEDBACK_CHARS) }));
  assert.ok("error" in parseFeedback({ message: "x".repeat(MAX_FEEDBACK_CHARS + 1) }));
  for (const email of ["nope", "a@b", "a b@x.com", `${"a".repeat(250)}@x.com`]) {
    assert.ok("error" in parseFeedback({ message: "a", email }), email);
  }
});

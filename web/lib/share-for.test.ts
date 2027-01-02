import test from "node:test";
import assert from "node:assert/strict";
import { shareByKey, shareFor } from "./share-for.ts";

test("callers share one load while it runs and until it expires", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  let loads = 0;
  const get = shareFor(1000, async () => ++loads);

  assert.deepEqual(await Promise.all([get(), get()]), [1, 1]);
  t.mock.timers.tick(999);
  assert.equal(await get(), 1);
  t.mock.timers.tick(1);
  assert.equal(await get(), 2);
});

test("a failed load is not kept", async () => {
  let loads = 0;
  const get = shareFor(1000, async () => {
    if (++loads === 1) throw new Error("database down");
    return loads;
  });

  await assert.rejects(get(), /database down/);
  assert.equal(await get(), 2);
});

test("each key has its own load, and only the newest keys are kept", async () => {
  let loads = 0;
  const share = shareByKey<number>(1000, 2);
  const get = (key: string) => share(key, async () => ++loads);

  assert.deepEqual(await Promise.all([get("a"), get("b"), get("a")]), [1, 2, 1]);
  assert.equal(await get("c"), 3); // drops "a"
  assert.equal(await get("b"), 2);
  assert.equal(await get("a"), 4);
});

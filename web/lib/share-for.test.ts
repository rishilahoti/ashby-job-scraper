import test from "node:test";
import assert from "node:assert/strict";
import { shareFor } from "./share-for.ts";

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

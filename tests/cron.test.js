import test from "node:test";
import assert from "node:assert/strict";
import { parseCron } from "../src/cron/parser.js";


test("parseCron handles wildcards, ranges, and lists", () => {
  const c = parseCron("0,30 9-17 * * 1-5");
  assert.deepEqual(c.minute, [0, 30]);
  assert.equal(c.hour[0], 9);
  assert.equal(c.hour[c.hour.length - 1], 17);
  assert.equal(c.month.length, 12);
  assert.deepEqual(c.dayOfWeek, [1, 2, 3, 4, 5]);
});


test("parseCron rejects malformed expressions and out-of-range fields", () => {
  assert.throws(() => parseCron("* * *"), /Expected 5 cron fields/);
  assert.throws(() => parseCron("61 * * * *"), /out of bounds/);
  assert.throws(() => parseCron("0 17-9 * * *"), /Invalid range/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { parseCliArgs } from "../src/cli/args.js";
import { formatTable } from "../src/cli/format.js";


test("parseCliArgs parses commands, key=value flags, and boolean switches", () => {
  const p = parseCliArgs(["next", "0 */6 * * *", "--count", "3", "--json"]);
  assert.equal(p.command, "next");
  assert.deepEqual(p.args, ["0 */6 * * *"]);
  assert.equal(p.flags.count, "3");
  assert.equal(p.flags.json, true);

  const p2 = parseCliArgs(["status", "--dir=./data", "-q"]);
  assert.equal(p2.flags.dir, "./data");
  assert.equal(p2.flags.q, true);
});


test("formatTable aligns variable-width columns cleanly", () => {
  const tbl = formatTable(["ID", "STATUS"], [["job_1", "queued"], ["job_100", "dead"]]);
  const lines = tbl.split("\n");
  assert.equal(lines.length, 4);
  assert.match(lines[1], /^--+  ------+$/);
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WalJournal } from "../src/storage/wal.js";


test("WalJournal encodes CRC frames and reads ordered entries", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-wal-"));
  const wal = new WalJournal(path.join(dir, "queue.wal"));
  wal.append("ENQUEUE", { id: "job_1", name: "mail" });
  wal.append("COMPLETE", { id: "job_1", result: 42 });

  const entries = wal.readAll();
  assert.equal(entries.length, 2);
  assert.equal(entries[0].seq, 1);
  assert.equal(entries[1].op, "COMPLETE");
  fs.rmSync(dir, { recursive: true, force: true });
});

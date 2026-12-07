import fs from "node:fs";
import path from "node:path";
import { encodeFrame, decodeFrame } from "./crc.js";


// todo batch fsync flush window option for high-throughput queues
export class WalJournal {
  constructor(filePath) {
    if (!filePath || typeof filePath !== "string") {
      throw new Error("[CronQueue] WalJournal requires a file path");
    }
    this.filePath = path.resolve(filePath);
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    this._seq = 0;
  }

  append(op, data = {}) {
    const entry = {
      seq: ++this._seq,
      op,
      ts: Date.now(),
      data
    };
    fs.appendFileSync(this.filePath, encodeFrame(entry), "utf8");
    return entry;
  }

  readAll() {
    if (!fs.existsSync(this.filePath)) return [];
    const raw = fs.readFileSync(this.filePath, "utf8");
    const records = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      records.push(decodeFrame(line));
    }
    if (records.length > 0) {
      this._seq = Math.max(this._seq, records[records.length - 1].seq || 0);
    }
    return records;
  }
}

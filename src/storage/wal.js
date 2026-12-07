import fs from "node:fs";
import path from "node:path";
import { encodeFrame, decodeFrame } from "./crc.js";


// todo batch fsync flush window option for high-throughput queues
export class WalJournal {
  constructor(filePath, opts = {}) {
    if (!filePath || typeof filePath !== "string") {
      throw new Error("[CronQueue] WalJournal requires a file path");
    }
    this.filePath = path.resolve(filePath);
    this.truncateTornTail = opts.truncateTornTail !== false;
    this.skipCorruptedFrames = Boolean(opts.skipCorruptedFrames);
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

  recover() {
    if (!fs.existsSync(this.filePath)) {
      return { entries: [], truncatedBytes: 0 };
    }
    const buf = fs.readFileSync(this.filePath, "utf8");
    const lines = buf.split(/\r?\n/);
    const validLines = [];
    const entries = [];
    let droppedTail = false;

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line) continue;
      const isLast = i === lines.length - 1 || (i === lines.length - 2 && lines[lines.length - 1] === "");
      try {
        const rec = decodeFrame(line);
        entries.push(rec);
        validLines.push(line);
      } catch (err) {
        if (isLast && this.truncateTornTail) {
          droppedTail = true;
          break;
        }
        if (this.skipCorruptedFrames) {
          continue;
        }
        throw err;
      }
    }

    let truncatedBytes = 0;
    if (droppedTail) {
      const rebuilt = validLines.length > 0 ? `${validLines.join("\n")}\n` : "";
      truncatedBytes = Buffer.byteLength(buf, "utf8") - Buffer.byteLength(rebuilt, "utf8");
      fs.writeFileSync(this.filePath, rebuilt, "utf8");
    }
    if (entries.length > 0) {
      this._seq = Math.max(this._seq, entries[entries.length - 1].seq || 0);
    }
    return { entries, truncatedBytes };
  }

  readAfter(minSeq = 0) {
    return this.recover().entries.filter((e) => (e.seq || 0) > minSeq);
  }

  compact(retainedEntries = [], baseSeq = this._seq) {
    const tmpPath = `${this.filePath}.compact.${process.pid}`;
    let out = "";
    for (const rec of retainedEntries) {
      out += encodeFrame(rec);
    }
    fs.writeFileSync(tmpPath, out, "utf8");
    fs.renameSync(tmpPath, this.filePath);
    this._seq = Math.max(Number(baseSeq || 0), retainedEntries.reduce((m, r) => Math.max(m, r.seq || 0), 0));
    return retainedEntries.length;
  }

  readAll() {
    return this.recover().entries;
  }
}

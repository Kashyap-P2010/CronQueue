import fs from "node:fs";
import path from "node:path";
import { crc32Hex } from "./crc.js";


export class SnapshotStore {
  constructor(filePath) {
    if (!filePath || typeof filePath !== "string") {
      throw new Error("[CronQueue] SnapshotStore requires a file path");
    }
    this.filePath = path.resolve(filePath);
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
  }

  save(snapshotObj) {
    const payload = JSON.stringify({ version: 1, savedAt: Date.now(), walSeq: Number(snapshotObj.walSeq || 0), jobs: snapshotObj.jobs || [], dead: snapshotObj.dead || [] });
    const framed = JSON.stringify({ crc: crc32Hex(payload), payload });
    const tmpPath = `${this.filePath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, framed, "utf8");
    fs.renameSync(tmpPath, this.filePath);
    return this.filePath;
  }

  load() {
    if (!fs.existsSync(this.filePath)) return null;
    const raw = fs.readFileSync(this.filePath, "utf8");
    const wrapper = JSON.parse(raw);
    if (!wrapper || typeof wrapper.payload !== "string" || crc32Hex(wrapper.payload) !== wrapper.crc) {
      throw new Error("[CronQueue] Snapshot CRC verification failed");
    }
    return JSON.parse(wrapper.payload);
  }
}


export function readSnapshotSummary(filePath) {
  const store = new SnapshotStore(filePath);
  const data = store.load();
  if (!data) return null;
  return { walSeq: data.walSeq, jobCount: data.jobs.length, deadCount: data.dead.length, savedAt: data.savedAt };
}


export function pruneTempSnapshots(dirPath) {
  const target = path.resolve(dirPath);
  if (!fs.existsSync(target)) return 0;
  let removed = 0;
  for (const name of fs.readdirSync(target)) {
    if (name.includes(".snap.json.tmp.")) {
      fs.unlinkSync(path.join(target, name));
      removed += 1;
    }
  }
  return removed;
}

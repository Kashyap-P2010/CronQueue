import fs from "node:fs";
import path from "node:path";


export class LockFile {
  constructor(lockPath, opts = {}) {
    if (!lockPath || typeof lockPath !== "string") {
      throw new Error("[CronQueue] LockFile requires a lock path");
    }
    this.lockPath = path.resolve(lockPath);
    this.staleMs = Math.max(100, Number(opts.staleMs || 30000));
    this._held = false;
  }

  acquire(now = Date.now()) {
    fs.mkdirSync(path.dirname(this.lockPath), { recursive: true });
    if (fs.existsSync(this.lockPath)) {
      try {
        const info = JSON.parse(fs.readFileSync(this.lockPath, "utf8"));
        if (now - Number(info.acquiredAt || 0) < this.staleMs) {
          throw new Error(`[CronQueue] Queue directory is locked by pid ${info.pid}`);
        }
        fs.unlinkSync(this.lockPath);
      } catch (err) {
        if (String(err.message).includes("Queue directory is locked")) throw err;
        fs.unlinkSync(this.lockPath);
      }
    }
    const payload = JSON.stringify({ pid: process.pid, acquiredAt: now });
    fs.writeFileSync(this.lockPath, payload, { encoding: "utf8", flag: "wx" });
    this._held = true;
    return true;
  }

  refresh(now = Date.now()) {
    if (!this._held || !fs.existsSync(this.lockPath)) return false;
    fs.writeFileSync(this.lockPath, JSON.stringify({ pid: process.pid, acquiredAt: now }), "utf8");
    return true;
  }

  release() {
    if (!this._held) return false;
    if (fs.existsSync(this.lockPath)) {
      fs.unlinkSync(this.lockPath);
    }
    this._held = false;
    return true;
  }
}


export function isDirectoryLocked(lockPath) {
  return fs.existsSync(path.resolve(lockPath));
}

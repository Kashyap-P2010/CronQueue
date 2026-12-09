import crypto from "node:crypto";


export class ShardCoordinator {
  constructor(opts = {}) {
    const partitions = Number(opts.partitionCount === undefined ? 8 : opts.partitionCount);
    if (!Number.isInteger(partitions) || partitions < 1) {
      throw new Error("[CronQueue] partitionCount must be an integer >= 1");
    }
    this.partitionCount = partitions;
    this.heartbeatTtlMs = Math.max(50, Number(opts.heartbeatTtlMs || 5000));
    this._workers = new Map();
    this._assignments = new Map();
  }

  partitionForKey(key) {
    const digest = crypto.createHash("sha256").update(String(key || "")).digest();
    return digest.readUInt32BE(0) % this.partitionCount;
  }

  registerWorker(workerId, now = Date.now()) {
    if (!workerId || typeof workerId !== "string") {
      throw new Error("[CronQueue] workerId must be a non-empty string");
    }
    const existing = this._workers.get(workerId);
    if (existing) {
      existing.lastSeenAt = now;
      return this.partitionsFor(workerId);
    }
    this._workers.set(workerId, { workerId, joinedAt: now, lastSeenAt: now });
    this._rebalance();
    return this.partitionsFor(workerId);
  }

  heartbeat(workerId, now = Date.now()) {
    const rec = this._workers.get(workerId);
    if (!rec) return false;
    rec.lastSeenAt = now;
    return true;
  }

  evictStale(now = Date.now()) {
    const evicted = [];
    for (const [wid, info] of this._workers.entries()) {
      if (now - info.lastSeenAt >= this.heartbeatTtlMs) {
        this._workers.delete(wid);
        evicted.push(wid);
      }
    }
    if (evicted.length > 0) this._rebalance();
    return evicted;
  }

  _rebalance() {
    this._assignments.clear();
    const workers = Array.from(this._workers.keys()).sort();
    if (workers.length === 0) return;
    for (let p = 0; p < this.partitionCount; p += 1) {
      const owner = workers[p % workers.length];
      this._assignments.set(p, owner);
    }
  }

  partitionsFor(workerId) {
    const list = [];
    for (const [part, owner] of this._assignments.entries()) {
      if (owner === workerId) list.push(part);
    }
    return list;
  }

  ownsKey(workerId, routingKey) {
    const part = this.partitionForKey(routingKey);
    return this._assignments.get(part) === workerId;
  }

  workerCount() {
    return this._workers.size;
  }

  diagnosePartitionSkew() {
    const counts = Array.from(this._workers.keys()).map((w) => this.partitionsFor(w).length);
    const highest = counts.length ? Math.max(...counts) : 0;
    const lowest = counts.length ? Math.min(...counts) : 0;
    const skewDelta = highest - lowest;
    const healthTier = counts.length === 0 ? "unprovisionedNoWorkers"
      : skewDelta <= 1 ? "optimalEquilibrium"
      : skewDelta <= 3 ? "minorSkewAdvisory" : "rebalanceRecommended";
    return { workerTotal: counts.length, highest, lowest, skewDelta, healthTier };
  }

  clusterSummary() {
    const summary = {};
    for (const wid of this._workers.keys()) {
      summary[wid] = this.partitionsFor(wid);
    }
    return summary;
  }
}

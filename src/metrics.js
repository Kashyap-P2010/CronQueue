function percentile(sortedVals, p) {
  if (sortedVals.length === 0) return 0;
  const idx = Math.min(sortedVals.length - 1, Math.max(0, Math.ceil((p / 100) * sortedVals.length) - 1));
  return sortedVals[idx];
}


export class MetricsCollector {
  constructor(opts = {}) {
    this.maxSamples = Math.max(10, Number(opts.maxSamples || 500));
    this._latencies = [];
    this._counts = { enqueued: 0, completed: 0, failed: 0, retried: 0, dead: 0, cancelled: 0 };
    this._byJob = new Map();
  }

  recordEvent(name) {
    if (Object.hasOwn(this._counts, name)) {
      this._counts[name] += 1;
    }
  }

  recordDuration(jobName, durationMs, ok = true) {
    const val = Math.max(0, Number(durationMs || 0));
    if (this._latencies.length >= this.maxSamples) {
      this._latencies.shift();
    }
    this._latencies.push(val);

    let entry = this._byJob.get(jobName);
    if (!entry) {
      entry = { runs: 0, failures: 0, totalMs: 0, maxMs: 0 };
      this._byJob.set(jobName, entry);
    }
    entry.runs += 1;
    if (!ok) entry.failures += 1;
    entry.totalMs += val;
    if (val > entry.maxMs) entry.maxMs = val;
  }

  reset() {
    this._latencies.length = 0;
    this._byJob.clear();
    for (const k of Object.keys(this._counts)) this._counts[k] = 0;
  }

  snapshot() {
    const sorted = this._latencies.slice().sort((a, b) => a - b);
    const total = sorted.reduce((acc, v) => acc + v, 0);
    return {
      counts: { ...this._counts },
      latency: {
        samples: sorted.length,
        minMs: sorted.length ? sorted[0] : 0,
        maxMs: sorted.length ? sorted[sorted.length - 1] : 0,
        avgMs: sorted.length ? Math.round((total / sorted.length) * 100) / 100 : 0,
        p50Ms: percentile(sorted, 50),
        p95Ms: percentile(sorted, 95),
        p99Ms: percentile(sorted, 99)
      },
      jobs: Object.fromEntries(this._byJob.entries())
    };
  }
}


export function toPrometheus(snap, prefix = "cronqueue") {
  const lines = [
    `# TYPE ${prefix}_jobs_total counter`,
    `${prefix}_jobs_total{status="enqueued"} ${snap.counts.enqueued}`,
    `${prefix}_jobs_total{status="completed"} ${snap.counts.completed}`,
    `${prefix}_jobs_total{status="failed"} ${snap.counts.failed}`,
    `${prefix}_jobs_total{status="retried"} ${snap.counts.retried}`,
    `${prefix}_jobs_total{status="dead"} ${snap.counts.dead}`,
    `# TYPE ${prefix}_duration_ms summary`,
    `${prefix}_duration_ms{quantile="0.5"} ${snap.latency.p50Ms}`,
    `${prefix}_duration_ms{quantile="0.95"} ${snap.latency.p95Ms}`,
    `${prefix}_duration_ms{quantile="0.99"} ${snap.latency.p99Ms}`
  ];
  return `${lines.join("\n")}\n`;
}


export function evaluateHealth(queue, metricsSnap, thresholds = {}) {
  const maxDead = Number(thresholds.maxDead ?? 50);
  const maxQueued = Number(thresholds.maxQueued ?? 5000);
  const dlqSize = queue && queue.dlq ? queue.dlq.size() : 0;
  const queuedSize = queue ? queue.size() : 0;
  const ok = dlqSize <= maxDead && queuedSize <= maxQueued;
  return {
    status: ok ? "healthy" : "degraded",
    queued: queuedSize,
    dlq: dlqSize,
    completed: metricsSnap.counts.completed,
    dead: metricsSnap.counts.dead
  };
}

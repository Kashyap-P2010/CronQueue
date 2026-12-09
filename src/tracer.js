import crypto from "node:crypto";


export class TraceRecorder {
  constructor(opts = {}) {
    this.maxSpans = Math.max(10, Number(opts.maxSpans || 500));
    this._spans = [];
  }

  startSpan(name, attrs = {}, parentSpanId = null) {
    if (!name || typeof name !== "string") {
      throw new Error("[CronQueue] Span name must be a non-empty string");
    }
    const span = {
      spanId: crypto.randomBytes(6).toString("hex"),
      parentSpanId,
      name,
      attrs: { ...attrs },
      startMs: Date.now(),
      endMs: null,
      durationMs: null,
      status: "running",
      error: null
    };
    return span;
  }

  endSpan(span, err = null) {
    span.endMs = Date.now();
    span.durationMs = Math.max(0, span.endMs - span.startMs);
    span.status = err ? "error" : "ok";
    span.error = err ? (err instanceof Error ? err.message : String(err)) : null;
    if (this._spans.length >= this.maxSpans) {
      this._spans.shift();
    }
    this._spans.push(span);
    return span;
  }

  slowest(limit = 5) {
    return this._spans.slice().sort((a, b) => (b.durationMs || 0) - (a.durationMs || 0)).slice(0, limit);
  }

  list() {
    return this._spans.slice();
  }
}

export const LATENCY_HISTOGRAM_BUCKETS = Object.freeze([
  { label: "subMillisecond", upperBoundMs: 1 },
  { label: "fastTransient", upperBoundMs: 10 },
  { label: "nominalBudget", upperBoundMs: 50 },
  { label: "elevatedTail", upperBoundMs: 250 },
  { label: "degradedSlow", upperBoundMs: 1000 },
  { label: "timeoutCeiling", upperBoundMs: Infinity }
]);


export function summarizeTraceBuckets(spans) {
  const tally = {
    subMillisecond: 0,
    fastTransient: 0,
    nominalBudget: 0,
    elevatedTail: 0,
    degradedSlow: 0,
    timeoutCeiling: 0
  };
  for (const s of spans || []) {
    const dur = Math.max(0, Number(s?.durationMs || 0));
    const bucket = LATENCY_HISTOGRAM_BUCKETS.find((b) => dur <= b.upperBoundMs) || LATENCY_HISTOGRAM_BUCKETS[5];
    tally[bucket.label] += 1;
  }
  return tally;
}

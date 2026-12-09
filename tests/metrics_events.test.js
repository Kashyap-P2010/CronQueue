import test from "node:test";
import assert from "node:assert/strict";
import { EventBus } from "../src/events.js";


test("EventBus supports on, once, wildcard '*', and unsubscribe", () => {
  const bus = new EventBus();
  const seen = [];
  const stop = bus.on("complete", (p) => seen.push(`c:${p.id}`));
  bus.on("*", (p, ev) => seen.push(`*:${ev}:${p.id}`));
  bus.once("start", (p) => seen.push(`once:${p.id}`));

  bus.emit("start", { id: 1 });
  bus.emit("start", { id: 2 });
  bus.emit("complete", { id: 1 });
  stop();
  bus.emit("complete", { id: 2 });

  assert.deepEqual(seen, [
    "once:1", "*:start:1",
    "*:start:2",
    "c:1", "*:complete:1",
    "*:complete:2"
  ]);
});

import { MiddlewareChain } from "../src/middleware.js";


test("MiddlewareChain runs onion order and blocks duplicate next() calls", async () => {
  const chain = new MiddlewareChain();
  const trace = [];
  chain.use(async (_ctx, next) => {
    trace.push("m1:in");
    const r = await next();
    trace.push("m1:out");
    return r;
  });
  chain.use(async (ctx, next) => {
    trace.push("m2:in");
    ctx.tag = "wrapped";
    const r = await next();
    trace.push("m2:out");
    return r;
  });

  const ctx = {};
  const res = await chain.execute(ctx, () => {
    trace.push("handler");
    return 99;
  });
  assert.equal(res, 99);
  assert.equal(ctx.tag, "wrapped");
  assert.deepEqual(trace, ["m1:in", "m2:in", "handler", "m2:out", "m1:out"]);

  const bad = new MiddlewareChain().use(async (_c, next) => { await next(); await next(); });
  await assert.rejects(() => bad.execute({}, () => 1), /multiple times/);
});

import { MetricsCollector } from "../src/metrics.js";


test("MetricsCollector tracks counters and computes p50/p95/p99 latency", () => {
  const m = new MetricsCollector();
  for (let i = 1; i <= 100; i += 1) {
    m.recordEvent("completed");
    m.recordDuration("sync", i, i <= 95);
  }
  const snap = m.snapshot();
  assert.equal(snap.counts.completed, 100);
  assert.equal(snap.latency.p50Ms, 50);
  assert.equal(snap.latency.p95Ms, 95);
  assert.equal(snap.latency.p99Ms, 99);
  assert.equal(snap.jobs.sync.failures, 5);
});

import { toPrometheus, evaluateHealth } from "../src/metrics.js";
import { createQueue } from "../src/index.js";


test("toPrometheus and evaluateHealth report metrics and thresholds cleanly", () => {
  const emptySnap = new MetricsCollector().snapshot();
  assert.equal(emptySnap.latency.avgMs, 0);

  const m = new MetricsCollector();
  m.recordEvent("completed");
  m.recordDuration("mail", 12, true);
  const prom = toPrometheus(m.snapshot());
  assert.match(prom, /cronqueue_jobs_total\{status="completed"\} 1/);
  assert.match(prom, /cronqueue_duration_ms\{quantile="0\.95"\} 12/);

  const q = createQueue();
  const h = evaluateHealth(q, m.snapshot(), { maxDead: 5 });
  assert.equal(h.status, "healthy");
});


test("JobQueue emits lifecycle events and applies use() middleware hooks", async () => {
  const q = createQueue();
  const eventsSeen = [];
  q.events.on("enqueue", (j) => eventsSeen.push(`enq:${j.name}`));
  q.events.on("complete", (j) => eventsSeen.push(`done:${j.result.tag}`));

  q.use(async (ctx, next) => {
    ctx.prefix = "mw-";
    return next();
  });
  q.process("tag", async (job, ctx) => ({ tag: `${ctx.prefix}${job.payload.v}` }));
  q.enqueue("tag", { v: "ok" });
  q.start();
  await q.drain();
  q.stop();

  assert.deepEqual(eventsSeen, ["enq:tag", "done:mw-ok"]);
  assert.equal(q.metrics.snapshot().counts.completed, 1);
});

import { TraceRecorder } from "../src/tracer.js";
import { createTimingMiddleware } from "../src/middleware.js";


test("TraceRecorder and createTimingMiddleware record execution spans and elapsed times", async () => {
  const tr = new TraceRecorder();
  const s1 = tr.startSpan("fast");
  tr.endSpan(s1);
  const s2 = tr.startSpan("failing", { step: 2 }, s1.spanId);
  tr.endSpan(s2, new Error("timeout"));
  assert.equal(tr.list().length, 2);
  assert.equal(tr.list()[1].status, "error");

  const recorded = [];
  const mw = createTimingMiddleware((info) => recorded.push(info));
  await mw({ job: { name: "ping" } }, async () => "pong");
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].job.name, "ping");
});

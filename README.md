# cronqueue

Zero-dependency embedded job queue, 5/6-field cron scheduler, rate limiter, CRC-protected WAL persistence, DAG workflow engine, and CLI for Node.js.

## Features

- Priority min-heap queue with FIFO tie-breaking, delayed `runAt`, deduplication keys, and anti-starvation priority aging
- 5/6-field cron parser (`@hourly`, `@daily`, `MON-FRI`, steps, UTC offsets, leap-year skipping) and recurring schedule overlap policies
- Fixed/linear/exponential + jitter backoff, `AbortController` timeouts, Dead-Letter Queue replay, token-bucket & sliding-window rate limits
- Append-only CRC32 WAL journal, atomic checkpoint compaction, stalled-lease reaper, and cooperative lockfiles
- DAG workflow runner (`failFast` / `continueIndependent`, `runIf`, `joinMode: "any"`, reverse rollback hooks, pause/resume)
- Event bus, onion middleware hooks, latency percentiles (`p50`/`p95`/`p99`), Prometheus output, and `cronqueue` CLI
- Demo (idk what to tell js check it out)

## Quick Start (prefer u do the demo instead, this is kinda for production usage)

```javascript
import { createQueue, createWorkflow } from "cronqueue";

const queue = createQueue({ concurrency: 2 });
queue.process("send-email", async (job) => ({ sentTo: job.payload.to }));
queue.enqueue("send-email", { to: "dev@example.com" });

queue.start();
await queue.drain();
queue.stop();

const res = await createWorkflow()
  .step("load", { run: () => [1, 2, 3] })
  .step("total", { dependsOn: ["load"], run: ({ results }) => results.load.reduce((a, b) => a + b, 0) })
  .run();
```

## CLI

```bash
cronqueue validate "*/15 9-17 * * MON-FRI"
cronqueue next "@daily" --count 3 --tz 330
cronqueue status --dir ./.cronqueue
cronqueue dlq replay --dir ./.cronqueue --json
cronqueue compact --dir ./.cronqueue
```

- Portable CRC-checksummed queue backup bundles (`exportQueueBundle` / `readQueueBundle`)
- Execution span profiler (`TraceRecorder`) and DAG diagram exporters (`renderWorkflowMermaid`, `renderWorkflowDot`)
- Consistent hash shard coordinator (`ShardCoordinator`) and holiday blackout windows (`CalendarWindow`)


## Demo
unzip the demo from releases!
heres how to run demo shortly:
do node demo.mjs or npm run demo
follow what the demo says in your terminal

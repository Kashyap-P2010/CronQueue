import { ShardCoordinator, CalendarWindow, createQueue } from "../src/index.js";

const shards = new ShardCoordinator({ partitionCount: 8 });
shards.registerWorker("worker-east");
shards.registerWorker("worker-west");

const window = new CalendarWindow({ blackoutHours: [3] });
const queue = createQueue({ concurrency: 4, calendarWindow: window });
console.log("Cluster summary:", shards.clusterSummary(), "Queue size:", queue.size());


shards.registerWorker("worker-eu");
const moved = shards.evictStale(Date.now() + 60000);
console.log("Rebalanced after eviction:", moved, shards.clusterSummary());

import os from "node:os";
import path from "node:path";
import { JournaledQueue, exportQueueBundle, TraceRecorder } from "../src/index.js";

const telemetry = new TraceRecorder({ maxSpans: 50 });
const bootSpan = telemetry.startSpan("clusterBoot");
const snapDir = path.join(os.tmpdir(), "cq-demo-snap");
const durable = new JournaledQueue(snapDir);
durable.enqueue("nightly-compaction", { shardGroup: "alpha" });
exportQueueBundle(durable, path.join(snapDir, "demo.bundle.json"));
telemetry.endSpan(bootSpan);
console.log("Demo trace spans:", telemetry.list().length);

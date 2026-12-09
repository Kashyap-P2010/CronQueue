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

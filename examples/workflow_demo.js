import { createQueue, createWorkflow, TokenBucketLimiter } from "../src/index.js";

const queue = createQueue({
  concurrency: 2,
  limiter: new TokenBucketLimiter({ maxTokens: 5, refillPerSec: 10 })
});

queue.process("notify", async (job) => ({ delivered: job.payload.channel }));
queue.enqueue("notify", { channel: "email" });

const flow = createWorkflow({ concurrency: 2 })
  .step("fetch", { run: () => [10, 20, 30] })
  .step("sum", { dependsOn: ["fetch"], run: ({ results }) => results.fetch.reduce((a, b) => a + b, 0) });


const workflowResult = await flow.run();
queue.start();
await queue.drain();
queue.stop();
console.log("Workflow sum:", workflowResult.results.sum, "Completed jobs:", queue.metrics.snapshot().counts.completed);

import { renderWorkflowMermaid } from "../src/dag/visualizer.js";
console.log(renderWorkflowMermaid(flow.graph));

import { renderWorkflowDot } from "../src/dag/visualizer.js";
import { describeBackoffPolicy } from "../src/retry.js";
console.log(renderWorkflowDot(flow.graph, "etl_topology"));
console.log("Retry backoff baseline:", describeBackoffPolicy({ strategy: "exponential", baseMs: 120 }));

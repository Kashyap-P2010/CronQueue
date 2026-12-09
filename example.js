import { createQueue, createSchedule, renderWorkflowMermaid, createWorkflow } from "./src/index.js";

const q = createQueue({ concurrency: 2 });
q.schedule("heartbeat", "@weekdays", { ping: true });
const nextTick = createSchedule("*/5 * * * *").nextRun();
const wf = createWorkflow().step("a", { run: () => 1 }).step("b", { dependsOn: ["a"], run: () => 2 });
console.log("Next tick:", nextTick.toISOString(), "queued:", q.size());
console.log(renderWorkflowMermaid(wf.graph));

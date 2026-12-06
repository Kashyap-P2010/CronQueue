import { createQueue, createSchedule } from "./src/index.js";

const q = createQueue({ concurrency: 2 });
q.schedule("heartbeat", "*/5 * * * *", { ping: true });
const nextTick = createSchedule("*/5 * * * *").nextRun();
console.log("Next tick:", nextTick.toISOString(), "queued:", q.size());

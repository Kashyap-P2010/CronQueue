import { createQueue } from "./src/index.js";

const q = createQueue();
const j = q.enqueue("send-welcome", { userId: 101 });
const active = q.next();
q.complete(active.id, { ok: true });
console.log(j.id, j.status, q.size());

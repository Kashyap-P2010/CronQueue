# cronqueue

Lightweight background job queue, cron scheduler, and DAG workflow runner for Node with zero dependencies.

## Quick Start

```javascript
import { createQueue } from "./src/index.js";

const queue = createQueue();
const job = queue.enqueue("sync-users", { batch: 1 });
const next = queue.next();
queue.complete(next.id, { synced: 12 });
```

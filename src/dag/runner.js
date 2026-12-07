import { WorkflowGraph } from "./graph.js";


export class WorkflowRunner {
  constructor(graph, opts = {}) {
    this.graph = graph instanceof WorkflowGraph ? graph : new WorkflowGraph();
    this.concurrency = Math.max(1, Number(opts.concurrency || 4));
  }

  _isNodeReady(node, status) {
    return node.dependsOn.every((d) => {
      const s = status.get(d);
      return s === "completed" || s === "skipped";
    });
  }

  async run(initialInput = {}) {
    this.graph.validate();
    const results = {};
    const status = new Map();
    for (const id of this.graph.nodes.keys()) status.set(id, "pending");

    const total = this.graph.nodes.size;
    let settled = 0;

    while (settled < total) {
      const ready = [];
      for (const node of this.graph.nodes.values()) {
        if (status.get(node.id) !== "pending") continue;
        if (this._isNodeReady(node, status)) ready.push(node);
      }
      if (ready.length === 0) break;

      const batch = ready.slice(0, this.concurrency);
      await Promise.all(batch.map(async (node) => {
        const ctx = { input: initialInput, results: { ...results }, stepId: node.id };
        const parentSkipped = node.dependsOn.some((d) => status.get(d) === "skipped");
        if (parentSkipped && node.joinMode === "all") {
          status.set(node.id, "skipped");
          settled += 1;
          return;
        }
        if (node.runIf && !node.runIf(ctx)) {
          status.set(node.id, "skipped");
          settled += 1;
          return;
        }
        status.set(node.id, "running");
        results[node.id] = typeof node.run === "function" ? await node.run(ctx) : undefined;
        status.set(node.id, "completed");
        settled += 1;
      }));
    }

    return { ok: true, results, statuses: Object.fromEntries(status.entries()) };
  }
}


export function createWorkflow(opts = {}) {
  const graph = new WorkflowGraph();
  const api = {
    step(id, def) {
      graph.addNode(id, def);
      return api;
    },
    graph,
    run(input = {}) {
      return new WorkflowRunner(graph, opts).run(input);
    }
  };
  return api;
}

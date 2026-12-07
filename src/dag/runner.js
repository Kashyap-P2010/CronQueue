import { WorkflowGraph } from "./graph.js";


export class WorkflowRunner {
  constructor(graph, opts = {}) {
    this.graph = graph instanceof WorkflowGraph ? graph : new WorkflowGraph();
    this.concurrency = Math.max(1, Number(opts.concurrency || 4));
  }

  async run(initialInput = {}) {
    this.graph.validate();
    const results = {};
    const status = new Map();
    for (const id of this.graph.nodes.keys()) {
      status.set(id, "pending");
    }

    const total = this.graph.nodes.size;
    let completed = 0;

    while (completed < total) {
      const ready = [];
      for (const node of this.graph.nodes.values()) {
        if (status.get(node.id) !== "pending") continue;
        const depsReady = node.dependsOn.every((d) => status.get(d) === "completed");
        if (depsReady) ready.push(node);
      }
      if (ready.length === 0) break;

      const batch = ready.slice(0, this.concurrency);
      await Promise.all(batch.map(async (node) => {
        status.set(node.id, "running");
        const ctx = { input: initialInput, results: { ...results }, stepId: node.id };
        const val = typeof node.run === "function" ? await node.run(ctx) : undefined;
        results[node.id] = val;
        status.set(node.id, "completed");
        completed += 1;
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

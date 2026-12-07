import { WorkflowGraph } from "./graph.js";


export class WorkflowRunner {
  constructor(graph, opts = {}) {
    this.graph = graph instanceof WorkflowGraph ? graph : new WorkflowGraph();
    this.concurrency = Math.max(1, Number(opts.concurrency || 4));
    this.failurePolicy = opts.failurePolicy || "failFast";
    if (!["failFast", "continueIndependent"].includes(this.failurePolicy)) {
      throw new Error(`[CronQueue] Invalid DAG failurePolicy: '${this.failurePolicy}'`);
    }
  }

  _parentsSettled(node, status) {
    return node.dependsOn.every((d) => {
      const s = status.get(d);
      return s === "completed" || s === "skipped" || s === "failed" || s === "cancelled";
    });
  }

  async run(initialInput = {}, runOpts = {}) {
    this.graph.validate();
    const results = {};
    const errors = {};
    const status = new Map();
    const ac = new AbortController();
    if (runOpts.signal) {
      if (runOpts.signal.aborted) ac.abort(runOpts.signal.reason);
      else runOpts.signal.addEventListener("abort", () => ac.abort(runOpts.signal.reason), { once: true });
    }
    for (const id of this.graph.nodes.keys()) status.set(id, "pending");

    const total = this.graph.nodes.size;
    let settled = 0;
    let failedAny = false;

    while (settled < total) {
      if (failedAny && this.failurePolicy === "failFast") break;
      if (ac.signal.aborted) break;

      const ready = [];
      for (const node of this.graph.nodes.values()) {
        if (status.get(node.id) !== "pending") continue;
        if (this._parentsSettled(node, status)) ready.push(node);
      }
      if (ready.length === 0) break;

      const batch = ready.slice(0, this.concurrency);
      await Promise.all(batch.map(async (node) => {
        const failedParent = node.dependsOn.some((d) => ["failed", "cancelled"].includes(status.get(d)));
        if (failedParent) {
          status.set(node.id, "cancelled");
          settled += 1;
          return;
        }
        const ctx = { input: initialInput, results: { ...results }, stepId: node.id, signal: ac.signal };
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
        try {
          results[node.id] = typeof node.run === "function" ? await node.run(ctx) : undefined;
          status.set(node.id, "completed");
        } catch (err) {
          failedAny = true;
          errors[node.id] = err instanceof Error ? err.message : String(err);
          status.set(node.id, "failed");
          if (this.failurePolicy === "failFast") ac.abort(err);
        } finally {
          settled += 1;
        }
      }));
    }

    for (const [id, st] of status.entries()) {
      if (st === "pending") status.set(id, "cancelled");
    }

    return {
      ok: !failedAny && !ac.signal.aborted,
      results,
      errors,
      statuses: Object.fromEntries(status.entries())
    };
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
    run(input = {}, runOpts = {}) {
      return new WorkflowRunner(graph, opts).run(input, runOpts);
    }
  };
  return api;
}

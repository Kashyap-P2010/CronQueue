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
    const resumeState = runOpts.resumeFrom || null;
    const results = resumeState ? { ...(resumeState.results || {}) } : {};
    const errors = {};
    const status = new Map();
    const ac = new AbortController();
    if (runOpts.signal) {
      if (runOpts.signal.aborted) ac.abort(runOpts.signal.reason);
      else runOpts.signal.addEventListener("abort", () => ac.abort(runOpts.signal.reason), { once: true });
    }
    for (const id of this.graph.nodes.keys()) {
      const prev = resumeState && resumeState.statuses ? resumeState.statuses[id] : null;
      status.set(id, prev === "completed" || prev === "skipped" ? prev : "pending");
    }

    const total = this.graph.nodes.size;
    const completedOrder = [];
    let settled = Array.from(status.values()).filter((s) => s !== "pending").length;
    const pauseAfterStep = runOpts.pauseAfterStep || null;
    let paused = false;
    let failedAny = false;

    while (settled < total) {
      if (failedAny && this.failurePolicy === "failFast") break;
      if (paused) break;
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
          if (pauseAfterStep && node.id === pauseAfterStep) paused = true;
          return;
        }
        const ctx = { input: initialInput, results: { ...results }, stepId: node.id, signal: ac.signal };
        if (node.dependsOn.length > 0) {
          const allSkipped = node.dependsOn.every((d) => status.get(d) === "skipped");
          const anySkipped = node.dependsOn.some((d) => status.get(d) === "skipped");
          if ((node.joinMode === "all" && anySkipped) || (node.joinMode === "any" && allSkipped)) {
            status.set(node.id, "skipped");
            settled += 1;
          if (pauseAfterStep && node.id === pauseAfterStep) paused = true;
            return;
          }
        }
        if (node.runIf && !node.runIf(ctx)) {
          status.set(node.id, "skipped");
          settled += 1;
          if (pauseAfterStep && node.id === pauseAfterStep) paused = true;
          return;
        }
        status.set(node.id, "running");
        try {
          results[node.id] = typeof node.run === "function" ? await node.run(ctx) : undefined;
          status.set(node.id, "completed");
          completedOrder.push(node.id);
        } catch (err) {
          failedAny = true;
          errors[node.id] = err instanceof Error ? err.message : String(err);
          status.set(node.id, "failed");
          if (this.failurePolicy === "failFast") ac.abort(err);
        } finally {
          settled += 1;
          if (pauseAfterStep && node.id === pauseAfterStep) paused = true;
        }
      }));
    }

    if (!paused) {
      for (const [id, st] of status.entries()) {
        if (st === "pending") status.set(id, "cancelled");
      }
    }

    const compensated = [];
    if (failedAny) {
      for (let i = completedOrder.length - 1; i >= 0; i -= 1) {
        const sid = completedOrder[i];
        const sNode = this.graph.nodes.get(sid);
        if (sNode && sNode.compensate) {
          try {
            await sNode.compensate({ input: initialInput, results: { ...results }, errors, stepId: sid });
            compensated.push(sid);
          } catch (compErr) {
            errors[`${sid}:compensate`] = compErr instanceof Error ? compErr.message : String(compErr);
          }
        }
      }
    }

    return {
      ok: !failedAny && !ac.signal.aborted && !paused,
      paused,
      results,
      errors,
      compensated,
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

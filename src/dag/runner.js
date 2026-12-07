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
    return node.dependsOn.every((d) => ["completed", "skipped", "failed", "cancelled"].includes(status.get(d)));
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
      const prev = resumeState?.statuses?.[id];
      status.set(id, prev === "completed" || prev === "skipped" ? prev : "pending");
    }

    const total = this.graph.nodes.size;
    const completedOrder = [];
    let settled = Array.from(status.values()).filter((s) => s !== "pending").length;
    const pauseAfterStep = runOpts.pauseAfterStep || null;
    let paused = false;
    let failedAny = false;
    const markTerminal = (id, state) => {
      status.set(id, state);
      settled += 1;
      if (pauseAfterStep && id === pauseAfterStep) paused = true;
    };

    while (settled < total && !(failedAny && this.failurePolicy === "failFast") && !paused && !ac.signal.aborted) {
      const ready = Array.from(this.graph.nodes.values()).filter((n) => status.get(n.id) === "pending" && this._parentsSettled(n, status));
      if (ready.length === 0) break;

      await Promise.all(ready.slice(0, this.concurrency).map(async (node) => {
        if (node.dependsOn.some((d) => ["failed", "cancelled"].includes(status.get(d)))) {
          return markTerminal(node.id, "cancelled");
        }
        const ctx = { input: initialInput, results: { ...results }, stepId: node.id, signal: ac.signal };
        const allSkipped = node.dependsOn.length > 0 && node.dependsOn.every((d) => status.get(d) === "skipped");
        const anySkipped = node.dependsOn.length > 0 && node.dependsOn.some((d) => status.get(d) === "skipped");
        if ((node.joinMode === "all" && anySkipped) || (node.joinMode === "any" && allSkipped)) {
          return markTerminal(node.id, "skipped");
        }
        if (node.runIf && !node.runIf(ctx)) return markTerminal(node.id, "skipped");

        status.set(node.id, "running");
        try {
          results[node.id] = typeof node.run === "function" ? await node.run(ctx) : undefined;
          completedOrder.push(node.id);
          markTerminal(node.id, "completed");
        } catch (err) {
          failedAny = true;
          errors[node.id] = err instanceof Error ? err.message : String(err);
          markTerminal(node.id, "failed");
          if (this.failurePolicy === "failFast") ac.abort(err);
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
        const sNode = this.graph.nodes.get(completedOrder[i]);
        if (sNode?.compensate) {
          try {
            await sNode.compensate({ input: initialInput, results: { ...results }, errors: { ...errors }, stepId: sNode.id });
            compensated.push(sNode.id);
          } catch (_) {
            // keep running remaining compensations cleanly
          }
        }
      }
    }
    return {
      ok: !failedAny,
      paused,
      results,
      errors,
      compensated,
      statuses: Object.fromEntries(status.entries()),
      completedOrder
    };
  }
}


export function createWorkflow(opts = {}) {
  return new WorkflowBuilder(opts);
}


class WorkflowBuilder {
  constructor(opts = {}) {
    this.graph = new WorkflowGraph();
    this.opts = opts;
  }
  step(id, spec = {}) {
    this.graph.addNode(id, spec);
    return this;
  }
  run(initialInput = {}, runOpts = {}) {
    return new WorkflowRunner(this.graph, this.opts).run(initialInput, runOpts);
  }
}

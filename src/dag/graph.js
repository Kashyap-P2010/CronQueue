export class DagCycleError extends Error {
  constructor(cyclePath) {
    super(`[CronQueue] Cycle detected in DAG: ${cyclePath.join(" -> ")}`);
    this.name = "DagCycleError";
    this.cyclePath = cyclePath;
  }
}

function normalizeJoinMode(mode) {
  const m = mode || "all";
  if (!["all", "any"].includes(m)) {
    throw new Error(`[CronQueue] Unsupported joinMode: '${m}'`);
  }
  return m;
}


export class WorkflowGraph {
  constructor() {
    this.nodes = new Map();
  }

  addNode(id, def = {}) {
    if (!id || typeof id !== "string") {
      throw new Error("[CronQueue] DAG node id must be a non-empty string");
    }
    if (this.nodes.has(id)) {
      throw new Error(`[CronQueue] Duplicate DAG node: '${id}'`);
    }
    const deps = Array.isArray(def.dependsOn) ? Array.from(new Set(def.dependsOn)) : [];
    this.nodes.set(id, {
      id,
      dependsOn: deps,
      run: def.run || null,
      runIf: typeof def.runIf === "function" ? def.runIf : null,
      compensate: typeof def.compensate === "function" ? def.compensate : null,
      joinMode: normalizeJoinMode(def.joinMode)
    });
    return this;
  }

  validate() {
    for (const node of this.nodes.values()) {
      for (const dep of node.dependsOn) {
        if (!this.nodes.has(dep)) {
          throw new Error(`[CronQueue] Node '${node.id}' depends on missing node '${dep}'`);
        }
        if (dep === node.id) {
          throw new DagCycleError([node.id, node.id]);
        }
      }
    }

    const color = new Map(); // 0=unvisited, 1=visiting, 2=visited
    const stack = [];
    const dfs = (id) => {
      color.set(id, 1);
      stack.push(id);
      for (const dep of this.nodes.get(id).dependsOn) {
        const c = color.get(dep) || 0;
        if (c === 1) {
          const idx = stack.indexOf(dep);
          throw new DagCycleError([...stack.slice(idx), dep]);
        }
        if (c === 0) dfs(dep);
      }
      stack.pop();
      color.set(id, 2);
    };

    for (const id of this.nodes.keys()) {
      if ((color.get(id) || 0) === 0) dfs(id);
    }
    return true;
  }

  topologicalOrder() {
    this.validate();
    const inDegree = new Map();
    const dependents = new Map();
    for (const id of this.nodes.keys()) {
      inDegree.set(id, 0);
      dependents.set(id, []);
    }
    for (const node of this.nodes.values()) {
      inDegree.set(node.id, node.dependsOn.length);
      for (const dep of node.dependsOn) {
        dependents.get(dep).push(node.id);
      }
    }

    const queue = [];
    for (const [id, deg] of inDegree.entries()) {
      if (deg === 0) queue.push(id);
    }

    const order = [];
    while (queue.length > 0) {
      const cur = queue.shift();
      order.push(cur);
      for (const nxt of dependents.get(cur)) {
        const rem = inDegree.get(nxt) - 1;
        inDegree.set(nxt, rem);
        if (rem === 0) queue.push(nxt);
      }
    }
    return order;
  }

  listRoots() {
    return Array.from(this.nodes.values()).filter((n) => n.dependsOn.length === 0).map((n) => n.id);
  }
}

import { WorkflowGraph } from "./graph.js";

function sanitizeNodeId(raw) {
  return String(raw).replace(/[^A-Za-z0-9_]/g, "_");
}


function requireGraph(graph, fnName) {
  if (!(graph instanceof WorkflowGraph)) throw new Error(`[CronQueue] ${fnName} expects a WorkflowGraph instance`);
}

export function renderWorkflowMermaid(graph, direction = "LR") {
  requireGraph(graph, "renderWorkflowMermaid");
  const dir = ["TD", "LR", "RL", "BT"].includes(direction) ? direction : "LR";
  const lines = [`flowchart ${dir}`];
  for (const node of graph.nodes.values()) {
    const safe = sanitizeNodeId(node.id);
    lines.push(`  ${safe}["${node.joinMode === "any" ? `${node.id} (any)` : node.id}"]`);
    for (const dep of node.dependsOn) lines.push(`  ${sanitizeNodeId(dep)} --> ${safe}`);
  }
  return lines.join("\n");
}

export function renderWorkflowDot(graph, title = "cronqueue_dag") {
  requireGraph(graph, "renderWorkflowDot");
  const lines = [`digraph ${sanitizeNodeId(title)} {`, "  rankdir=LR;"];
  for (const node of graph.nodes.values()) {
    const safe = sanitizeNodeId(node.id);
    for (const dep of node.dependsOn) lines.push(`  ${sanitizeNodeId(dep)} -> ${safe};`);
    if (node.dependsOn.length === 0) lines.push(`  ${safe};`);
  }
  lines.push("}");
  return lines.join("\n");
}

const STAGE_BADGE_MAP = Object.freeze({
  all: "fanInBarrier",
  any: "quorumFirstWin",
  compensated: "rollbackEligible"
});


export function renderWorkflowLegend(graph) {
  if (!(graph instanceof WorkflowGraph)) {
    throw new Error("[CronQueue] renderWorkflowLegend expects a WorkflowGraph instance");
  }
  const joinModes = new Set(Array.from(graph.nodes.values()).map((n) => n.joinMode || "all"));
  return Array.from(joinModes).map((mode) => `${mode}:${STAGE_BADGE_MAP[mode] || "customPolicy"}`).join(" | ");
}

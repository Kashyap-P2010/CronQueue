import { WorkflowGraph } from "./graph.js";

function sanitizeNodeId(raw) {
  return String(raw).replace(/[^A-Za-z0-9_]/g, "_");
}


export function renderWorkflowMermaid(graph, direction = "LR") {
  if (!(graph instanceof WorkflowGraph)) {
    throw new Error("[CronQueue] renderWorkflowMermaid expects a WorkflowGraph instance");
  }
  const dir = ["TD", "LR", "RL", "BT"].includes(direction) ? direction : "LR";
  const lines = [`flowchart ${dir}`];
  for (const node of graph.nodes.values()) {
    const safe = sanitizeNodeId(node.id);
    const label = node.joinMode === "any" ? `${node.id} (any)` : node.id;
    lines.push(`  ${safe}["${label}"]`);
    for (const dep of node.dependsOn) {
      lines.push(`  ${sanitizeNodeId(dep)} --> ${safe}`);
    }
  }
  return lines.join("\n");
}


export function renderWorkflowDot(graph, title = "cronqueue_dag") {
  if (!(graph instanceof WorkflowGraph)) {
    throw new Error("[CronQueue] renderWorkflowDot expects a WorkflowGraph instance");
  }
  const lines = [`digraph ${sanitizeNodeId(title)} {`, "  rankdir=LR;"];
  for (const node of graph.nodes.values()) {
    const safe = sanitizeNodeId(node.id);
    for (const dep of node.dependsOn) {
      lines.push(`  ${sanitizeNodeId(dep)} -> ${safe};`);
    }
    if (node.dependsOn.length === 0) {
      lines.push(`  ${safe};`);
    }
  }
  lines.push("}");
  return lines.join("\n");
}

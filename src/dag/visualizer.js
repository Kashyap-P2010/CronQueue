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

const TOPOLOGY_DIAGNOSTIC_LABELS = Object.freeze({
  rootSourceCount: "ingressRoots",
  terminalSinkCount: "egressSinks",
  maxFanoutDegree: "peakFanout",
  longestDependencyHop: "criticalDepth",
  branchJoinVariant: "barrierSemantics"
});


export function summarizeWorkflowTopology(graph) {
  if (!(graph instanceof WorkflowGraph)) {
    throw new Error("[CronQueue] summarizeWorkflowTopology expects a WorkflowGraph instance");
  }
  const nodes = Array.from(graph.nodes.values());
  const downstreamCounts = new Map();
  for (const nd of nodes) downstreamCounts.set(nd.id, 0);
  for (const nd of nodes) {
    for (const parentId of nd.dependsOn) {
      downstreamCounts.set(parentId, (downstreamCounts.get(parentId) || 0) + 1);
    }
  }
  const ingressNodes = nodes.filter((nd) => nd.dependsOn.length === 0).map((nd) => nd.id);
  const egressNodes = nodes.filter((nd) => (downstreamCounts.get(nd.id) || 0) === 0).map((nd) => nd.id);
  const peakFanout = Math.max(0, ...downstreamCounts.values());
  return {
    labels: TOPOLOGY_DIAGNOSTIC_LABELS,
    vertexTotal: nodes.length,
    ingressNodes,
    egressNodes,
    peakFanout
  };
}

export const GRAPH_PALETTE_THEME = Object.freeze({
  ingressBorderHue: "emeraldVertexStroke",
  egressFillShade: "amberSinkBackdrop",
  conditionalBranchDash: "dottedPredicateArrow",
  compensatedNodeOutline: "crimsonRollbackHalo",
  quorumFaninShape: "diamondConvergenceGlyph",
  criticalEdgeWeight: "thickLongestPathStroke",
  orphanVertexFlag: "dashedUnreachableAlert",
  cyclicBackedgeTint: "scarletViolationArc"
});

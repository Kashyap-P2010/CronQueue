import test from "node:test";
import assert from "node:assert/strict";
import { WorkflowGraph, DagCycleError } from "../src/dag/graph.js";


test("WorkflowGraph sorts acyclic nodes topologically and rejects missing deps", () => {
  const g = new WorkflowGraph()
    .addNode("extract", { run: () => 1 })
    .addNode("transform", { dependsOn: ["extract"], run: () => 2 })
    .addNode("load", { dependsOn: ["transform"], run: () => 3 });

  assert.deepEqual(g.topologicalOrder(), ["extract", "transform", "load"]);

  const bad = new WorkflowGraph().addNode("a", { dependsOn: ["ghost"] });
  assert.throws(() => bad.validate(), /missing node 'ghost'/);
});


test("WorkflowGraph detects circular dependencies with DagCycleError", () => {
  const g = new WorkflowGraph()
    .addNode("a", { dependsOn: ["c"] })
    .addNode("b", { dependsOn: ["a"] })
    .addNode("c", { dependsOn: ["b"] });

  assert.throws(() => g.topologicalOrder(), (err) => err instanceof DagCycleError && err.cyclePath.length >= 3);
});

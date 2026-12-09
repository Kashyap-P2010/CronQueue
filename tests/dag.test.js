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

import { createWorkflow } from "../src/index.js";


test("WorkflowRunner fans out independent DAG branches and forwards results", async () => {
  const wf = createWorkflow({ concurrency: 2 })
    .step("seed", { run: ({ input }) => input.base })
    .step("left", { dependsOn: ["seed"], run: ({ results }) => results.seed + 10 })
    .step("right", { dependsOn: ["seed"], run: ({ results }) => results.seed + 20 })
    .step("join", { dependsOn: ["left", "right"], run: ({ results }) => results.left + results.right });

  const out = await wf.run({ base: 5 });
  assert.equal(out.ok, true);
  assert.equal(out.results.join, 40);
});


test("runIf skips disabled branch and propagates skip to dependent children", async () => {
  let childRan = false;
  const wf = createWorkflow()
    .step("check", { run: () => ({ deploy: false }) })
    .step("publish", {
      dependsOn: ["check"],
      runIf: ({ results }) => Boolean(results.check.deploy),
      run: () => "published"
    })
    .step("announce", {
      dependsOn: ["publish"],
      run: () => { childRan = true; }
    });

  const out = await wf.run();
  assert.equal(out.statuses.publish, "skipped");
  assert.equal(out.statuses.announce, "skipped");
  assert.equal(childRan, false);
});


test("continueIndependent runs unaffected branches when sibling step throws", async () => {
  const wf = createWorkflow({ failurePolicy: "continueIndependent", concurrency: 2 })
    .step("branch-a", { run: () => { throw new Error("db timeout"); } })
    .step("after-a", { dependsOn: ["branch-a"], run: () => "never" })
    .step("branch-b", { run: () => "healthy" });

  const out = await wf.run();
  assert.equal(out.ok, false);
  assert.equal(out.statuses["branch-a"], "failed");
  assert.equal(out.statuses["after-a"], "cancelled");
  assert.equal(out.statuses["branch-b"], "completed");
  assert.equal(out.errors["branch-a"], "db timeout");
});


test("workflow runs compensation hooks in reverse completion order on failure", async () => {
  const rollbacks = [];
  const wf = createWorkflow()
    .step("reserve-stock", {
      run: () => "sku-99",
      compensate: ({ results }) => rollbacks.push(`release:${results["reserve-stock"]}`)
    })
    .step("charge-card", {
      dependsOn: ["reserve-stock"],
      run: () => "tx-1",
      compensate: () => rollbacks.push("refund:tx-1")
    })
    .step("ship-order", {
      dependsOn: ["charge-card"],
      run: () => { throw new Error("carrier offline"); }
    });

  const out = await wf.run();
  assert.equal(out.ok, false);
  assert.deepEqual(rollbacks, ["refund:tx-1", "release:sku-99"]);
  assert.deepEqual(out.compensated, ["charge-card", "reserve-stock"]);
});


test("joinMode 'any' continues diamond merge when one optional branch is skipped", async () => {
  const wf = createWorkflow()
    .step("start", { run: () => 1 })
    .step("fast", { dependsOn: ["start"], runIf: () => false, run: () => "skipped" })
    .step("fallback", { dependsOn: ["start"], run: () => "backup" })
    .step("finalize", {
      dependsOn: ["fast", "fallback"],
      joinMode: "any",
      run: ({ results }) => results.fast || results.fallback
    });

  const out = await wf.run();
  assert.equal(out.statuses.fast, "skipped");
  assert.equal(out.statuses.finalize, "completed");
  assert.equal(out.results.finalize, "backup");
});


test("WorkflowRunner supports pauseAfterStep checkpoint and resumed execution", async () => {
  const wf = createWorkflow({ concurrency: 1 })
    .step("s1", { run: () => 10 })
    .step("s2", { dependsOn: ["s1"], run: ({ results }) => results.s1 + 5 })
    .step("s3", { dependsOn: ["s2"], run: ({ results }) => results.s2 * 2 });

  const first = await wf.run({}, { pauseAfterStep: "s2" });
  assert.equal(first.paused, true);
  assert.equal(first.statuses.s2, "completed");
  assert.equal(first.statuses.s3, "pending");

  const final = await wf.run({}, { resumeFrom: first });
  assert.equal(final.ok, true);
  assert.equal(final.paused, false);
  assert.equal(final.results.s3, 30);
});

import { renderWorkflowMermaid, renderWorkflowDot } from "../src/dag/visualizer.js";


test("renderWorkflowMermaid and renderWorkflowDot emit valid DAG diagrams", () => {
  const wf = createWorkflow()
    .step("ingest", { run: () => 1 })
    .step("process", { dependsOn: ["ingest"], joinMode: "any", run: () => 2 });
  const mmd = renderWorkflowMermaid(wf.graph, "TD");
  const dot = renderWorkflowDot(wf.graph, "etl_flow");
  assert.match(mmd, /^flowchart TD/);
  assert.match(mmd, /ingest --> process/);
  assert.match(dot, /digraph etl_flow/);
});

import fs from "node:fs";
import { parseCron, describeCron } from "../cron/parser.js";
import { WorkflowGraph } from "../dag/graph.js";
import { renderWorkflowMermaid } from "../dag/visualizer.js";
import { CronSchedule } from "../cron/schedule.js";
import { JournaledQueue } from "../recovery.js";
import { parseCliArgs } from "./args.js";
import { formatTable, formatDurationMs, formatBytes } from "./format.js";
import { exportQueueBundle } from "../storage/archive.js";
import { ShardCoordinator } from "../cluster/coordinator.js";

export function runCliCommand(argv) {
  const parsed = parseCliArgs(argv);
  const cmd = parsed.command;
  const reply = (obj, textOut) => ({ exitCode: 0, stdout: parsed.flags.quiet ? "" : (parsed.flags.json ? JSON.stringify(obj, null, 2) : textOut) });

  if (cmd === "version") return reply({ name: "cronqueue", version: "0.9.0" }, "cronqueue v0.9.0");
  if (cmd === "shard-plan") {
    const partitions = Number(parsed.flags.partitions || 8);
    const workers = parsed.args.length ? parsed.args : ["w1", "w2"];
    const coord = new ShardCoordinator({ partitionCount: partitions });
    for (const w of workers) coord.registerWorker(w);
    const plan = coord.clusterSummary();
    return reply({ partitions, plan }, formatTable(["WORKER", "PARTITIONS"], Object.entries(plan).map(([w, ps]) => [w, ps.join(",")])));
  }
  if (cmd === "help" || parsed.flags.help) {
    const usage = "cronqueue <command> [options]\nCommands: validate, next, status, dlq, inspect, dag-validate, compact, shard-plan, version";
    return reply({ usage }, usage);
  }
  if (cmd === "validate") {
    const spec = parseCron(parsed.args[0], { seconds: Boolean(parsed.flags.seconds) });
    const summary = describeCron(spec);
    return reply({ valid: true, summary, spec }, `VALID: ${summary}`);
  }
  if (cmd === "next") {
    const count = Math.max(1, Math.min(50, Number(parsed.flags.count || 5)));
    const sched = new CronSchedule(parsed.args[0], { seconds: Boolean(parsed.flags.seconds), tzOffsetMinutes: Number(parsed.flags.tz || 0) });
    const runs = sched.nextRuns(count).map((d) => d.toISOString());
    return reply({ expr: parsed.args[0], runs }, runs.join("\n"));
  }
  if (cmd === "dag-validate") {
    const file = parsed.args[0];
    if (!file) throw new Error("[CronQueue] dag-validate requires a JSON graph file");
    const spec = JSON.parse(fs.readFileSync(file, "utf8"));
    const graph = new WorkflowGraph();
    for (const node of spec.nodes || []) graph.addNode(node.id, node);
    const order = graph.topologicalOrder();
    const mermaid = parsed.flags.mermaid ? renderWorkflowMermaid(graph) : undefined;
    return reply({ valid: true, order, mermaid }, mermaid ? `${mermaid}\n` : `DAG VALID: ${order.join(" -> ")}`);
  }

  const queue = new JournaledQueue(String(parsed.flags.dir || "./.cronqueue")).restore();
  if (cmd === "status") {
    const rows = Array.from(queue._byId.values()).map((j) => [j.id, j.name, j.status, j.attempts]);
    return reply({ queued: queue.size(), dlq: queue.dlq.size(), totalTracked: queue._byId.size }, rows.length ? formatTable(["ID", "NAME", "STATUS", "ATTEMPTS"], rows) : "Queue is empty.");
  }
  if (cmd === "dlq") {
    const action = parsed.subcommand || "list";
    if (action === "list") {
      const items = queue.dlq.list();
      return reply({ count: items.length, items }, items.length ? formatTable(["JOB", "NAME", "ATTEMPTS", "REASON"], items.map((e) => [e.jobId, e.name, e.attempts, e.reason])) : "DLQ empty.");
    }
    if (action === "replay") {
      const id = String(parsed.flags.id || "");
      const replayed = id ? [queue.replayDead(id)] : queue.replayAllDead();
      return reply({ replayed: replayed.map((j) => j.id) }, `Replayed ${replayed.length} job(s).`);
    }
    if (action === "purge") {
      const purged = queue.dlq.purge();
      queue.checkpoint();
      return reply({ purged }, `Purged ${purged} DLQ record(s).`);
    }
    throw new Error(`[CronQueue] Unknown dlq action: '${action}'`);
  }
  if (cmd === "inspect") {
    const job = queue.get(parsed.args[0]);
    if (!job) throw new Error(`[CronQueue] Job '${parsed.args[0]}' not found`);
    return reply(job, `${job.id} (${job.name}) status=${job.status} attempts=${job.attempts} age=${formatDurationMs(Date.now() - job.createdAt)}`);
  }
  if (cmd === "export-bundle") {
    const info = exportQueueBundle(queue, String(parsed.flags.out || "./cronqueue.bundle.json"));
    return reply(info, `Exported archive ${info.filePath} (${formatBytes(info.bytes)}).`);
  }
  if (cmd === "compact") {
    const walSeq = queue.checkpoint();
    return reply({ walSeq }, `Compacted queue checkpoint at WAL seq ${walSeq}.`);
  }
  throw new Error(`[CronQueue] Unknown command: '${cmd}'`);
}

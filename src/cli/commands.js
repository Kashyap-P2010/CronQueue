import fs from "node:fs";
import { parseCron, describeCron } from "../cron/parser.js";
import { WorkflowGraph } from "../dag/graph.js";
import { CronSchedule } from "../cron/schedule.js";
import { JournaledQueue } from "../recovery.js";
import { parseCliArgs } from "./args.js";
import { formatTable } from "./format.js";


export function runCliCommand(argv) {
  const parsed = parseCliArgs(argv);
  const wantJson = Boolean(parsed.flags.json);
  const cmd = parsed.command;

  const reply = (obj, textOut) => ({
    exitCode: 0,
    stdout: wantJson ? JSON.stringify(obj, null, 2) : textOut
  });

  if (cmd === "help" || parsed.flags.help) {
    const usage = [
      "cronqueue <command> [options]",
      "Commands:",
      "  validate <expr> [--seconds]",
      "  next <expr> [--count N] [--tz MIN]",
      "  status --dir <path>",
      "  dlq list|replay|purge --dir <path> [--id JOB_ID]",
      "  inspect <jobId> --dir <path>",
  "  dag-validate <file.json>",
  "  compact --dir <path>"
    ].join("\n");
    return reply({ usage }, usage);
  }

  if (cmd === "validate") {
    const expr = parsed.args[0];
    const spec = parseCron(expr, { seconds: Boolean(parsed.flags.seconds) });
    const summary = describeCron(spec);
    return reply({ valid: true, summary, spec }, `VALID: ${summary}`);
  }

  if (cmd === "next") {
    const expr = parsed.args[0];
    const count = Math.max(1, Math.min(50, Number(parsed.flags.count || 5)));
    const tzOffsetMinutes = Number(parsed.flags.tz || 0);
    const sched = new CronSchedule(expr, { seconds: Boolean(parsed.flags.seconds), tzOffsetMinutes });
    const runs = sched.nextRuns(count).map((d) => d.toISOString());
    return reply({ expr, runs }, runs.join("\n"));
  }

  const dataDir = String(parsed.flags.dir || "./.cronqueue");
  const queue = new JournaledQueue(dataDir).restore();

  if (cmd === "status") {
    const rows = Array.from(queue._byId.values()).map((j) => [j.id, j.name, j.status, j.attempts]);
    const info = { queued: queue.size(), dlq: queue.dlq.size(), totalTracked: queue._byId.size };
    return reply(info, rows.length ? formatTable(["ID", "NAME", "STATUS", "ATTEMPTS"], rows) : "Queue is empty.");
  }

  if (cmd === "dlq") {
    const action = parsed.subcommand || "list";
    if (action === "list") {
      const items = queue.dlq.list();
      const rows = items.map((e) => [e.jobId, e.name, e.attempts, e.reason]);
      return reply({ count: items.length, items }, items.length ? formatTable(["JOB", "NAME", "ATTEMPTS", "REASON"], rows) : "DLQ empty.");
    }
    if (action === "replay") {
      const id = String(parsed.flags.id || "");
      const replayed = id ? [queue.replayDead(id)] : queue.replayAllDead();
      return reply({ replayed: replayed.map((j) => j.id) }, `Replayed ${replayed.length} job(s).`);
    }
    if (action === "purge") {
      const removed = queue.dlq.purge();
      queue.checkpoint();
      return reply({ purged: removed }, `Purged ${removed} DLQ record(s).`);
    }
    throw new Error(`[CronQueue] Unknown dlq action: '${action}'`);
  }

  if (cmd === "dag-validate") {
    const file = parsed.args[0];
    if (!file) throw new Error("[CronQueue] dag-validate requires a JSON graph file");
    const spec = JSON.parse(fs.readFileSync(file, "utf8"));
    const graph = new WorkflowGraph();
    for (const node of spec.nodes || []) graph.addNode(node.id, node);
    const order = graph.topologicalOrder();
    return reply({ valid: true, order }, `DAG VALID: ${order.join(" -> ")}`);
  }

  if (cmd === "inspect") {
    const jobId = parsed.args[0];
    const job = queue.get(jobId);
    if (!job) throw new Error(`[CronQueue] Job '${jobId}' not found`);
    return reply(job, `${job.id} (${job.name}) status=${job.status} attempts=${job.attempts}`);
  }

  if (cmd === "compact") {
    const seq = queue.checkpoint();
    return reply({ walSeq: seq }, `Compacted queue checkpoint at WAL seq ${seq}.`);
  }

  throw new Error(`[CronQueue] Unknown command: '${cmd}'`);
}

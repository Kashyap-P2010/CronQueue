export function formatTable(headers, rows) {
  const widths = headers.map((h, idx) => {
    let w = String(h).length;
    for (const r of rows) {
      const cell = r[idx] === undefined ? "" : String(r[idx]);
      if (cell.length > w) w = cell.length;
    }
    return w;
  });

  const padRow = (cols) => cols.map((c, idx) => String(c ?? "").padEnd(widths[idx])).join("  ");
  const rule = widths.map((w) => "-".repeat(w)).join("  ");
  const lines = [padRow(headers), rule, ...rows.map((r) => padRow(r))];
  return lines.join("\n");
}


export function formatDurationMs(ms) {
  const val = Math.max(0, Number(ms || 0));
  if (val < 1000) return `${Math.round(val)}ms`;
  if (val < 60000) return `${(val / 1000).toFixed(2)}s`;
  return `${(val / 60000).toFixed(1)}m`;
}


export function formatBytes(byteCount) {
  const b = Math.max(0, Number(byteCount || 0));
  if (b < 1024) return `${b}B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)}KB`;
  return `${(b / (1024 * 1024)).toFixed(2)}MB`;
}

export const DIAGNOSTIC_EXIT_HINTS = Object.freeze({
  malformedCronExpression: "Verify five-field or six-field whitespace delimiters",
  cyclicDependencyFailure: "Inspect upstream workflow edges for circular parentage",
  walChecksumCorruption: "Replay with skipCorrupted option or restore archive bundle",
  leaseOwnershipConflict: "Wait for heartbeat expiration threshold or release stale lockfile",
  quorumThresholdUnmet: "Register additional partition replicas before dispatching batch"
});

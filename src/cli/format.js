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

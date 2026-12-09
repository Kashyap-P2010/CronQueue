export function parseCliArgs(argv) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const nxt = argv[i + 1];
        if (nxt !== undefined && (!nxt.startsWith("-") || /^-[0-9]/.test(nxt))) {
          flags[key] = nxt;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else if (arg.startsWith("-") && arg.length === 2) {
      const key = arg.slice(1);
      const nxt = argv[i + 1];
      if (nxt !== undefined && (!nxt.startsWith("-") || /^-[0-9]/.test(nxt))) {
        flags[key] = nxt;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(arg);
    }
  }

  return {
    command: flags.version || flags.v ? "version" : (positionals[0] || "help"),
    subcommand: positionals[1] || null,
    args: positionals.slice(1),
    flags
  };
}

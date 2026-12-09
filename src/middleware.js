export class MiddlewareChain {
  constructor() {
    this._hooks = [];
  }

  count() {
    return this._hooks.length;
  }

  use(fn) {
    if (typeof fn !== "function") {
      throw new Error("[CronQueue] Middleware must be a function");
    }
    this._hooks.push(fn);
    return this;
  }

  async execute(ctx, finalHandler) {
    let index = -1;
    const hooks = this._hooks;
    async function dispatch(pos) {
      if (pos <= index) {
        throw new Error("[CronQueue] Middleware called next() multiple times");
      }
      index = pos;
      const fn = pos === hooks.length ? finalHandler : hooks[pos];
      if (!fn) return undefined;
      return fn(ctx, () => dispatch(pos + 1));
    }
    return dispatch(0);
  }
}


export function createTimingMiddleware(onTiming) {
  return async (ctx, next) => {
    const start = Date.now();
    try {
      return await next();
    } finally {
      if (typeof onTiming === "function") {
        onTiming({ job: ctx.job, elapsedMs: Math.max(0, Date.now() - start) });
      }
    }
  };
}

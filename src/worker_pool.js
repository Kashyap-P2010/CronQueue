export class WorkerPool {
  constructor(opts = {}) {
    const conc = opts.concurrency === undefined ? 1 : Number(opts.concurrency);
    if (!Number.isInteger(conc) || conc < 1) {
      throw new Error("[CronQueue] concurrency must be an integer >= 1");
    }
    this.concurrency = conc;
    this._activeControllers = new Map();
    this._activeCount = 0;
  }

  activeCount() {
    return this._activeCount;
  }

  stats() {
    return { concurrency: this.concurrency, active: this._activeCount, available: Math.max(0, this.concurrency - this._activeCount) };
  }

  hasCapacity() {
    return this._activeCount < this.concurrency;
  }


  abortRunning(jobId, reason) {
    const ac = this._activeControllers.get(jobId);
    if (!ac) return false;
    ac.abort(reason);
    return true;
  }

  abortAll(reason) {
    for (const ac of this._activeControllers.values()) {
      ac.abort(reason);
    }
    return this._activeControllers.size;
  }

  async dispatch(job, handler, middleware, callbacks, tracer = null) {
    this._activeCount += 1;
    const span = tracer ? tracer.startSpan(job.name, { jobId: job.id }) : null;
    const ac = new AbortController();
    this._activeControllers.set(job.id, ac);
    let timeoutHandle = null;

    try {
      const ctx = { job, signal: ac.signal };
      const execPromise = middleware.execute(ctx, () => handler(job, ctx));
      let out;
      if (job.timeoutMs > 0) {
        out = await Promise.race([
          execPromise,
          new Promise((_, reject) => {
            timeoutHandle = setTimeout(() => {
              const err = new Error(`[CronQueue] Job '${job.name}' timed out after ${job.timeoutMs}ms`);
              ac.abort(err);
              reject(err);
            }, job.timeoutMs);
          })
        ]);
      } else {
        out = await execPromise;
      }
      if (ac.signal.aborted) {
        throw ac.signal.reason || new Error("[CronQueue] Job aborted");
      }
      if (tracer && span) tracer.endSpan(span, null);
      callbacks.onComplete(job, out);
    } catch (err) {
      if (tracer && span) tracer.endSpan(span, err);
      callbacks.onError(job, err, ac.signal.aborted);
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      this._activeControllers.delete(job.id);
      this._activeCount -= 1;
      callbacks.onSettled();
    }
  }
}

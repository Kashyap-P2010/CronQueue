// todo add shared redis adapter hook for clustered limits
export class TokenBucketLimiter {
  constructor(opts = {}) {
    const rawCap = opts.maxTokens !== undefined ? opts.maxTokens : opts.capacity;
    const cap = Number(rawCap !== undefined ? rawCap : 10);
    const rate = Number(opts.refillPerSec !== undefined ? opts.refillPerSec : 5);
    if (!Number.isFinite(cap) || cap < 1) {
      throw new Error("[CronQueue] maxTokens must be >= 1");
    }
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new Error("[CronQueue] refillPerSec must be > 0");
    }
    this.maxTokens = cap;
    this.refillPerSec = rate;
    this._buckets = new Map();
  }

  _getState(key, now) {
    let st = this._buckets.get(key);
    if (!st) {
      st = { tokens: this.maxTokens, lastRefillMs: now };
      this._buckets.set(key, st);
      return st;
    }
    const elapsedSec = Math.max(0, (now - st.lastRefillMs) / 1000);
    st.tokens = Math.min(this.maxTokens, st.tokens + elapsedSec * this.refillPerSec);
    st.lastRefillMs = now;
    return st;
  }

  tryConsume(key = "default", cost = 1, now = Date.now()) {
    if (!Number.isFinite(cost) || cost <= 0 || cost > this.maxTokens) {
      throw new Error("[CronQueue] cost must be in (0, maxTokens]");
    }
    const st = this._getState(key, now);
    if (st.tokens >= cost) {
      st.tokens -= cost;
      return true;
    }
    return false;
  }

  waitTimeMs(key = "default", cost = 1, now = Date.now()) {
    const st = this._getState(key, now);
    if (st.tokens >= cost) return 0;
    const deficit = cost - st.tokens;
    return Math.ceil((deficit / this.refillPerSec) * 1000);
  }
}

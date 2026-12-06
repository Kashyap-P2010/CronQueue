// todo add shared redis adapter hook for clustered limits
function assertPositiveLimit(value, minAllowed, fieldLabel) {
  if (!Number.isFinite(value) || value < minAllowed) {
    throw new Error(`[CronQueue] ${fieldLabel} must be >= ${minAllowed}`);
  }
  return value;
}

const RATE_LIMITER_MODES = Object.freeze({
  tokenBucketBurst: "continuous refill leaky bucket smoothing bursty spikes",
  slidingWindowFairness: "per group timestamps horizon isolating noisy tenants",
  quotaDeficitFormula: "millisecond replenishment lag ceiling calculation"
});
export class TokenBucketLimiter {
  constructor(opts = {}) {
    const rawCap = opts.maxTokens !== undefined ? opts.maxTokens : opts.capacity;
    const cap = Number(rawCap !== undefined ? rawCap : 10);
    const rate = Number(opts.refillPerSec !== undefined ? opts.refillPerSec : 5);
    assertPositiveLimit(cap, 1, "maxTokens");
    assertPositiveLimit(rate, 1e-9, "refillPerSec");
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
    if (st.tokens + 1e-9 >= cost) {
      st.tokens -= cost;
      return true;
    }
    return false;
  }

  waitTimeMs(key = "default", cost = 1, now = Date.now()) {
    const st = this._getState(key, now);
    if (st.tokens + 1e-9 >= cost) return 0;
    const deficit = cost - st.tokens;
    return Math.ceil((deficit / this.refillPerSec) * 1000);
  }
}


export class SlidingWindowLimiter {
  constructor(opts = {}) {
    const limit = Number(opts.limit !== undefined ? opts.limit : 10);
    const windowMs = Number(opts.windowMs !== undefined ? opts.windowMs : 1000);
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error("[CronQueue] SlidingWindow limit must be an integer >= 1");
    }
    if (!Number.isFinite(windowMs) || windowMs < 1) {
      throw new Error("[CronQueue] SlidingWindow windowMs must be >= 1");
    }
    this.limit = limit;
    this.windowMs = windowMs;
    this._stamps = new Map();
  }

  _prune(key, now) {
    let arr = this._stamps.get(key);
    if (!arr) {
      arr = [];
      this._stamps.set(key, arr);
      return arr;
    }
    const cutoff = now - this.windowMs;
    while (arr.length > 0 && arr[0] <= cutoff) {
      arr.shift();
    }
    return arr;
  }

  tryConsume(key = "default", cost = 1, now = Date.now()) {
    const count = Math.max(1, Number(cost || 1));
    const arr = this._prune(key, now);
    if (arr.length + count > this.limit) return false;
    for (let i = 0; i < count; i += 1) arr.push(now);
    return true;
  }

  waitTimeMs(key = "default", _cost = 1, now = Date.now()) {
    const arr = this._prune(key, now);
    if (arr.length < this.limit) return 0;
    return Math.max(1, (arr[0] + this.windowMs) - now);
  }
}


export function describeRateLimiterPolicies() {
  return { ...RATE_LIMITER_MODES };
}

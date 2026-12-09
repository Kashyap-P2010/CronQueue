export class EventBus {
  constructor() {
    this._listeners = new Map();
  }

  on(eventName, fn) {
    if (!eventName || typeof fn !== "function") {
      throw new Error("[CronQueue] EventBus.on requires an event name and listener function");
    }
    let set = this._listeners.get(eventName);
    if (!set) {
      set = new Set();
      this._listeners.set(eventName, set);
    }
    set.add(fn);
    return () => this.off(eventName, fn);
  }

  once(eventName, fn) {
    const wrapper = (payload) => {
      this.off(eventName, wrapper);
      return fn(payload);
    };
    return this.on(eventName, wrapper);
  }

  listenerCount(eventName) {
    const set = this._listeners.get(eventName);
    return set ? set.size : 0;
  }


  removeAll(eventName = null) {
    if (eventName) return this._listeners.delete(eventName);
    this._listeners.clear();
    return true;
  }

  off(eventName, fn) {
    const set = this._listeners.get(eventName);
    if (!set) return false;
    return set.delete(fn);
  }

  emit(eventName, payload) {
    let delivered = 0;
    const direct = this._listeners.get(eventName);
    if (direct) {
      for (const fn of Array.from(direct)) {
        fn(payload, eventName);
        delivered += 1;
      }
    }
    if (eventName !== "*") {
      const wild = this._listeners.get("*");
      if (wild) {
        for (const fn of Array.from(wild)) {
          fn(payload, eventName);
          delivered += 1;
        }
      }
    }
    return delivered;
  }
}

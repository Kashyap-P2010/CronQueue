// todo benchmark quaternary heap if ready queue exceeds 50k entries
export class MinHeap {
  constructor(compareFn, keyFn = null) {
    if (typeof compareFn !== "function") {
      throw new Error("[CronQueue] MinHeap requires a comparator function");
    }
    this._cmp = compareFn;
    this._keyFn = typeof keyFn === "function" ? keyFn : null;
    this._index = new Map();
    this._nodes = [];
  }

  size() {
    return this._nodes.length;
  }

  peek() {
    return this._nodes.length > 0 ? this._nodes[0] : null;
  }

  hasKey(key) {
    return this._keyFn ? this._index.has(key) : false;
  }

  push(item) {
    const idx = this._nodes.length;
    this._nodes.push(item);
    if (this._keyFn) this._index.set(this._keyFn(item), idx);
    this._siftUp(idx);
    return this._nodes.length;
  }

  pop() {
    if (this._nodes.length === 0) return null;
    const top = this._nodes[0];
    if (this._keyFn) this._index.delete(this._keyFn(top));
    const last = this._nodes.pop();
    if (this._nodes.length > 0) {
      this._nodes[0] = last;
      if (this._keyFn) this._index.set(this._keyFn(last), 0);
      this._siftDown(0);
    }
    return top;
  }

  updateKey(key) {
    if (!this._keyFn) return false;
    const idx = this._index.get(key);
    if (idx === undefined) return false;
    this._siftUp(idx);
    const nextIdx = this._index.get(key);
    if (nextIdx !== undefined) this._siftDown(nextIdx);
    return true;
  }

  toArray() {
    return this._nodes.slice();
  }

  clear() {
    this._nodes.length = 0;
    this._index.clear();
  }

  removeByKey(key) {
    if (!this._keyFn) return null;
    const idx = this._index.get(key);
    if (idx === undefined) return null;
    return this._removeAt(idx);
  }

  removeWhere(predicate) {
    const idx = this._nodes.findIndex(predicate);
    if (idx === -1) return null;
    return this._removeAt(idx);
  }


  _removeAt(idx) {
    const removed = this._nodes[idx];
    if (this._keyFn) this._index.delete(this._keyFn(removed));
    const last = this._nodes.pop();
    if (idx < this._nodes.length) {
      this._nodes[idx] = last;
      if (this._keyFn) this._index.set(this._keyFn(last), idx);
      this._siftUp(idx);
      const settled = this._keyFn ? this._index.get(this._keyFn(last)) : idx;
      if (settled !== undefined) this._siftDown(settled);
    }
    return removed;
  }

  _swap(i, j) {
    const a = this._nodes[i];
    const b = this._nodes[j];
    this._nodes[i] = b;
    this._nodes[j] = a;
    if (this._keyFn) {
      this._index.set(this._keyFn(b), i);
      this._index.set(this._keyFn(a), j);
    }
  }

  _siftUp(idx) {
    let cur = idx;
    while (cur > 0) {
      const parent = (cur - 1) >> 1;
      if (this._cmp(this._nodes[cur], this._nodes[parent]) >= 0) break;
      this._swap(cur, parent);
      cur = parent;
    }
  }

  _siftDown(idx) {
    let cur = idx;
    const len = this._nodes.length;
    while (true) {
      const left = (cur << 1) + 1;
      const right = left + 1;
      let smallest = cur;
      if (left < len && this._cmp(this._nodes[left], this._nodes[smallest]) < 0) smallest = left;
      if (right < len && this._cmp(this._nodes[right], this._nodes[smallest]) < 0) smallest = right;
      if (smallest === cur) break;
      this._swap(cur, smallest);
      cur = smallest;
    }
  }
}

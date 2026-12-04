export class MinHeap {
  constructor(compareFn) {
    if (typeof compareFn !== "function") {
      throw new Error("[CronQueue] MinHeap requires a comparator function");
    }
    this._cmp = compareFn;
    this._nodes = [];
  }

  size() {
    return this._nodes.length;
  }

  peek() {
    return this._nodes.length > 0 ? this._nodes[0] : null;
  }

  push(item) {
    this._nodes.push(item);
    this._siftUp(this._nodes.length - 1);
    return this._nodes.length;
  }

  pop() {
    if (this._nodes.length === 0) return null;
    const top = this._nodes[0];
    const last = this._nodes.pop();
    if (this._nodes.length > 0) {
      this._nodes[0] = last;
      this._siftDown(0);
    }
    return top;
  }


  removeWhere(predicate) {
    const idx = this._nodes.findIndex(predicate);
    if (idx === -1) return null;
    const removed = this._nodes[idx];
    const last = this._nodes.pop();
    if (idx < this._nodes.length) {
      this._nodes[idx] = last;
      this._siftUp(idx);
      this._siftDown(idx);
    }
    return removed;
  }

  _siftUp(idx) {
    let cur = idx;
    while (cur > 0) {
      const parent = (cur - 1) >> 1;
      if (this._cmp(this._nodes[cur], this._nodes[parent]) >= 0) {
        break;
      }
      const tmp = this._nodes[cur];
      this._nodes[cur] = this._nodes[parent];
      this._nodes[parent] = tmp;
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

      if (left < len && this._cmp(this._nodes[left], this._nodes[smallest]) < 0) {
        smallest = left;
      }
      if (right < len && this._cmp(this._nodes[right], this._nodes[smallest]) < 0) {
        smallest = right;
      }
      if (smallest === cur) break;

      const tmp = this._nodes[cur];
      this._nodes[cur] = this._nodes[smallest];
      this._nodes[smallest] = tmp;
      cur = smallest;
    }
  }
}

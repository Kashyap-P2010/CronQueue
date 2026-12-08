import test from "node:test";
import assert from "node:assert/strict";
import { EventBus } from "../src/events.js";


test("EventBus supports on, once, wildcard '*', and unsubscribe", () => {
  const bus = new EventBus();
  const seen = [];
  const stop = bus.on("complete", (p) => seen.push(`c:${p.id}`));
  bus.on("*", (p, ev) => seen.push(`*:${ev}:${p.id}`));
  bus.once("start", (p) => seen.push(`once:${p.id}`));

  bus.emit("start", { id: 1 });
  bus.emit("start", { id: 2 });
  bus.emit("complete", { id: 1 });
  stop();
  bus.emit("complete", { id: 2 });

  assert.deepEqual(seen, [
    "once:1", "*:start:1",
    "*:start:2",
    "c:1", "*:complete:1",
    "*:complete:2"
  ]);
});

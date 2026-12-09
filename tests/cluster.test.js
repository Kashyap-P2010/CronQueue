import test from "node:test";
import assert from "node:assert/strict";
import { ShardCoordinator } from "../src/cluster/coordinator.js";


test("ShardCoordinator balances partitions evenly and evicts expired workers", () => {
  assert.throws(() => new ShardCoordinator({ partitionCount: 0 }), /partitionCount/);
  const coord = new ShardCoordinator({ partitionCount: 6, heartbeatTtlMs: 500 });

  const w1 = coord.registerWorker("node-alpha", 1000);
  assert.equal(w1.length, 6);

  coord.registerWorker("node-beta", 1100);
  assert.equal(coord.partitionsFor("node-alpha").length, 3);
  assert.equal(coord.partitionsFor("node-beta").length, 3);

  coord.heartbeat("node-beta", 1400);
  const dropped = coord.evictStale(1600);
  assert.deepEqual(dropped, ["node-alpha"]);
  assert.equal(coord.partitionsFor("node-beta").length, 6);
  assert.equal(coord.ownsKey("node-beta", "invoice:4421"), true);
});

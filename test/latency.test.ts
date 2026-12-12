import assert from "node:assert/strict";
import test from "node:test";
import { LatencyTracker } from "../src/latency.js";

test("prints a running average and flags a first-spoken average over 2 seconds", () => {
  const tracker = new LatencyTracker();
  const first = tracker.record({ llmFirstTokenMs: 400, firstSpokenMs: 450, totalMs: 900 });
  assert.equal(first.n, 1);
  assert.equal(first.avgFirstSpokenMs, 450);
  assert.equal(first.overBudget, false);
  assert.equal(tracker.consumeWarning(), false);

  const second = tracker.record({ llmFirstTokenMs: 3000, firstSpokenMs: 3600, totalMs: 5000 });
  assert.equal(second.n, 2);
  assert.equal(second.avgFirstSpokenMs, (450 + 3600) / 2);
  assert.equal(second.overBudget, true);
  assert.equal(tracker.consumeWarning(), true);
  assert.equal(tracker.consumeWarning(), false);
});

test("failed and empty turns are counted and can warn once", () => {
  const tracker = new LatencyTracker();
  const failed = tracker.recordFailure();
  assert.equal(failed.failures, 1);
  assert.equal(failed.broken, true);
  assert.equal(tracker.consumeBrokenWarning(), true);
  assert.equal(tracker.consumeBrokenWarning(), false);
  const empty = tracker.recordEmpty();
  assert.equal(empty.empties, 1);
  assert.equal(empty.n, 0);
});

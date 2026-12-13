import { SpeakerTiming } from "../src/speakerTiming.js";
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

test("speaker timings split the gap into three segments and discard incomplete turns", () => {
  const clock = new SpeakerTiming();
  clock.event("clientSpeaking", "false", 100);
  clock.startPrompt(650);
  clock.firstText(1050);
  assert.deepEqual(clock.event("agentSpeaking", "true", 1400),
    { gapMs: 1300, promptMs: 550, appMs: 400, playbackMs: 350 });
  assert.equal(clock.event("agentSpeaking", true, 1450), undefined);
  clock.event("clientSpeaking", false, 2000);
  clock.startPrompt(2300);
  clock.firstText(2600);
  clock.interrupt();
  assert.equal(clock.event("agentSpeaking", true, 2800), undefined);
  clock.event("clientSpeaking", false, 3000);
  clock.startPrompt(15000);
  clock.firstText(15500);
  assert.equal(clock.event("agentSpeaking", true, 16000), undefined);
});

test("percentiles use the last 100 complete gaps only", () => {
  const tracker = new LatencyTracker();
  assert.deepEqual(tracker.gapSummary(), { samples: 0, p50Ms: null, p95Ms: null });
  for (let i = 1; i <= 110; i++) tracker.recordGap(i);
  assert.deepEqual(tracker.gapSummary(), { samples: 100, p50Ms: 60, p95Ms: 105 });
});

test("on/off speaker markers pair once and unknown values produce no timing", () => {
  const clock = new SpeakerTiming();
  clock.event("clientSpeaking", "off", 200);
  clock.startPrompt(350);
  clock.firstText(600);
  assert.equal(clock.event("agentSpeaking", "unknown", 710), undefined);
  assert.equal(clock.event("agentSpeaking", { speaking: true }, 800)?.gapMs, 600);
  assert.equal(clock.event("agentSpeaking", "on", 810), undefined);
});

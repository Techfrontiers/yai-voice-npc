import type { SpeakerEvent } from "./speakerTiming.js";
import { BUDGET_MS } from "./models.js";

export type TurnTiming = {
  llmFirstTokenMs: number;
  firstSpokenMs: number;
  totalMs: number;
};

export type LatencySummary = {
  avgFirstSpokenMs: number;
  avgLlmFirstTokenMs: number;
  avgTotalMs: number;
  n: number;
  failures: number;
  empties: number;
  overBudget: boolean;
  broken: boolean;
};

type Gap = { gapMs: number; promptMs: number; appMs: number; playbackMs: number };

function distribution(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const percentile = (q: number) => n ? roundMs(sorted[Math.ceil(n * q) - 1]) : null;
  return {
    samples: n, p50Ms: percentile(0.5), p95Ms: percentile(0.95), maxMs: percentile(1),
    under1s: sorted.filter(ms => ms < 1000).length,
    atLeast5s: sorted.filter(ms => ms >= 5000).length,
  };
}

export class LatencyTracker {
  private count = 0;
  private sentSum = 0;
  private llmSum = 0;
  private totalSum = 0;
  private readonly gaps: Gap[] = [];
  private readonly modelStarts: number[] = [];
  readonly speakerEvents: Record<SpeakerEvent, number> = {
    clientStart: 0, clientStop: 0, agentStart: 0, agentStop: 0, unparsed: 0, other: 0,
  };

  recordGap(gap: Gap): void {
    this.gaps.push(gap);
    if (this.gaps.length > 100) this.gaps.shift();
  }

  gapSummary() {
    return {
      ...distribution(this.gaps.map(g => g.gapMs)),
      prompt: distribution(this.gaps.map(g => g.promptMs)),
      app: distribution(this.gaps.map(g => g.appMs)),
      playback: distribution(this.gaps.map(g => g.playbackMs)),
    };
  }

  modelStartSummary() {
    return distribution(this.modelStarts);
  }

  failures = 0;
  empties = 0;
  interrupts = 0;
  languageSwitches = 0;
  private warned = false;
  private brokenWarned = false;

  record(turn: TurnTiming): LatencySummary {
    this.modelStarts.push(turn.llmFirstTokenMs);
    if (this.modelStarts.length > 100) this.modelStarts.shift();
    this.count++;
    this.sentSum += turn.firstSpokenMs;
    this.llmSum += turn.llmFirstTokenMs;
    this.totalSum += turn.totalMs;
    return this.summary();
  }

  /** A 404, a reasoning-only stream, or any other model error. */
  recordFailure(): LatencySummary {
    this.failures += 1;
    return this.summary();
  }

  /** The model finished and produced no speakable text. */
  recordEmpty(): LatencySummary {
    this.empties += 1;
    return this.summary();
  }

  summary(): LatencySummary {
    const avgFirstSpokenMs = this.sentSum / (this.count || 1);
    const broken = this.failures + this.empties > 0;
    return {
      avgFirstSpokenMs,
      avgLlmFirstTokenMs: this.llmSum / (this.count || 1),
      avgTotalMs: this.totalSum / (this.count || 1),
      n: this.count,
      failures: this.failures,
      empties: this.empties,
      overBudget: this.count > 0 && avgFirstSpokenMs > BUDGET_MS,
      broken,
    };
  }

  consumeWarning(): boolean {
    if (!this.summary().overBudget || this.warned) return false;
    this.warned = true;
    return true;
  }

  consumeBrokenWarning(): boolean {
    if (!this.summary().broken || this.brokenWarned) return false;
    this.brokenWarned = true;
    return true;
  }
}

export function roundMs(value: number): number {
  return Math.round(value);
}

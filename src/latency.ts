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

export class LatencyTracker {
  private readonly firstSpoken: number[] = [];
  private readonly llmFirst: number[] = [];
  private readonly totals: number[] = [];
  failures = 0;
  empties = 0;
  private warned = false;
  private brokenWarned = false;

  record(turn: TurnTiming): LatencySummary {
    this.firstSpoken.push(turn.firstSpokenMs);
    this.llmFirst.push(turn.llmFirstTokenMs);
    this.totals.push(turn.totalMs);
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
    const avgFirstSpokenMs = average(this.firstSpoken);
    const broken = this.failures + this.empties > 0;
    return {
      avgFirstSpokenMs,
      avgLlmFirstTokenMs: average(this.llmFirst),
      avgTotalMs: average(this.totals),
      n: this.firstSpoken.length,
      failures: this.failures,
      empties: this.empties,
      overBudget: this.firstSpoken.length > 0 && avgFirstSpokenMs > BUDGET_MS,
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

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function roundMs(value: number): number {
  return Math.round(value);
}

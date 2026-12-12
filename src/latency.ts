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
  overBudget: boolean;
};

export class LatencyTracker {
  private readonly firstSpoken: number[] = [];
  private readonly llmFirst: number[] = [];
  private readonly totals: number[] = [];
  private warned = false;

  record(turn: TurnTiming): LatencySummary {
    this.firstSpoken.push(turn.firstSpokenMs);
    this.llmFirst.push(turn.llmFirstTokenMs);
    this.totals.push(turn.totalMs);
    return this.summary();
  }

  summary(): LatencySummary {
    const avgFirstSpokenMs = average(this.firstSpoken);
    return {
      avgFirstSpokenMs,
      avgLlmFirstTokenMs: average(this.llmFirst),
      avgTotalMs: average(this.totals),
      n: this.firstSpoken.length,
      overBudget: this.firstSpoken.length > 0 && avgFirstSpokenMs > BUDGET_MS,
    };
  }

  consumeWarning(): boolean {
    if (!this.summary().overBudget || this.warned) return false;
    this.warned = true;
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

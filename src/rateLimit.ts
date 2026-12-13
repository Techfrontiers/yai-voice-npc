export type RateLimits = {
  perHour: number;
  concurrent: number;
  perNumber: number;
};

export type AcquireResult = { ok: true } | { ok: false; reason: string };

const HOUR_MS = 60 * 60 * 1000;

export class RateLimiter {
  private readonly callsByNumber = new Map<string, number[]>();
  private readonly activeByNumber = new Map<string, number>();
  private activeGlobal = 0;

  constructor(
    private readonly limits: RateLimits,
    private readonly now: () => number = Date.now,
  ) {}

  tryAcquire(caller: string): AcquireResult {
    const active = this.activeByNumber.get(caller) ?? 0;
    if (active >= this.limits.perNumber) {
      return { ok: false, reason: "that number is already on a call" };
    }
    if (this.activeGlobal >= this.limits.concurrent) {
      return { ok: false, reason: "too many calls at once" };
    }
    const decision = this.countNewCall(caller);
    if (!decision.ok) return decision;
    this.activeByNumber.set(caller, active + 1);
    this.activeGlobal += 1;
    return { ok: true };
  }

  /** Transfer one existing reservation without resetting its hourly history. */
  tryReplaceDisconnected(caller: string): AcquireResult {
    if (!this.activeByNumber.has(caller)) return { ok: false, reason: "no reservation to transfer" };
    return this.countNewCall(caller);
  }

  private countNewCall(caller: string): AcquireResult {
    this.prune(caller);
    const recent = this.callsByNumber.get(caller) ?? [];
    if (recent.length >= this.limits.perHour) {
      return { ok: false, reason: "that number has called too many times this hour" };
    }
    recent.push(this.now());
    this.callsByNumber.set(caller, recent);
    return { ok: true };
  }

  release(caller: string): void {
    const active = this.activeByNumber.get(caller) ?? 0;
    if (active <= 1) this.activeByNumber.delete(caller);
    else this.activeByNumber.set(caller, active - 1);
    if (this.activeGlobal > 0) this.activeGlobal -= 1;
  }

  private prune(caller: string): void {
    const recent = this.callsByNumber.get(caller);
    if (!recent) return;
    const cutoff = this.now() - HOUR_MS;
    const kept = recent.filter((stamp) => stamp > cutoff);
    if (kept.length === 0) this.callsByNumber.delete(caller);
    else this.callsByNumber.set(caller, kept);
  }
}

export function normalizeCaller(value: string | undefined): string {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits || "anonymous";
}

/** Phone numbers stay digit keys. Browser calls keep a client: identity. */
export function callerKey(value: string | undefined): string {
  const raw = (value ?? "").trim();
  if (raw.toLowerCase().startsWith("client:")) {
    const id = raw.slice(raw.indexOf(":") + 1).replace(/[^A-Za-z0-9_-]/g, "");
    return `client:${id || "owner"}`;
  }
  return normalizeCaller(raw);
}

export function isClientCaller(value: string | undefined): boolean {
  return (value ?? "").trim().toLowerCase().startsWith("client:");
}

export function maskCaller(value: string | undefined): string {
  if (isClientCaller(value)) return "client:***";
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits.length < 4) return "anonymous";
  return `***${digits.slice(-4)}`;
}

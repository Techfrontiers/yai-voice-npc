import { timingSafeEqual } from "node:crypto";

const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 5;

/** Compare passcodes without leaking the secret through an early return. */
export function passwordsMatch(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

/** Failed passcode attempts, per IP, inside a ten-minute window. */
export class PasscodeGuard {
  private readonly failures = new Map<string, number[]>();

  constructor(private readonly now: () => number = Date.now) {}

  tooMany(ip: string): boolean {
    return this.recent(ip).length >= MAX_FAILURES;
  }

  recordFailure(ip: string): void {
    const stamps = this.recent(ip);
    stamps.push(this.now());
    this.failures.set(ip, stamps);
  }

  private recent(ip: string): number[] {
    const cutoff = this.now() - WINDOW_MS;
    const kept = (this.failures.get(ip) ?? []).filter((stamp) => stamp > cutoff);
    if (kept.length === 0) this.failures.delete(ip);
    else this.failures.set(ip, kept);
    return kept;
  }
}

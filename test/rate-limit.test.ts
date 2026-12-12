import assert from "node:assert/strict";
import test from "node:test";
import { RateLimiter } from "../src/rateLimit.js";

test("one caller cannot hold two calls or exceed the hourly cap", () => {
  let now = 1_000_000;
  const limiter = new RateLimiter({ perHour: 2, concurrent: 10, perNumber: 1 }, () => now);

  assert.equal(limiter.tryAcquire("15550001").ok, true);
  const busy = limiter.tryAcquire("15550001");
  assert.equal(busy.ok, false);

  limiter.release("15550001");
  assert.equal(limiter.tryAcquire("15550001").ok, true);
  limiter.release("15550001");

  const capped = limiter.tryAcquire("15550001");
  assert.equal(capped.ok, false);
  if (!capped.ok) assert.match(capped.reason, /hour/);

  now += 60 * 60 * 1000 + 1;
  assert.equal(limiter.tryAcquire("15550001").ok, true);
});

test("a global cap stops a different caller", () => {
  const limiter = new RateLimiter({ perHour: 10, concurrent: 1, perNumber: 5 }, () => 0);
  assert.equal(limiter.tryAcquire("1").ok, true);
  assert.equal(limiter.tryAcquire("2").ok, false);
  limiter.release("1");
  assert.equal(limiter.tryAcquire("2").ok, true);
});

/**
 * Rate limiter regression check.
 *
 * Pins the two things an outage or a typo can silently break:
 *   1. the counter's TTL is MILLISECONDS (`PX` / `PEXPIRE`),
 *   2. a degraded rule keeps throttling from the in-process bucket instead of
 *      vanishing (`failOpen`) or answering 500s.
 *
 * Run: `npm run test:ratelimit` (exit 1 on failure, CI-friendly).
 *
 * Redis itself is never contacted: this process has no Upstash credentials, so
 * `checkRateLimit` takes the "client unavailable" path on every call — which is
 * exactly the degraded mode under test.
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { loadServerModule } from "./lib/loadServerModule.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const utilPath = path.join(here, "..", "src", "lib", "Redis", "rateLimiter.redis.ts");

const { RateLimiter } = (await loadServerModule(utilPath)).module;

let failures = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`  FAIL ${name}\n       ${error.message}`);
  }
}

/* ---- 1. TTL math ------------------------------------------------------- */

check("60 s window is 60_000 ms, not 60", () => {
  assert.equal(RateLimiter.windowTtlMs(60_000), 60_000);
});

check("a sub-second window keeps its milliseconds", () => {
  assert.equal(RateLimiter.windowTtlMs(500), 500);
});

check("a fractional window rounds up, never to 0", () => {
  assert.equal(RateLimiter.windowTtlMs(0.4), 1);
});

check("an unusable window still expires instead of living forever", () => {
  for (const bad of [0, -1, Number.NaN, Infinity]) {
    assert.equal(RateLimiter.windowTtlMs(bad), 1);
  }
});

const lua = RateLimiter.getRateLimitLuaScript.call(RateLimiter);
check("Lua sets the counter with a millisecond TTL", () => {
  assert.match(lua, /'PX', windowTtl/);
  assert.doesNotMatch(lua, /windowMs \/ 1000/);
  assert.match(lua, /'PEXPIRE', limitKey, windowTtl/);
});

check("Lua reads the remaining window in milliseconds", () => {
  assert.match(lua, /redis\.call\('PTTL', limitKey\)/);
  assert.doesNotMatch(lua, /redis\.call\('TTL', limitKey\)/);
});

/* ---- 2. degraded mode -------------------------------------------------- */

function fakeRequest(pathname, ip = "203.0.113.7") {
  return {
    nextUrl: { pathname },
    headers: { get: (name) => (name === "x-real-ip" ? ip : null) },
  };
}

const rule = {
  prefix: "test:degraded",
  maxRequests: 3,
  windowMs: 60_000,
  blockTimeMs: 5_000,
  skipPaths: [],
  trustProxy: true,
  enabled: true,
};

// No Upstash credentials exist in this process, so every call below takes the
// unreachable path.
process.env.UPSTASH_REDIS_REST_URL = "";
process.env.UPSTASH_REDIS_REST_TOKEN = "";

const results = [];
for (let i = 0; i < 4; i += 1) {
  results.push(await RateLimiter.checkRateLimit(fakeRequest("/api/public/x"), rule));
}

check("the first requests are allowed from the local bucket", () => {
  assert.equal(results[0].blocked, false);
  assert.equal(results[0].remaining, 2);
});

check("the limit still bites while Redis is down", () => {
  assert.equal(results[3].blocked, true);
  assert.equal(results[3].retryAfter, 5);
});

const other = await RateLimiter.checkRateLimit(fakeRequest("/api/public/x", "198.51.100.9"), rule);
check("another IP starts with a full window", () => {
  assert.equal(other.blocked, false);
  assert.equal(other.remaining, 2);
});

const closed = await RateLimiter.checkRateLimit(fakeRequest("/api/auth/x"), {
  ...rule,
  prefix: "test:closed",
  fallback: "closed",
});
check("a closed rule answers 429 during an outage", () => {
  assert.equal(closed.blocked, true);
});

const open = await RateLimiter.checkRateLimit(fakeRequest("/api/public/y"), {
  ...rule,
  prefix: "test:open",
  fallback: "open",
});
check("an open rule (explicitly) lets the request through", () => {
  assert.equal(open.blocked, false);
  assert.equal(open.remaining, 3);
});

if (failures > 0) {
  console.error(`✗ rate limiter check failed — ${failures} problem(s)`);
  process.exit(1);
}
console.log("✓ rate limiter check OK");
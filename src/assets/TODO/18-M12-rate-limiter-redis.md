# M12 · Rate limiter is all-or-nothing on Redis availability

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 2 |
| **Risk Score** | **6 — P3 border** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`RateLimiter.defaultConfig.failOpen = true`: a Redis outage removes abuse protection.

Per-rule `failOpen: false` would instead 500 every route.

Neither is a degraded mode.

Note: the counter's Lua sets a 60 ms TTL (`PX math.ceil(windowMs/1000)` → 60,000 ms ✅ correct) — worth a regression test.

## Files of record

- `RateLimiter` service
- `proxy.ts:102`

## Fix

Add a small in-process fallback bucket for the auth routes when Redis is unreachable, and pin the TTL math with a unit test.

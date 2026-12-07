# H6 · Public, unauthenticated `heartbeat` writes a row + a Redis key per hit

| Meter | Value |
|---|---|
| Impact | 3 — cost, DB churn, Redis key inflation |
| Likelihood | 4 — any crawler hitting `/` triggers the hook |
| **Risk Score** | **12 — P2** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`Heartbeat.hook.tsx` fires 500 ms after *every* home-page mount, per tab.

`runHeartbeat` then does:

1. insert
2. `DELETE … WHERE id NOT IN (… LIMIT 10)` — a full-table scan once it grows
3. `redis.ping()`
4. `redis.set()`

## Files of record

- `Heartbeat.hook.tsx`
- `Heartbeat.util.ts`

## Fix

Batch to one Redis key that the endpoint *reads* rather than writes; require an `HB` header only the app sends, or hit it from a Vercel cron once a minute instead of every visit.

# H2 · Geo gate fails closed on a third-party outage

| Meter | Value |
|---|---|
| Impact | 5 — no sign-ins at all |
| Likelihood | 3 |
| **Risk Score** | **15 — P1 HIGH** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

A MaxMind hiccup closes Google sign-in for the whole country.

`isRequestFromIndia` does a live `fetch` to `geolite.info` on **every Google sign-in** and returns `false` on: missing credentials, lookup failure, or timeout (`Auth.isFromIndia.util.ts:256-270`). It is **first** in the gate chain (`route.ts:317`), so a slow MaxMind response blocks the whole request.

Password sign-in avoids it (`route.ts:306` short-circuits credentials) — which is why this failure mode would look "random".

## Files of record

- `src/**/Auth.isFromIndia.util.ts:256-270`
- `app/api/auth/[...nextauth]/route.ts:317, 306`

## Fix

Cache the IP→intel result in Redis (`RedisKey.service`) with a ~1h TTL; on lookup failure **fail open with an audit line** instead of denying; add a 2s fetch timeout.

# L20 · Landing/hero/reviews-random have no documented cold-cache budget

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 2 |
| **Risk Score** | **4 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

The public landing endpoints have caching, but no stated budget for cold start, so a cold cache can make the homepage slow with no target to measure against.

## Files of record

- `app/api/public/landing-page/*`

## Fix

Document a cold-cache p95 target per endpoint, set explicit `s-maxage` / `stale-while-revalidate`, and mark the randomised reviews endpoint as uncacheable-on-request.

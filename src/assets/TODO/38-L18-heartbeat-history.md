# L18 · `heartbeat` table self-trims to 10 rows — no real uptime history

| Meter | Value |
|---|---|
| Impact | 1 |
| Likelihood | 5 |
| **Risk Score** | **5 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

The table deletes everything outside the newest 10 rows, so it cannot answer "was the site up last week".

## Files of record

- `Heartbeat.util.ts:53`

## Fix

Keep a daily rollup row (or move history to a log/metrics service) and trim only the raw samples.

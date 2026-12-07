# M7 · `connection.db.ts` exits the process on connect failure; two env files decide *which database*

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 2 |
| **Risk Score** | **6 — P3 border** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`ensureDatabaseExists` calls `process.exit(1)` and will **`CREATE DATABASE`** a name it doesn't find.

With `.env` + `.env.prince` both present, a stale file silently provisions a fresh empty DB. Cold starts that can't reach TiDB also kill the whole Node process instead of retrying.

## Files of record

- `connection.db.ts`

## Fix

Remove `process.exit` in favour of a bounded retry, never auto-`CREATE DATABASE` outside local/dev, and make the env source explicit so one file wins.

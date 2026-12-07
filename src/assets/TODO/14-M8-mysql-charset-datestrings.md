# M8 · No `charset` and no `dateStrings` on the mysql2 pool

| Meter | Value |
|---|---|
| Impact | 4 |
| Likelihood | 2 |
| **Risk Score** | **8 — P2 MEDIUM** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Hindi product names, Devanagari reviews and emoji rely on the server default (`utf8mb4` on modern MySQL, **not guaranteed on TiDB**).

Without `dateStrings: true`, `DATETIME` comes back as a `Date` parsed in the app's local zone — the UTC discipline in `getDateTime.util.ts` is lost the moment a read path does `new Date(row.created_at)`.

## Files of record

- `connection.db.ts` (mysql2 pool options)
- `getDateTime.util.ts`

## Fix

Set `charset: "utf8mb4"` and `dateStrings: true` on the pool, and confirm existing columns/tables use `utf8mb4`.

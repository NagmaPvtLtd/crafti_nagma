# M13 · Migrations race on multi-instance cold start

| Meter | Value |
|---|---|
| Impact | 4 |
| Likelihood | 2 |
| **Risk Score** | **8 — P2 MEDIUM** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`runMigrations` does `SELECT applied → run → INSERT` with no lock.

Two Vercel instances booting together both see the migration pending. TiDB serialises it into a duplicate-key or half-applied schema.

## Files of record

- migration runner (`runMigrations`)

## Fix

`SELECT … FOR UPDATE` on the migrations table, or a Redis mutex around the runner.

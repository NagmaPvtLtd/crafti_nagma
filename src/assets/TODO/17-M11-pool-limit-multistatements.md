# M11 · Pool is `connectionLimit: 10` with `multipleStatements: true`

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 2 |
| **Risk Score** | **6 — P3 border** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

10 connections with bcrypt cost-12 hashing (~250 ms each, blocking) means five concurrent sign-ups stall the whole pool; the 11th request queues with `queueLimit: 0`.

`multipleStatements` is an injection amplifier the moment any string interpolation sneaks in.

## Files of record

- `connection.db.ts` (mysql2 pool options)

## Fix

Turn `multipleStatements` off (split any real multi-statement caller), and size the pool for the plan's connection cap; move hashing off the request path or lower the cost where it blocks.

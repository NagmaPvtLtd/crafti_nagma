# L15 · Heartbeat hook fires per tab; `sessionStorage` guard is per-tab, not per-user

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 4 |
| **Risk Score** | **8 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`sessionStorage` is per-tab, so opening the home page in three tabs produces three heartbeat writes for one visitor.

## Files of record

- `Heartbeat.hook.tsx:33`

## Fix

Use `localStorage` with a short last-sent timestamp (or let the server dedupe by IP/session) so one session sends at most one heartbeat per interval.

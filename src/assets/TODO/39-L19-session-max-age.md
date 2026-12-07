# L19 · Session max age 6 months, no sliding renewal visible

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 3 |
| **Risk Score** | **6 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Sessions live 6 months, and no sliding renewal is configured, so a returning customer is logged out abruptly at the boundary regardless of activity.

## Files of record

- `auth/[...nextauth]/route.ts:47`

## Fix

Enable `session.updateAge`-style sliding renewal (or a shorter absolute max with refresh), and document the policy in `README_AUTH_SESSIONS.md`.

# H4 · Destructive catalogue deletion is non-atomic across MySQL and ImageKit

| Meter | Value |
|---|---|
| Impact | 4 — orphan rows, billed files, broken images |
| Likelihood | 4 — two admins, one flaky upload |
| **Risk Score** | **16 — P1 HIGH** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`delete-preview` exists precisely because the flow is multi-step, but there is still no ordering contract:

- A DB delete that succeeds before the ImageKit delete leaves files billed forever.
- A failed upload after a DB insert leaves a broken `<img>`.

The QA doc itself marks "a lost category snapshot / active-order gate" as a **blocker**.

## Files of record

- catalogue `delete-preview` route
- `Imagekit.service.ts`

## Fix

Single server-side function owned by the route, `sort_order`-first deletes, both operations attempted, and **every failure logged to `audit_logs`** so a sweep job can retry. Never leave a partial state silent.

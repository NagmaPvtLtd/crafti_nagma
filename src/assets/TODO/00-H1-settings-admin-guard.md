# H1 · Settings are `admin`-guarded but the code contract says `super_admin`

| Meter | Value |
|---|---|
| Impact | 5 — site-wide login outage |
| Likelihood | 3 |
| **Risk Score** | **15 — P1 HIGH** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

A plain admin can deny the whole store.

`proxy.ts:29` documents `/api/admin-super` as `super_admin` only (settings, roles), and **no route under `/api/admin-super` actually exists**. Meanwhile `app/api/admin/settings/route.ts` and `settings/[fieldName]/route.ts` both call `requireAdmin`, so `requireSuperAdmin()` is never used anywhere in the codebase.

A hijacked admin account (or a misclick) can set `backend:nobody_can_login = on` and lock every customer out, with no second key required.

## Files of record

- `proxy.ts:29`
- `app/api/admin/settings/route.ts`
- `app/api/admin/settings/[fieldName]/route.ts`

## Fix

Move settings to `/api/admin-super/settings` with `requireSuperAdmin()`, or switch the guard in place. Add an "at least one setting flipped" audit entry for the two `backend:*` keys.

# N3 · The `/admin` page guard is `manager`-rank, so managers can open admin-only pages

| Meter | Value |
|---|---|
| Impact | 2 — page structure/controls leak, data still blocked |
| Likelihood | 5 — every manager sees the links |
| **Risk Score** | **10 — P2 MEDIUM** |
| Source | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`pageGuard` protects the whole `/admin` prefix at `manager` rank:

```ts
if (matchesPrefix(path, [PAGES_ADMIN])) {
  if (!hasRole(user, "manager")) return respondForbidden(req, path);
}
```

But `/admin` contains pages that are conceptually admin-only: `/admin/settings` and `/admin/user-manager`, plus `/admin/audit-logs`. The APIs behind them are `requireAdmin`, so no data leaks, but a manager can open the pages, see the settings/user lists shell, and is shown nav entries (`ADMIN_LINKS`) they cannot use.

## Files of record

- `proxy.ts` (`pageGuard`, `PAGES_ADMIN`)
- `app/(components)/Navbar/navLinks.ts`
- `app/[locale]/admin/settings/page.tsx`
- `app/[locale]/admin/user-manager/page.tsx`

## Fix

Split the page guard: `/admin/settings` and `/admin/user-manager` require `admin` (super_admin for whatever lands there later), the rest of `/admin` keeps `manager`. Hide the nav entries below that rank as well.

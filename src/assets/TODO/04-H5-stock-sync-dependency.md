# H5 · Stock-sync makes a variant's sellability depend on other rows

| Meter | Value |
|---|---|
| Impact | 4 — item silently vanishes / reappears |
| Likelihood | 4 |
| **Risk Score** | **16 — P1 HIGH** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`effectiveStockSql` sums source variants. Delete or zero a source → the synced variant reads 0 → the storefront drops it with no notification.

The reverse also applies: freeing a source resurrects an item that was invisible for weeks.

## Files of record

- `effectiveStockSql` (stock utilities)
- `syncedVariantsAffectedBy` — already written, currently unused by any route

## Fix

When a sync source is deleted/zeroed, run `syncedVariantsAffectedBy` and write an audit line + trigger a cache invalidation.

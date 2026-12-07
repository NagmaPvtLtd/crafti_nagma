# H5 · Stock-sync makes a variant's sellability depend on other rows

| Meter          | Value                                            |
| -------------- | ------------------------------------------------ |
| Impact         | 4 — item silently vanishes / reappears           |
| Likelihood     | 4                                                |
| **Risk Score** | **16 — P1 HIGH**                                 |
| Source         | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`effectiveStockSql` sums source variants. Delete or zero a source → the synced variant reads 0 → the storefront drops it with no notification.

The reverse also applies: freeing a source resurrects an item that was invisible for weeks.

## Files of record

- `effectiveStockSql` (stock utilities)
- `syncedVariantsAffectedBy` — already written, currently unused by any route

## Fix

1. When sync source is now zero then it'll invalidate and again calculate the sync stocked variant to figure out the latest stock.
2. and this is the intended one, and if the variant A is deleted then the Variant B who was stock syncing to Variant A ... Variant B's stock sync link will be broken off and now the Variant B will start showing their own stock then
3. And figure out if this has any need otherwise delete ( syncedVariantsAffectedBy )

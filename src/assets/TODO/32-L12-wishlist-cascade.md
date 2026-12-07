# L12 · `wishlist_items ON DELETE CASCADE` erases a variant's save history

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 3 |
| **Risk Score** | **6 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Deleting a variant cascades away every wishlist row, so the manager trend for "most saved products" loses history for anything delisted.

## Files of record

- `wishlist_items` schema (variant FK)

## Fix

Soft-delete variants (or archive wishlist rows) so aggregate wishlist history survives catalogue changes.

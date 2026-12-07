# L14 · `moved_to_cart_at` is one-shot; moving the same item again does nothing

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 2 |
| **Risk Score** | **4 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Once `moved_to_cart_at` is stamped, a second move-to-cart for the same wishlist item is ignored, so the button silently no-ops after the item is removed from the cart again.

## Files of record

- `move-to-cart` route
- `wishlist_items` (`moved_to_cart_at`)

## Fix

Treat the stamp as "last moved" (update on every move) or clear it when the item leaves the cart, and give the UI a distinct state.

# N14 · Cart mutation responses are sent without `Cache-Control: no-store`

| Meter          | Value                                                          |
| -------------- | -------------------------------------------------------------- |
| Impact         | 2 — a signed-in cart payload may be cached by an intermediary  |
| Likelihood     | 2 — shared/proxy caches, browser back-forward cache            |
| **Risk Score** | **4 — P3 LOW**                                                 |
| Source         | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`GET /api/user/cart` and `DELETE /api/user/cart` set `Cache-Control: no-store`, and so do the wishlist routes. The cart **mutation** responses do not:

- `PATCH /api/user/cart/items/[variantId]` — every branch (`emptyCartPayload()`, the `quantity === 0` branch, the update branch) returns `NextResponse.json(...)` with no headers.
- `DELETE /api/user/cart/items/[variantId]` — same.
- `PATCH`'s 409/400/404 errors use `NextResponse.json` directly, also without `no-store`.

Non-GET responses are not normally cached, but the body still contains every cart line for a specific user, and the `emptyCartPayload()` branch on PATCH is a `200` a buggy proxy could reuse.

## Files of record

- `app/api/user/cart/items/[variantId]/route.ts`
- `app/api/user/cart/items/route.ts` (POST already sets it)

## Fix

Use one `noStore(payload, init?)` helper (or add `headers: { "Cache-Control": "no-store" }`) on every branch of these routes, including the error branches.

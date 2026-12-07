# N13 · Any account can post a review of any product, with no purchase and no per-user cap

| Meter          | Value                                                                    |
| -------------- | ------------------------------------------------------------------------ |
| Impact         | 3 — review farming; only moderation stands between it and the storefront |
| Likelihood     | 2 — needs deliberate effort                                              |
| **Risk Score** | **6 — P3 LOW**                                                           |
| Source         | full-project sweep (not in `edge-case-report-crafti-nagma.md`)           |

## Problem

`POST /api/public/reviews` checks: signed in as `customer`, the variant is active, and **one review per shopper per variant**. It never checks that the shopper bought anything, and besides the IP rate limit (10/min) there is no per-account cap across variants.

One new account can therefore write a five-star review on every variant in the catalogue in a few minutes. They arrive `is_hidden = TRUE`, so the admin sees the queue — but the queue can be buried, and the "verified purchase" signal the rating implies does not exist.

## Files of record

- `app/api/public/reviews/submit/route.ts`
- `product_reviews` schema

## Fix

1.  use this timestamp ( 20261207112927391 ) and make a migration to add "verified_purchase" in the review table or wherever table you feel like is fine
2.  So when the user posts the review and it goes for approval in the admin review manager then
3.  Admin will see the tick thing and now another chip will show based on the verified_purchase that: "Confirmed: Order Exists" otherwise, "User has not ordered this"

# 01 — Discount / Coupon System — Done and Manual Test Cases

## What is done

- Database: added `discounts`, `discount_redemptions`, `discount_redemption_events`, `discount_audit_logs`, `carts.discount_id`, and extended `audit_logs` enums for discount actions/entity. Updated `LATEST_SCHEMA.sql`.
- Discount engine in integer paise: money conversion helpers, central `applyDiscount()` (items, delivery, Razorpay fee; floor percent, fee cap, payable floor), Razorpay fee integer math, `formatPaise()`.
- Condition registry: `newUserOnly` (no paid/refunded order ever) and `minSubtotal`; validated at admin save and runtime; order-edit mode re-checks amount rules only.
- Cart coupons: `POST`/`DELETE /api/user/cart/discount`; every cart response returns server `pricing`, `discount` and `discountRemoved`; cart reads/mutations revalidate the coupon and show a removal notice; `CartClient` uses server pricing and shows applied coupon with remove button.
- Order lifecycle: order placement reserves a redemption; payment capture/verify and offline payment mark it `redeemed`; shopper cancel, manager reject, unpaid cancel-request approval, last-item delete and shopper coupon removal release it; manual refund marks it `refunded`. Order placement rejects a disabled/invalid stored coupon with 409 `DISCOUNT_UNAVAILABLE`.
- Usage limits: count only `redeemed` redemptions; checked at Pay Now (`POST /api/user/orders/[orderId]/pay`). On limit reached the shopper removes the coupon from the order card (`DELETE /api/user/orders/[orderId]/discount`), totals recalculate without discount, then Pay Now works.
- Manager pending-order edits revalidate the reserved coupon snapshot against new amounts; coupon is released and discount removed when it no longer applies.
- Manager: `GET`/`POST /api/manager/discounts`, `GET`/`PATCH`/`DELETE /api/manager/discounts/[discountId]`, `GET /api/manager/discounts/reports`; discount audit log + general audit rows; delete refused with 409 `DISCOUNT_IN_USE` when redemptions exist; `/manager/discounts` page with snapshot cards, search, status filter, create/edit modal, condition fields from the registry, per-discount report modal and delete confirmation.
- Invoices: order loaders and admin payments include `discountCode`, `discountAppliesTo`, `discountAmount`; shared invoice dialog and admin payments dialog show the coupon code, `-₹` Discount row, strike-through with Free for fully discounted delivery/fee.
- Feature toggle `backend:discount` (default OFF) wired through settings.
- Rate limit added for `/api/user/cart/discount` (30 per 60 s, 5 min block).
- i18n keys added in `en.json` and `hi.json`.
- Docs: added `src/assets/docs/Project_Based/README_DISCOUNTS.md`; updated `README_CART.md`, `README_PAYMENTS.md`, `README_RAZORPAY_WEBHOOKS.md`, `README_MANAGER_ORDERS.md`.
- Checks: `npx tsc --noEmit` passed, ESLint on touched files passed (0 errors), `npm run i18n:check` passed, `npm run test:discount` passed (13 checks).

## Manual test cases

### A. Setup

1. Run the 7 new migrations in `src/lib/Database/Migrations/` (`20261231120000001_discounts_table.sql` … `20261231120000007_audit_logs_discount_entity.sql`) and confirm the tables and `carts.discount_id` exist.
2. Confirm `backend:place_order`, `backend:payment` are ON and `backend:discount` is OFF. Turn `backend:discount` ON from the settings place where you manage toggles.
3. Sign in as manager (or admin) and open `/manager/discounts`. Confirm the page loads with empty cards and list.

### B. Admin CRUD and audit

4. Create `SAVE10`: applies to Items subtotal, Percent `10`, Max discount `200`, active. Confirm it appears in the list and snapshot cards update.
5. Create `FREESHIP599`: applies to Delivery fee, Percent `100`, condition New customers only OFF, Minimum subtotal `599`. Confirm saved.
6. Create a fee coupon (for example `FEE50`): applies to Razorpay fee, Percent `50`.
7. Try creating a duplicate code `SAVE10`: expect a 400 field error on `code`, not 500.
8. Try creating a coupon with an invalid value (0), percent above 100, end time before start time, or flat coupon with a max cap: expect validation errors.
9. Edit `SAVE10`, change value to `15`, save. Confirm the change and that `discount_audit_logs` has old/new rows; check `audit_logs` has the `UPDATE / DISCOUNT` row.
10. Toggle `SAVE10` inactive then active. Confirm `discount_audit_logs` actions `deactivated` and `activated`, and general audit has `STATUS_CHANGED`.
11. Delete a coupon that was never redeemed: expect it removed and `discount_audit_logs` has `deleted` with old values. Delete `SAVE10` after a redemption exists: expect 409 `DISCOUNT_IN_USE`.
12. Enter an unknown condition key through the API (not the form): expect rejection.

### C. Cart coupon flow

13. As a shopper, add an item and open `/cart`. Confirm the summary shows Items subtotal, Delivery fee, Razorpay fee and Grand total from the server (no client fee call) and the coupon box opens.
14. Apply `SAVE10` on an eligible cart: expect success toast, applied-coupon row with code, component label, discount amount and remove button; summary discount row shows `-₹…`; fee recalculates on reduced pre-fee total; Grand total matches.
15. Apply a second valid coupon (e.g. `FREESHIP599` on a ₹599+ cart): confirm the first is replaced. On a cart below ₹599 expect "does not meet minimum subtotal" and the old coupon stays.
16. Apply `FREESHIP599` on a cart whose delivery is already ₹0 or where delivery becomes zero: expect "no effect" error.
17. Try an unknown code, an inactive/expired coupon, and a coupon that would drop payable below ₹1: expect 409 with the matching message; old coupon stays.
18. Remove the coupon with the row's remove button: expect success toast and totals back to normal.
19. With a coupon applied, reduce quantity or remove an item below `minSubtotal`: expect the coupon is removed automatically and a toast explains why.
20. With a coupon applied, clear the cart: expect the coupon removed notice toast and empty cart.
21. Apply a coupon, then turn `backend:discount` OFF and reload the cart: expect the coupon removed with a toast. Turn it back ON and try applying: expect 403 `DISCOUNT_DISABLED` toast; `DELETE` still works.
22. Clear the cart page: coupon box keyboard Enter applies, busy states show, errors show server message.

### D. Order placement and coupon removal

23. Apply a valid coupon, place an order. Confirm toast/invoice and orders page. In DB check `orders.discount`, `razorpay_fee`, `total_before_fee`, `grand_total_fee_included` match the cart pricing; `carts.discount_id` is NULL; a `discount_redemptions` row exists with status `reserved` and snapshot; one `discount_redemption_events` row `NULL -> reserved`.
24. Check the fixed cases: items coupon increases `orders.discount` by the item discount; delivery coupon increases `orders.discount` by the delivery discount; fee coupon leaves `orders.discount = 0` and reduces `orders.razorpay_fee`; extra personalization charges are never discounted but are in the fee base.
25. Apply a coupon while `backend:discount` is ON, turn the toggle OFF, then place the order: expect 409 with coupon disabled message, cart coupon cleared and the order not created. Turn the toggle back ON.
26. As the shopper on `/dashboard/orders`, confirm the accepted or pending unpaid order card shows the coupon chip with `-₹…` and a cross. Remove it before paying: expect toast, totals and invoice update, redemption `released` with reason `Coupon removed by shopper`, and event row. Confirm a paid order has no cross.
27. Coupon removal works only while the order is pending. On an accepted unpaid order, the order card hides the cross and `DELETE /api/user/orders/[orderId]/discount` returns 409 `ORDER_NOT_EDITABLE` with "Coupon can only be removed while the order is pending". On a pending order removal still works and totals recalculate.

### E. Payment, webhook and usage limits

28. Accept a discounted order as manager. Click Pay Now as shopper. Complete Razorpay payment (verify path): expect success and redemption status `redeemed` with event `reserved -> redeemed` and reason `Payment verified`; repeated verify does not add a second transition.
29. For another discounted order, let the webhook capture win (or simulate a valid captured event): expect redemption `redeemed` with reason `Payment captured by webhook`, invoice job queued, and a repeated webhook does not transition again.
30. Mark an accepted discounted order paid offline (`Payment collected?`): expect redemption `redeemed` with reason `Offline payment collected`.
31. Usage limit at Pay Now: as admin create a coupon with `usage_limit = 1` (or `per_user_limit = 1` and use it once), let a shopper reserve it on an order, then have another user redeem it (or redeem once first). When the first shopper clicks Pay Now on their reserved order: expect 409 `DISCOUNT_UNAVAILABLE` with usage-limit message, no payment row/lock created. Shopper removes the coupon cross on the card, totals recalculate, Pay Now then opens checkout for the non-discounted total.
32. Cart apply and cart revalidation enforce the usage limit: after a coupon with `usage_limit = 1` is fully redeemed, a cart that still has it removes it on reload with a notice, and applying it again returns 409 with the usage-limit error. Order placement still skips the limit check and only Pay Now fails for an already-reserved order.
33. Failed/cancelled payment attempt (`payment.failed`, closing checkout): confirm redemption stays `reserved` and order remains payable.

### F. Closing paths and refunds

34. Shopper cancels a pending unpaid discounted order: redemption `released`, reason `Order cancelled by shopper`.
35. Manager rejects an unpaid discounted order: redemption `released`, reason `Order rejected by manager`.
36. Manager approves a cancellation request on an unpaid discounted order: redemption `released`, reason `Order cancellation approved`.
37. Manager deletes the last item of a pending discounted order: order deleted, redemption `released`, reason `Order deleted by manager`.
38. Manager rejects a paid discounted order: redemption stays `redeemed`. Complete refund on `/manager/cancellation-refunds`: redemption `refunded`, reason `Manual refund completed`. Repeating the refund action does not add another event.
39. Confirm every transition added exactly one row in `discount_redemption_events`.

### G. Manager edits on pending orders with a coupon

40. On a pending order with `SAVE10` (items 10%), reduce quantity or remove an item while still above any minimum: totals and discount recalculate from the frozen snapshot and redemption amounts update in place; redemption stays `reserved`.
41. On a pending order with `FREESHIP599` (`minSubtotal = 599`), edit items below ₹599: coupon is released with reason `Order edited: coupon no longer applies`, discount removed, totals recalculate, invoice no longer shows the coupon.
42. On a pending order with a `newUserOnly` coupon, add/edit another order for the same shopper such that they would no longer be "new": edit the pending order's items and confirm the `newUserOnly` condition is skipped and the coupon stays.
43. On a pending order with `FREESHIP599`, remove the item with delivery so delivery becomes ₹0: coupon effect becomes zero and is released.

### H. Invoices and admin payments

44. Open the invoice dialog on the shopper orders page and manager orders page for an items-coupon order: Discount row shows coupon code and `-₹…`, discount matches order.
45. For a free-delivery order: Delivery row shows struck-through original delivery and Free; Discount row shows coupon code and `-₹delivery`.
46. For a fee coupon that fully covers the fee: Razorpay fee row shows struck-through gross and Free; partial fee coupon shows struck-through gross, net fee and `-₹` discount row.
47. Open `/admin/payments`, open the invoice dialog for a discounted paid order: same coupon code, discount row and strike-through/Free behavior as above.

### I. Reports

48. With a known redeemed discounted order, open the report modal for that coupon (and `/api/manager/discounts/reports`): uses = count of `redeemed` rows, unique users correct, discount given / gross / net match `discount_redemptions` paise sums; `gross - net = discount given`.
49. Confirm `reserved`, `released` and `refunded` rows do not count in report numbers. Refund a redeemed order and refresh: its use and amounts leave the report.
50. Apply a date filter on the report modal: confirm the `to` date includes the whole day and out-of-range redeemed rows drop out.

### J. Conditions and edge cases

51. `newUserOnly`: a shopper with no paid/refunded order (even with a pending unpaid order) can apply the coupon; a shopper with a paid or refunded order gets the new-customer rejection.
52. `minSubtotal = 59900` paise: a ₹599 cart passes, ₹598.99 fails; check subtotal is the gross items subtotal before discount.
53. Expired coupon (`ends_at` in the past) and not-yet-started coupon (`starts_at` in future): apply fails with matching message.
54. Percent discount floors to whole paise (e.g. 10% of ₹100.05 = ₹10.00, never higher) and cap applies; flat discount on delivery never exceeds delivery fee.
55. Coupon on a cart with only unavailable lines or zero subtotal: no effect/validation failure, never a negative total.

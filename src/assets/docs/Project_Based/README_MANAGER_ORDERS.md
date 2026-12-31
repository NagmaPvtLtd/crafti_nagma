# Manager Orders (`/manager/orders`)

> **AI agents: read this document first before changing manager order status code.**
> The status-change rules below are shared by the manager picker and the API.

## Status change rules (keep in sync)

Rules live in `src/utils/Order/orderStatusRules.util.ts`. The manager picker and
`PATCH /api/manager/orders/[orderId]` both read that file. When you add or change
a rule, update all three places in the same change:

1. `src/utils/Order/orderStatusRules.util.ts` — add or change the rule.
2. The API route and the manager picker — enforce it and show it in the UI.
3. This list — write the rule in plain words for the next agent.

Current rules:

1. **An order the shopper cancelled is locked.** `orders.order_status = 'cancelled'`
   is written only by the shopper's direct cancel. A manager can never change
   that order's status: the card hides **Change**, every picker row is disabled,
   and the API answers `409` with code `SHOPPER_CANCELLED_ORDER_LOCKED` and
   message `An order cancelled by the shopper cannot be changed`.
2. **Managers set `rejected`, never `cancelled`.** The picker removes
   `cancelled` and offers `rejected` under Extra options in its place. A
   manager-side cancellation — picking `rejected` or approving a cancellation
   request — writes `orders.order_status = 'rejected'`. Asking the API for
   `cancelled` answers `409` with code `MANAGER_CANNOT_SET_CANCELLED` and
   message `Managers must use rejected instead of cancelled`.
3. **A paid order cannot move back to `pending`.** When
   `orders.payment_status = 'paid'`, the `pending` row is disabled in the picker.
   The API answers `409` with code `PAID_ORDER_CANNOT_BE_PENDING` and message
   `A paid order cannot be moved back to pending`.
4. **An unpaid order can only be `pending`, `accepted` or `rejected`.** When
   `orders.payment_status <> 'paid'`, every later fulfilment status
   (`crafting_in_progress`, `slight_delay`, `almost_done`, `shipped`,
   `delivered`) is disabled in the picker. The API answers `409` with code
   `UNPAID_ORDER_STATUS_RESTRICTED` and message
   `An unpaid order can only be set to pending, accepted, or rejected`.
   Only after the order is paid can it move further along the lifecycle. Status
   changes and cancellation decisions that fail also show an error toast.
5. **An order cannot be accepted while a personalized item is still `pending`.**
   When the manager picks `accepted`, the API answers `409` with code
   `PENDING_PERSONALIZATION_EXISTS` and message `This order has pending
personalization. Accept or reject the personalization on every order item
before accepting this order.` if any personalized line has
   `personalization_status = 'pending'`. The picker keeps the order in its
   current status and shows the error. Non-personalized lines are ignored. After
   every personalized line is accepted or rejected, the order can be accepted.

## Overview

Staff queue for every order in the store. It reuses the shopper order cards from
`/dashboard/orders`, so a manager sees the same photo, shipping block, status,
payment and line items that the customer sees. The navbar's **Enquiries / Orders**
link opens this page; there is no `/admin/orders` page.

## Files

| File                                                                        | Purpose                                                                                                                    |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `src/app/[locale]/manager/orders/page.tsx`                                  | Route shell and page metadata                                                                                              |
| `src/app/(components)/Pages/Manager/ManagerOrdersClient.tsx`                | The list UI: page header, refresh, loading, error, empty state and one card per order                                      |
| `src/app/(components)/Pages/Manager/CancellationRefundsClient.tsx`          | The cancellation refund page; reuses `ManagerOrderCard` in refund mode                                                     |
| `src/app/api/manager/orders/route.ts`                                       | `GET` — every order with `order_refunded = FALSE`, behind `requireManager()`                                               |
| `src/app/api/manager/orders/[orderId]/route.ts`                             | `PATCH` — change one order's status, behind `requireManager()`                                                             |
| `src/app/api/manager/orders/[orderId]/items/[itemId]/route.ts`              | `PATCH` — change a pending order item's quantity; `DELETE` — remove the item or the whole order, behind `requireManager()` |
| `src/app/api/manager/orders/[orderId]/items/[itemId]/extra-charge/route.ts` | `PATCH` — set a personalized line's one-time extra charge on a pending order, behind `requireManager()`                    |
| `src/utils/Order/orderRecalculate.util.ts`                                  | Shared order totals recalculation and order lock/audit helpers used by the item routes and the extra-charge route          |
| `src/app/api/manager/orders/[orderId]/cancel-request/route.ts`              | `PATCH` — approve (with refund true/false) or reject the shopper's cancellation request                                    |
| `src/app/api/manager/orders/[orderId]/mark-paid-offline/route.ts`           | `POST` — mark an accepted unpaid order paid after an offline (UPI) collection, behind `requireManager()`                   |
| `src/app/api/manager/cancellation-refunds/route.ts`                         | `GET` — refund-marked orders, behind `requireManager()`                                                                    |
| `src/app/api/manager/cancellation-refunds/[orderId]/route.ts`               | `PATCH` — mark a manual UPI refund complete, behind `requireManager()`                                                     |
| `src/app/api/user/orders/[orderId]/cancel/route.ts`                         | `POST` — the shopper cancels a pending order directly, or asks to cancel an accepted one                                   |
| `src/utils/Order/orders.util.ts`                                            | `loadStoreOrders(conn)` — the same loader as `loadUserOrders`, without the user filter                                     |
| `src/utils/Order/orderStatusRules.util.ts`                                  | Shared status-change rules read by the picker and the `PATCH` route                                                        |
| `src/services/Notification.service.ts`                                      | Writes in-app notifications for status changes and cancellation decisions                                                  |
| `src/i18n/messages/en.json`, `hi.json`                                      | `manager.orders` copy; the card labels stay in `dashboard.orders`                                                          |

## Access

`/manager/*` and `/admin/*` pages admit manager and above, and the API uses
`requireManager()`. A manager, admin and super admin can all open the queue;
a customer gets a redirect to sign in.

## What the page shows

- Newest order first.
- The customer's order number and placed-at time.
- Ship-to name, full address and phone, taken from the order's shipping snapshot.
- Order status (coloured text), payment status and total. The total is
  `grand_total_fee_included`, the amount the shopper pays.
- The order lines: photo, product and version name, **Product ID** (the variant
  SKU, labelled the same as the shopper order card), quantity, unit price and
  line total. A live product links to its product page; a deleted or switched-off
  one stays plain, shows a "Not available" badge and renders an `ImageOff` icon
  in place of the photo (the same as the shopper order card). A line with saved
  personalization shows the shared personalization card (text and/or date-time)
  and its manager decision badge (`Pending`, `Accepted` or `Rejected`) below its
  details. When `extra_charges > 0`, `+₹XX.XX` appears in green below the line
  price on both the shopper and manager cards.
- The status picture sits top-right as a watermark, the same as the shopper page.
- Refresh button, loading state, error state with retry, and an empty state.
- The search box matches only the shopper's name, email or phone. It uses the
  shared admin search input with the countdown ring and automatic debounce.
  Matching orders show first; the remaining orders show below a section divider.
  The cancellation refund page uses the same search and grouping.

## Changing the status

Next to **Order status** on each card there is a plain **Change** text button with
a chevron, with no border or background. It opens a picker that says to select
any status: every manager-selectable status top to bottom, each with its
lifecycle picture on the right. `cancelled` is never an option; `rejected` takes
its place under Extra options alongside `slight_delay`. The current status is
marked **Current**. Tap a status card and the page sends
`PATCH /api/manager/orders/[orderId]` with `{ orderStatus }`. On success the card
shows the new status at once and the modal closes; on failure the modal stays
open with the error and the card does not change. A status blocked by the rules
above is disabled in the picker with the matching hint and the API refuses it
too. A shopper-cancelled card has no **Change** button at all, and opening a
picker for a cancelled order disables every row.

Two payment guards apply on top of the status rules. A move to `rejected` is
refused with 409 `PAYMENT_IN_PROGRESS` (`retryAfterMinutes` in the body, and a
message saying to try again after that many minutes) while
`orders.payment_lock_until` is in the future, so a live checkout is not closed
under the shopper. A move to `rejected` or `pending` clears
`orders.payment_lock_until` and marks every active (`created`/`authorized`)
Razorpay payment row `failed` in the same transaction (`voidActivePayments`);
captured and refunded rows are never touched, so a paid order waiting for its
refund keeps its captured payment. The transaction locks the order row with
`FOR UPDATE`, and the `ORDER_STATUS_CHANGED` audit metadata carries the
`voidedPayments` count.

A successful status change also writes an in-app notification for the order's
shopper (`order_status_changed`, link `/dashboard/orders`), in a `try/catch` so
a notification failure never fails the status change. See
`README_NOTIFICATIONS.md`. Moving an unpaid order to `rejected` also releases a
reserved coupon redemption (reason "Order rejected by manager"); a paid order
that is rejected keeps the redemption `redeemed` until the manual refund
completes. See `README_DISCOUNTS.md`.

The route fills the milestone timestamps the first time they are reached:
`shipped_at`, `delivered_at` and `cancelled_at`. A manager-side cancellation is
`rejected`, so a move to `rejected` sets `cancelled_at`; `cancelled` itself is
reserved for the shopper's direct cancel. The route writes `updated_at` and an
`ORDER_STATUS_CHANGED` entry in `audit_logs`. A move to `rejected` also answers
any open cancellation request for that order: the request becomes `approved`, so
the shopper stops seeing "waiting for the studio" on a closed order. The status
rules above are checked before any write; a blocked move returns `409` and leaves
the order unchanged.

## Editing items on a pending order

Only a `pending` order can be edited. On each line the quantity is a button:
tap it, enter a whole number from 1 to 9999, and save. A **Remove** button sits
under the quantity. Both controls appear only while `order_status = 'pending'`.

- `PATCH /api/manager/orders/[orderId]/items/[itemId]` with `{ quantity }`
  updates `order_items.quantity` and `order_items.total`. The line's
  `extra_charges` stay fixed because the charge is one-time, never per piece.
- `DELETE /api/manager/orders/[orderId]/items/[itemId]` removes that line and
  its `order_item_categories` rows.
- `PATCH /api/manager/orders/[orderId]/items/[itemId]/extra-charge` with
  `{ extraCharge }` sets a personalized line's one-time charge (₹0 to ₹1,00,000,
  at most 2 decimals; `0` removes it) and also sets `personalization_status`:
  an amount above `0` marks the line `accepted`; `0` removes the charge and
  returns it to `pending`. Only `pending` orders and lines with
  `personalization_data` qualify: other orders answer 409 `ORDER_NOT_PENDING`
  and non-personalized lines answer 409 `ITEM_NOT_PERSONALIZED`. Invalid values
  return 400 validation details.
- `PATCH /api/manager/orders/[orderId]/items/[itemId]/personalization-status`
  with `{ status: "accepted" | "rejected" }` records the manager's decision on a
  personalized line of a pending order. `accepted` keeps the line's current
  extra charge (which may be 0). `rejected` resets `extra_charges` to `0` and
  recalculates the order so a rejected personalization is never charged. It has
  the same order/item guards as the extra-charge route.
- All four item calls lock the order row, refuse a non-pending order with 409
  `ORDER_NOT_PENDING`, and recalculate through the shared helper
  `recalculateOrderTotals()` (`src/utils/Order/orderRecalculate.util.ts`):
  `items_sub_total = SUM(oi.total)` (goods only),
  `extra_charges = SUM(oi.extra_charges)`,
  `total_before_fee = items_sub_total + delivery_charges - discount + extra_charges`,
  `razorpay_fee = calculateRazorpayFee(total_before_fee)`, and
  `grand_total_fee_included = total_before_fee + razorpay_fee`.
  `delivery_charges` is the highest live variant delivery charge among the
  remaining lines. When the order has a reserved coupon redemption, the frozen
  snapshot rule is re-applied to the new amounts: `minSubtotal` (and other
  amount conditions) are re-checked, user-history rules such as `newUserOnly`
  are skipped, and if a condition fails or the discount becomes zero the
  redemption is released and the discount removed. `orders.discount`,
  `razorpay_fee` and the totals are rewritten accordingly, and the updated
  summary (including `invoice.extraCharges` and the coupon invoice fields) is
  returned so the card and its invoice popup change at once. See
  `README_DISCOUNTS.md`.
- **Personalization decision UI:** on a personalized line of a pending order,
  the personalization card carries three action buttons on the right: a tick,
  a cross and a rupee icon (tick and cross sit to the left of the rupee icon).
  The tick calls the status route with `accepted`; the cross calls it with
  `rejected` (which also clears the extra charge and recalculates totals). The
  current state is highlighted and shown as a badge on the card; the same badge
  appears on the shopper order card and the read-only cancellation-refund card.
  New order items start as `pending`. Entering an amount above `0` in the
  rupee modal automatically accepts the personalization; entering `0` removes
  the charge everywhere (green line, invoice popup row, PDF row, admin payments
  row) and returns the status to `pending`. The action buttons are hidden on
  non-pending orders, non-personalized lines and the cancellation-refund page.
- Removing the last line deletes the whole order completely (`orders` and its
  cascaded rows); any reserved coupon redemption is released first (reason
  "Order deleted by manager"), the endpoint answers `{ ok: true, orderDeleted:
  true }` and the card leaves the list.
- Each change writes an `UPDATE` audit row on the order; deleting the order
  writes a `DELETE` audit row.
- A removed or switched-off product line can still be edited or removed while
  the order is pending, because the edit only uses the stored price and totals.

## Cancellation requests

The live order status decides who can cancel, and
`POST /api/user/orders/[orderId]/cancel` re-reads `orders.order_status` from the
database on every call. Only a `pending` unpaid order can be cancelled directly:
the card shows **Cancel order**, which sends `action: "cancel"`; the order
becomes `cancelled`, its payment lock is cleared, active payment rows become
`failed` (reason "Order cancelled by shopper"), and open requests become
`approved`. The route locks the order row with `FOR UPDATE` and refuses with
409 `PAYMENT_IN_PROGRESS` (`retryAfterMinutes` in the body, message saying to
try to cancel after that many minutes) while `orders.payment_lock_until` is in
the future.

Once the studio accepts the order (`accepted`, `crafting_in_progress`,
`slight_delay`, `almost_done`, `shipped`), that page stops showing **Cancel
order** and shows **Request cancellation**: the request sends
`action: "request"` with an optional reason, stores one
`order_cancel_requests` row as `pending`, and leaves the order untouched. A
paid order checks `users.upi_id` and asks for it first; an unpaid accepted order
skips that gate. If a shopper with a stale `pending` page tries to cancel
directly, the API refuses with 409 `ORDER_NOT_PENDING`, a message naming the
real status (for example "This order has already been accepted by the studio.
Please request a cancellation instead."), and the live `orderStatus` /
`paymentStatus`; the card refreshes from those fields and shows the error. The
direct-cancel `UPDATE` also repeats `order_status = 'pending'` so an order
accepted at the same moment is never cancelled. When `action` is omitted, a
pending order takes the direct path, a paid order takes the request path, and
any other order is refused as a direct-cancel attempt.

A card with a waiting request shows a white panel under the totals: the red
**Cancellation request** title, the reason in quotes and italic (or "No reason was
given."), the time the shopper asked, then **Approve** and **Reject**. Both answers
open the shared `ConfirmDialog` first and then send
`PATCH /api/manager/orders/[orderId]/cancel-request` with `{ decision }`.

- **Approve** on a paid order opens a second choice: **Refund the user**
  (`refund: true`) or **Cancel without refunding** (`refund: false`). An unpaid
  order skips that choice and asks for a plain approval, cancelling with
  `refund: false`; sending `refund: true` for an unpaid order answers 409
  `ORDER_NOT_PAID`. Either answer closes the order in one transaction as a
  manager-side cancellation: the request becomes `approved` with `decided_by`
  and `decided_at`, and `orders.order_status` becomes `rejected` with
  `cancelled_at` and `updated_at`. With refund, `orders.order_refunded` becomes
  `TRUE` and the order leaves the manager orders list for the cancellation
  refund page. Without refund, the card shows `rejected` at once and stays in
  the list. Approval is refused with 409 `PAYMENT_IN_PROGRESS`
  (`retryAfterMinutes`) while `orders.payment_lock_until` is in the future.
  Approval clears the payment lock and marks active `created`/`authorized`
  payment rows `failed` with reason "Order cancellation approved" in the same
  transaction; captured rows of a paid order stay captured. An unpaid order's
  reserved coupon redemption is released (reason "Order cancellation approved");
  a paid order's redemption stays `redeemed`. A shopper's direct cancel of a
  pending unpaid order releases the reserved redemption with reason "Order
  cancelled by shopper". The order row and
the pending request are read with `FOR UPDATE`, and the request update needs
one changed row that is still `pending`, so two decisions cannot both land.
- **Reject** closes only the request. The order keeps its status, the reason stays
  on the row, and the shopper sees a "studio declined" note instead of the button,
  so the same order cannot be asked about again.
- Every answer writes an audit row: `ORDER_CANCEL_APPROVED` or
  `ORDER_CANCEL_REJECTED`. A new request writes `ORDER_CANCEL_REQUESTED`, and a
  direct cancellation of a pending order writes `ORDER_CANCELLED` from
  `POST /api/user/orders/[orderId]/cancel`.
- Approve and Reject both send an in-app notification to the order's shopper
  (`cancel_request_approved` or `cancel_request_rejected`, link
  `/dashboard/orders`), inside a `try/catch` so a notification failure never
  fails the decision.
- An order with no waiting request answers 409 `NO_PENDING_REQUEST`, and an order
  that is already `delivered`, `cancelled`, or `rejected` answers 409
  `ORDER_FINISHED`.
- Both lists carry the newest request per order as `cancelRequest`, so one read of
  `/api/manager/orders` or `/api/user/orders` is enough to draw the panel.

## Cancellation refund page (`/manager/cancellation-refunds`)

The manager navbar link **Cancellation Refund** shows orders with
`orders.order_refunded = TRUE` using the same order card in refund mode:

- The order status row and the Change status button are hidden.
- The payment row becomes **Refund Status**: `Pending` until
  `orders.payment_status = 'refunded'`, then `Complete`.
- While pending, a **Refunded?** button calls
  `PATCH /api/manager/cancellation-refunds/[orderId]`, which sets
  `orders.payment_status = 'refunded'`, marks the captured payment row
  `refunded` and moves a redeemed coupon redemption to `refunded` (reason
  "Manual refund completed") in the same transaction. An order already refunded
  returns early without touching the ledger.
- The card shows the refund amount as `orders.total_before_fee` (the Razorpay
  fee is not refunded) and the shopper's saved `users.upi_id` with a copy button.
  Because `total_before_fee` includes `SUM(order_items.extra_charges)`, added
  personalization extra charges are included in the refund automatically.
- On both manager order pages, the invoice dialog has a **Show raw** button beside
  **Download invoice**. When a captured payment has `payments.raw_response`, the
  button toggles a pretty-printed JSON block below the buttons. Shopper order APIs
  do not include `rawResponse`, so this stays manager-only.
- The search box matches only the shopper's name, email or phone, with matching
  refunds first and the remaining refunds below a section divider.
- A shopper's paid cancellation request first checks `users.upi_id`. When it is
  missing, the orders page asks for the UPI ID and saves it with
  `POST /api/auth/profile/update-upi` before opening the cancellation request dialog.

## Marking an order paid offline (`Payment collected?`)

When an accepted order is still unpaid, the payment row on the card shows a
plain **Payment collected?** text button after the payment status (same style as
**Change**, manager orders page only — hidden on the cancellation refund page).
It is shown for an `accepted` order whose `payment_status` is `pending` or
`failed` (not `paid` or `refunded`).

Clicking it opens the shared `ConfirmDialog` with no header (no icon, no
title): a highlighted box with **Full invoice
amount** in large bold text (`grandTotalFeeIncluded`) and *"Please confirm that
you have collected this amount."*, with **Yes, I have collected** and **No**.
On yes the page sends `POST /api/manager/orders/[orderId]/mark-paid-offline`.

The route runs behind `requireManager()` and calls `applyOfflinePayment()`
(`src/utils/Payment/paymentState.util.ts`) in one short transaction with the
order row locked first:

- Refuses a refunded payment/order (`409 PAYMENT_REFUNDED`), an order that is
  not `accepted` (`409 ORDER_NOT_PAYABLE`), and a live `payment_lock_until`
  (`409 PAYMENT_IN_PROGRESS` with `retryAfterMinutes`). An already-paid order
  returns `200` with no new row.
- Inserts one `payments` row already `captured`: gateway `cash`, method `cash`,
  cash-prefixed ids from `generateULID("cash")` (`cash_...`) for
  `gateway_order_id` and `gateway_payment_id` in place of Razorpay ids, amount
  `grand_total_fee_included`, currency `INR`, `paid_at = now`, and a small
  offline JSON in `raw_response` (source, order number, staff id, time).
- Marks `orders.payment_status = 'paid'`, clears `payment_lock_until`, and
  marks stale active Razorpay rows `failed` (reason "Collected offline by
  manager"). No Razorpay call and no webhook take part.
- Writes one `PAYMENT_CAPTURED` audit row with `source: "offline"` and the
  collecting staff id. A reserved coupon redemption on the order becomes
  `redeemed` in the same transaction (reason "Offline payment collected").
- Queues the invoice job (`queueOrderInvoiceJob`) and runs one
  `JobQueueCheckJobs()` pass. The invoice snapshot reads the newest captured
  payment, so the PDF prints **Method: Cash** and **Reference: cash_...**.
  Invoice failures are logged and never fail the paid state.

On success the card updates at once to **Paid** with the paid time; errors stay
as a toast and the dialog stays open. The response carries `paymentStatus`,
`orderStatus`, `paidAt`, `paymentId`, `paymentReference` and `hasInvoice`.

## Notes

- The shopper's Pay Now flow lives on `/dashboard/orders`. Its Download Invoice
  button stays disabled until the order's invoice PDF exists (`hasInvoice`).
- Payment status only changes through payment flows: the online verify/webhook
  paths or the manager's **Collected offline** action above. It is not a
  general editable field here.

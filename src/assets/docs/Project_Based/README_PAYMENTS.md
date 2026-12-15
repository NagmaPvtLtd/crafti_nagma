# Orders, payments and transactions

This document owns the order money model, the Razorpay checkout flow, the
5-minute payment lock, and the admin transactions page. Manager order status
rules live in `README_MANAGER_ORDERS.md`.

## Money model (keep in sync)

- Order lines sum into `orders.subtotal` (goods only).
- Delivery is charged once per order: the highest variant delivery charge in the
  cart. `orders.discount` is currently `0`.
- `orders.total = subtotal + delivery_charges - discount`. This is the goods
  total **before** the Razorpay fee.
- `orders.razorpay_fee = calculateRazorpayFee(subtotal)`: **2% of the goods
  subtotal plus 18% GST on that fee**, rounded to 2 decimals.
- The fee is never calculated on `total` or on an amount that already includes
  the fee. That would create a recursive base.
- What the shopper pays is `total + razorpay_fee`. This is the amount sent to
  Razorpay in paise and stored in `payments.amount`.
- Order cards on `/dashboard/orders` and `/manager/orders` show the grand total
  `total + razorpay_fee` as **Total amount**.
- The shared order invoice popup (shopper and manager pages) lists Subtotal,
  Delivery, Discount, Razorpay fee (incl. GST), then **Total** with the grand
  total `total + razorpay_fee`. The fee row stays visible.

### Cart fee quote

`POST /api/user/checkout/razorpay-fee` is display-only and requires a signed-in
user.

- Body: `{ subtotal }` (goods subtotal only).
- Response: `{ ok: true, subtotal, razorpay_fee }`.
- The cart adds delivery to the goods total and then adds the quoted fee to show
  its Grand Total.
- `POST /api/user/orders` recalculates the fee from the order lines when the
  order is placed, so a changed client value never changes what is stored.

## Payment flow

| API | Behaviour |
| --- | --- |
| `POST /api/user/orders` | Places the active cart as an order after the profile gate. Stores `subtotal`, `delivery_charges`, `discount`, `razorpay_fee` (on subtotal) and `total` (before fee); order and payment statuses start as `pending`. |
| `GET /api/user/orders` | Shopper's orders, newest first, with items, shipping, cancellation request and `invoice` block. |
| `GET /api/manager/orders` | Every order for staff, same shape, behind `requireManager()`. |
| `POST /api/user/orders/[orderId]/pay` | Requires an `accepted`, unpaid order. Takes the 5-minute lock, creates a Razorpay order for `total + razorpay_fee`, and stores one `payments` row as `created`. |
| `POST /api/user/orders/[orderId]/verify` | Checkout success handler. Verifies the signature, fetches and captures the payment with Razorpay, checks amount/currency and marks `payments.captured` and `orders.payment_status = 'paid'`. Idempotent with the webhook. |
| `POST /api/user/orders/[orderId]/cancel-payment` | Called when Checkout closes. Marks matching `created`/`authorized` payments `failed` and clears the order lock when no active payment remains. Never changes a captured payment. Idempotent. |
| `POST /api/public/webhooks/razorpay` | Independent Razorpay confirmation for captured, failed and refund events. See `README_RAZORPAY_WEBHOOKS.md`. |

## 5-minute payment window

Two layers protect one order from two live checkouts:

1. **Server lock:** `orders.payment_lock_until` (migration
   `20261215164259375_order_payment_lock.sql`) plus an active payment row in
   `created`/`authorized` younger than 5 minutes. While either is live,
   `POST /api/user/orders/[orderId]/pay` rolls back and answers
   `409 PAYMENT_IN_PROGRESS` with `retryAfterMinutes` (minimum 1). Stale
   `created`/`authorized` rows are marked `failed` with reason
   "Payment session timed out" before a new attempt starts. Closing the tab
   leaves the lock, and it expires on its own.
2. **Razorpay Checkout timeout:** the checkout options in
   `OrdersClient.tsx` pass `timeout: 300` seconds. Razorpay closes Checkout
   itself after 5 minutes. The app does **not** run a client `setTimeout` timer
   or call `checkout.close()` on timeout. When Checkout closes,
   `modal.ondismiss` calls `cancel-payment` unless the payment handler already
   ran. Razorpay documents `timeout` as an integer in seconds.

## Admin transactions page (`/admin/payments`)

- Page: `src/app/[locale]/admin/payments/page.tsx` renders
  `src/app/(components)/Pages/Admin/AdminPaymentsClient.tsx`.
- API: `GET /api/admin/payments` in `src/app/api/admin/payments/route.ts`,
  guarded by `requireAdmin()` (admin and super_admin only; managers do not pass).
- The page always sends `status=captured`, so the visible list shows only
  captured payments. The API still accepts `status` values `all`, `captured`,
  `refunded`, `failed` and `pending` for direct callers.
- Search, paging and summary are in the API. `summary` is whole-table and ignores
  search/status:
  - `capturedAmount` sums `payments.amount` where status is `captured` or
    `refunded`.
  - `refundedAmount` sums `refund_amount` for refunded rows.
  - `netEarned = capturedAmount - refundedAmount`.
  - It also returns pending (`created`/`authorized`) and failed counts.
- Each payment row joins the order, buyer (`users` row with shipping fallback),
  payment/order statuses, Razorpay ids, method, refund/failure data, invoice
  breakdown, shipping snapshot and order line items.
- Payment cards show amount, status, order number, paid date, buyer name and
  contact, Razorpay payment and order ids, method, order payment status and order
  status. **View invoice** opens the full detail dialog.
- The detail dialog includes buyer, shipping address, payment details with the
  full payment record id, invoice breakdown, refund/failure info and items.
- Do not truncate data on this page. Long ids, emails and SKUs wrap with
  `break-all`/`break-words`; the payment record id and Razorpay ids are shown in
  full.
- The **Download invoice** button sits in the dialog header but stays disabled
  until the invoices table and invoice generation exist.
- The page and API use `query()`, never `execute()`.

## Order status guard

`PATCH /api/manager/orders/[orderId]` shares rules with the manager picker through
`src/utils/Order/orderStatusRules.util.ts`. Current rule: a paid order cannot move
back to `pending` (the picker disables the row and the API answers
`409 PAID_ORDER_CANNOT_BE_PENDING`). The full rule list and sync steps are in
`README_MANAGER_ORDERS.md`.

## Database rule

All database calls use `query()` (`conn.query` / `pool.query`), never `execute()`.
See `README_API_STRUCTURE.md` and `README_KEEP_IN_MIND_TIDB_DB.md`.

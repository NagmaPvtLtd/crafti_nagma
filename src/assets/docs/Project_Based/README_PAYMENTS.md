# Orders, payments and transactions

This document owns the order money model, the Razorpay checkout flow, the
payment window (300 s Checkout timeout plus a 30 s server lock buffer), and
the admin transactions page. Manager order status rules live in
`README_MANAGER_ORDERS.md`.

## Money model (keep in sync)

- Order lines sum into `orders.items_sub_total` (goods only: `price × quantity`).
- Each `order_items.extra_charges` is a one-time personalization extra charge on
  that line (never multiplied by quantity; default `0.00`).
- Delivery is charged once per order: the highest variant delivery charge in the
  cart. `orders.discount` = items discount + delivery discount (rupees). A fee
  coupon leaves `orders.discount = 0` and reduces `orders.razorpay_fee` (net
  fee). Discount calculation is integer paise; see `README_DISCOUNTS.md`.
- `orders.total_before_fee = items_sub_total + delivery_charges - discount + SUM(order_items.extra_charges)`.
  This is the order total **before** the Razorpay fee.
- `orders.razorpay_fee = calculateRazorpayFee(total_before_fee)`: **2% of the
  pre-fee order total plus 18% GST on that fee**, rounded to 2 decimals. This
  base is the same for order placement, manager item edits, the extra-charge
  endpoint and the cart fee quote. With a fees coupon the stored fee is the net
  fee; the gross fee is `razorpayFeeGrossPaise` in the pricing breakdown.
- The fee is never calculated on `grand_total_fee_included` or on an amount that
  already includes the fee. That would create a recursive base.
- `orders.grand_total_fee_included = total_before_fee + razorpay_fee`. This is
  what the shopper pays, the amount sent to Razorpay in paise and stored in
  `payments.amount`.
- Order cards on `/dashboard/orders` and `/manager/orders` show
  `grand_total_fee_included` as **Total amount**.
- The shared order invoice popup (shopper and manager pages) lists Subtotal,
  Delivery, Discount, **Extra Charges (Personalization)** (only when the order's
  total extra charges are greater than 0), Razorpay fee (incl. GST), then
  **Total** with `grand_total_fee_included`. The fee row stays visible. Orders
  with a coupon carry `discountCode`, `discountAppliesTo` and `discountAmount`
  on the invoice: the Discount row shows the coupon code and `-₹…`, and a
  delivery or fee coupon strikes through that row's gross amount with **Free**
  when the component becomes zero.

### Cart totals and fee quote

`CartClient` no longer computes totals on the client: every cart response carries
the server `pricing` breakdown in paise (from `applyDiscount()`), and the summary
renders it directly. `POST /api/user/checkout/razorpay-fee` stays for
compatibility and requires a signed-in user.

- Body: `{ totalBeforeFee }` (goods subtotal + delivery charges).
- Response: `{ ok: true, totalBeforeFee, razorpay_fee }`.
- `POST /api/user/orders` recalculates everything from the placed order totals
  with integer paise math, so a changed client value never changes what is
  stored.

## Payment flow

| API | Behaviour |
| --- | --- |
| `POST /api/user/orders` | Places the active cart as an order after the profile gate. Locks the cart row, reads `carts.discount_id`, reserves a coupon redemption inside the order transaction and stores the discounted `items_sub_total`, `delivery_charges`, `discount`, `razorpay_fee`, `total_before_fee`, `grand_total_fee_included` plus each line's `personalization_data`. When a stored coupon is invalid or `backend:discount` is OFF it clears the cart coupon and answers 409 `DISCOUNT_UNAVAILABLE` with `reason`, `message` and `discountCode`. Order and payment statuses start as `pending`. |
| `DELETE /api/user/orders/[orderId]/discount` | Shopper removes the coupon from an unpaid `pending` order only: releases the reserved redemption (reason "Coupon removed by shopper") and recalculates totals without a discount. Answers the updated `itemsSubTotal`, `totalBeforeFee`, `grandTotalFeeIncluded` and `invoice`. An `accepted` order returns 409 `ORDER_NOT_EDITABLE` with "Coupon can only be removed while the order is pending". |
| `GET /api/user/orders` | Shopper's orders, newest first, with items, shipping, cancellation request and `invoice` block. |
| `GET /api/manager/orders` | Every order for staff, same shape, behind `requireManager()`. |
| `POST /api/user/orders/[orderId]/pay` | Requires an `accepted`, unpaid order. Runs in two short transactions with the Razorpay call in between (no DB transaction or row lock is held during the HTTP call). **Phase A (reserve):** locks the order row, checks the reserved coupon's `usage_limit` / `per_user_limit` against `redeemed` redemptions (returns 409 `DISCOUNT_UNAVAILABLE` with `reason`, before reserving payment, when the limit is reached), refuses while the lock is live, voids stale active rows, generates a new payment id (`generateULID("pay")`), sets `payment_lock_until` to the payment lock deadline (330 s: 300 s Checkout timeout + 30 s buffer) and inserts one `payments` row as `created` with `gateway_order_id = NULL`. **Razorpay call:** `POST /orders` for `grand_total_fee_included` with `receipt = paymentId` (unique per attempt, 30 ASCII chars) and notes `orderId`/`orderNumber`/`userId`/`paymentId`. **Phase B (finalize):** locks the order and payment rows again, checks the row is still `created`, the order is still `accepted` and unpaid, and the lock still equals the reservation value; then writes `gateway_order_id`, refreshes the payment lock deadline and moves `payment_status` from `failed` to `pending`. On Razorpay failure, timeout, mismatch, or a cancelled/closed/superseded attempt, the row is marked `failed`, the lock is cleared only when this attempt still owns it, the orphan Razorpay order is logged with `orderId`/`orderNumber`/`paymentId`/`razorpayOrderId`, and the API answers `502 RAZORPAY_ERROR` or `409`. |
| `POST /api/user/orders/[orderId]/verify` | Checkout success handler. Verifies the signature, fetches and captures the payment with Razorpay, checks amount/currency and marks `payments.captured` and `orders.payment_status = 'paid'`. `applyCapturedPayment()` also marks a reserved coupon redemption `redeemed` in the same transaction (reason "Payment verified" or "Payment captured by webhook"). Before any Razorpay call it refuses a refunded payment/order (`409 PAYMENT_REFUNDED`) and an unpaid order that is not `accepted` (`409 ORDER_NOT_PAYABLE`). Ensures the invoice job exists with `queueOrderInvoiceJob()` (also on the early idempotent return) and runs one `JobQueueCheckJobs()` pass. Idempotent with the webhook. A second captured payment for an already-paid order is recorded on its own row and audited as `PAYMENT_DUPLICATE_CAPTURED` for manual refund; verify returns the normal 200 paid response and skips the invoice job. |
| `POST /api/user/orders/[orderId]/cancel-payment` | Called when Checkout closes. Marks matching `created`/`authorized` payments `failed`, and marks the remaining active rows `failed` (reason "Payment session timed out") only when the order payment lock has expired. Clears the order lock and moves `orders.payment_status` from `pending` to `failed` when no active payment remains. Never changes a captured payment. Idempotent. |
| `POST /api/public/webhooks/razorpay` | Independent Razorpay confirmation for captured and failed events. On capture it also calls `queueOrderInvoiceJob()`, so the invoice job is queued even when the webhook wins the race with verify. Refund events are ignored; refunds are manual UPI refunds. See `README_RAZORPAY_WEBHOOKS.md`. |
| `POST /api/manager/orders/[orderId]/mark-paid-offline` | Manager-only offline collection (UPI transfer to the manager); `applyOfflinePayment()` also marks a reserved coupon redemption `redeemed` (reason "Offline payment collected"). Behind `requireManager()`. Calls `applyOfflinePayment()` in one transaction with the order row locked first: refuses refunded orders/payments, unpaid orders that are not `accepted`, and a live `payment_lock_until` (`409 PAYMENT_IN_PROGRESS`); an already-paid order returns `200` with no new row. Inserts one `payments` row already `captured` with gateway `cash`, method `cash`, `gateway_order_id`/`gateway_payment_id` from `generateULID("cash")` (`cash_...`), amount `grand_total_fee_included`, currency `INR` and `paid_at = now`; marks `orders.payment_status = 'paid'`, clears the lock and voids stale active Razorpay rows (reason "Collected offline by manager"); writes one `PAYMENT_CAPTURED` audit row with `source: "offline"`. Then queues the invoice job and runs one `JobQueueCheckJobs()` pass. No Razorpay call and no webhook. The invoice prints **Method: Cash** and **Reference: cash_...**. See `README_MANAGER_ORDERS.md`. |

## Capture state guard

`applyCapturedPayment()` (`src/utils/Payment/paymentState.util.ts`) guards the
paid state:

- A refunded payment (`payments.status = 'refunded'`) or a refunded order
  (`orders.payment_status = 'refunded'`) is never revived. A late capture does
  no writes, writes no audit row and returns `ignored: true, reason: "refunded"`.
- An unpaid order can only be paid while `orders.order_status = 'accepted'`.
  A `pending`, `cancelled` or `rejected` unpaid order is not marked paid: no row
  changes, no audit row, returns `ignored: true, reason: "order_not_payable"`
  and logs a warning with the order status, gateway order id and gateway
  payment id.
- Amount must match the stored amount in paise. Currency is required
  (`ApplyCapturedInput.currency` is a required string): a missing, empty or
  mismatched currency is rejected with `handled: false`, no writes and no audit
  row. The webhook checks for a non-empty currency and a positive integer
  amount before it calls the helper.
- An already-paid order stays idempotent at any order status (including
  `rejected` with `order_refunded = true` waiting for its manual refund): a
  repeated capture for the same already-captured payment changes nothing and
  writes no second audit row.
- A second captured payment for a DIFFERENT payment row of that order is a
  duplicate. The row is stored as `captured` with its gateway ids, method and
  raw response, the order row is left alone, no second invoice job is queued,
  one structured error log is written with both payment ids and gateway ids,
  and one `PAYMENT_DUPLICATE_CAPTURED` audit row is written (once, not on
  repeats). Refunds stay manual: the order is not marked refunded and the
  cancellation refund flow is not touched. `verify` still returns the normal
  `200` paid response (no shopper UI change) and skips the invoice job; the
  webhook logs it and returns `200`. There is no unique index on
  `gateway_order_id` or `gateway_payment_id`.

`POST /verify` applies the same rules before doing Razorpay work (`409
PAYMENT_REFUNDED`, `409 ORDER_NOT_PAYABLE`). The Razorpay webhook logs an
ignored capture and still answers `200` (so Razorpay stops retrying), with no
invoice job queued.

### Closing an order voids in-flight payments

- Manager cancellation approval (`PATCH /api/manager/orders/[orderId]/cancel-request`)
  and manager direct status `PATCH` to `rejected` lock the order row with
  `FOR UPDATE` in one transaction, set the closed status, clear
  `payment_lock_until` and mark active (`created`/`authorized`) Razorpay payment
  rows `failed` (`voidActivePayments`, reasons "Order cancellation approved" and
  "Order rejected"). Captured/refunded rows stay as they are.
- The same approval and rejection are refused with `409 PAYMENT_IN_PROGRESS`
  (`retryAfterMinutes`) while `orders.payment_lock_until` is in the future. The
  shopper direct cancel (`POST /api/user/orders/[orderId]/cancel`) locks the
  order row and refuses the same way while the lock is live. Messages say to
  try again after the returned minutes.
- A manager move from `accepted` back to `pending` (unpaid orders only; a paid
  order is refused by `PAID_ORDER_CANNOT_BE_PENDING`) clears the lock and voids
  active attempts too, reason "Order moved back to pending".
- The shopper direct cancel marks active rows `failed` with reason "Order
  cancelled by shopper". Audit metadata carries `voidedPayments`.
- A late capture that still arrives after any close is ignored by the capture
  guard above and logged.

## Razorpay request timeout

`razorpayRequest()` in `src/utils/Payment/razorpay.util.ts` bounds every call
with a timeout: `RAZORPAY_REQUEST_TIMEOUT_MS` if set, else 15 seconds
(`DEFAULT_RAZORPAY_REQUEST_TIMEOUT_MS`). A timeout or network failure throws
`RazorpayApiError` (status 504 for a timeout, 502 for a network failure), so
`POST /pay` and `POST /verify` answer `502 RAZORPAY_ERROR` instead of
`500 SERVER_ERROR`. The timeout is far below the 330-second payment lock
(300 s Checkout timeout + 30 s buffer), so one call ends long before the lock
expires.

Orphan Razorpay orders (created but never handed out as checkout config) are
not reconciled or refunded automatically. They are logged with structured
identifiers (`orderId`, `orderNumber`, `paymentId`, `receipt`,
`razorpayOrderId`, `stage`) and in Razorpay notes (`paymentId`) for manual
lookup in the Razorpay dashboard.

## Payment window: Checkout timeout plus server lock buffer

`paymentLock.util.ts` defines one shared pair of timers so the server lock can
never be shorter than Checkout:

- `RAZORPAY_CHECKOUT_TIMEOUT_SECONDS = 300` — the `timeout` passed to Razorpay
  Checkout.
- `PAYMENT_LOCK_BUFFER_SECONDS = 30` — extra server time after Checkout closes.
- `PAYMENT_LOCK_SECONDS = 330`, `PAYMENT_LOCK_MINUTES = 5.5`,
  `PAYMENT_LOCK_MS = 330000` — the server lock derived from them.

The window protects one order from two live checkouts:

1. **Server lock:** `orders.payment_lock_until` (migration
   `20261215164259375_order_payment_lock.sql`) is the single source of truth.
   While it is in the future, `POST /api/user/orders/[orderId]/pay` rolls back
   and answers `409 PAYMENT_IN_PROGRESS` with `retryAfterMinutes` (minimum 1,
   rounded up). Phase A reserves the lock for the full lock deadline, and
   Phase B refreshes it to `now + 330 s` after the Razorpay order is created,
   so the lock ends 30 seconds after the 300 s Checkout timeout. When the lock
   is free, every `created`/`authorized` row for the order is marked `failed`
   with reason "Payment session timed out" before a new attempt starts. Closing
   the tab leaves the lock, and it expires on its own.
   `cancel-payment` always marks the given `razorpayOrderId` failed, and marks
   the remaining active rows failed only when `orders.payment_lock_until` is
   `NULL` or in the past; a live lock leaves other active attempts alone. It
   clears the lock only when no active payment remains.
2. **Razorpay Checkout timeout:** `OrdersClient.tsx` passes
   `timeout: RAZORPAY_CHECKOUT_TIMEOUT_SECONDS` (300 seconds, re-exported by
   `razorpayCheckout.util.ts`), so Razorpay closes Checkout before the server
   lock expires. The app does **not** run a client `setTimeout` timer or call
   `checkout.close()` on timeout. When Checkout closes, `modal.ondismiss` calls
   `cancel-payment` unless the server already confirmed the payment as paid. A
   failed `/verify` resets that confirmed flag and calls `cancel-payment` for
   its own `razorpayOrderId` (the endpoint is idempotent), so the lock is
   cleared even when `ondismiss` ran while verify was in flight and the shopper
   can try Pay Now again without waiting for the lock to expire (5.5 minutes).
   The `payment.failed` event only shows a toast: `paying` stays true (Pay Now
   stays busy) while Checkout is still open for another try, until `ondismiss`
   or a confirmed verify ends the session. Razorpay documents `timeout` as an
   integer in seconds.

After a successful verify on `/dashboard/orders`, `OrdersClient.tsx` shows the
success toast (`dashboard.orders.paymentSuccess`) and reloads the page after
1.2 seconds, so the order card, payment state and invoice button match the
server.

## Invoice PDF

A paid order gets one immutable invoice PDF. The flow:

1. `queueOrderInvoiceJob(pool, orderId)`
   (`src/utils/Invoice/invoiceQueue.util.ts`) is called by both the verify route
   and the Razorpay webhook after the order is paid. It skips when the order
   already has an invoice row or a pending/processing invoice job, otherwise
   calls `buildOrderInvoiceSnapshot(pool, orderId)`
   (`src/utils/Invoice/invoiceSnapshot.util.ts`) to freeze the order, buyer,
   shipping, latest captured payment, order lines, money breakdown and company
   details into `OrderInvoiceSnapshot`.
2. It inserts a `create_user_order_invoice` job with that snapshot; verify then
   runs one `JobQueueCheckJobs()` pass. A queue failure is logged and never
   fails the verified payment.
3. `JobQueue.runCreateUserOrderInvoice()` checks that the order has no invoice
   yet (so a retry never uploads a second copy), builds the PDF with
   `buildInvoicePdf()` (`src/utils/Invoice/invoicePdf.util.ts`), uploads it
   privately to ImageKit under `invoices/<orderId>` and records it in
   `imagekit_files` as `entity_type = 'order'`,
   `file_purpose = 'order_invoice_pdf'`, `entity_id = orderId`.
4. `GET /api/user/orders/[orderId]/invoice` serves the shopper's own invoice;
   `GET /api/manager/orders/[orderId]/invoice` serves any order for staff. Both
   read the stored file through `buildInvoicePdfForOrder()`.
5. `POST /api/manager/orders/[orderId]/invoice/refresh` (manager-only) regenerates
   a paid order's invoice: it deletes any stored `order_invoice_pdf` ImageKit
   file and `imagekit_files` row, clears pending/processing invoice jobs for
   that order, queues a fresh job with a new snapshot, and runs one
   `JobQueueCheckJobs()` pass. If no invoice existed, deletion is skipped and a
   fresh invoice is generated. Staff have an icon-only refresh button beside
   the download button in the manager orders and admin payments invoice dialogs.

PDF layout:

- White header with the store logo, "Crafti Nagma" and the line "Stitch by
  stitch, made just for you.". On the right: "PAYMENT INVOICE", Order ID and
  invoice date.
- Three-column info band: "SHIPPED / BILLED TO", "PAYMENT DETAILS" and
  "ORDER SUMMARY". The summary lists subtotal, delivery charges, discount,
  "Extra charges (personalization)" (only when the total is greater than 0),
  Razorpay fee (incl. GST) and bold "Total paid". Old snapshots without the
  field are treated as 0.
- Item table: version name as the title with "Product ID: <sku>" below it,
  wrapped to fit the column. Personalization text and date are not printed in
  the PDF; only the money row shows extra charges.
- Footer: "Thank you for supporting handmade crafts.",
  `www.craftinagma.com | +91 82991 33912`, and the page number.
- Dates are stored in UTC as plain `YYYY-MM-DD HH:MM:SS` text; the PDF reads
  them as UTC and prints them in India time (IST) with the " IST" suffix.
- Long orders flow onto new pages row by row; totals move to a new page when
  they do not fit.

An offline payment recorded by a manager (`POST /api/manager/orders/[orderId]/mark-paid-offline`)
stores a captured `payments` row with `gateway = 'cash'`, `method = 'cash'`
and `cash_...` gateway ids instead of Razorpay ids. The invoice snapshot reads
that newest captured row, so the PDF prints **Method: Cash** and
**Reference: cash_...**.

Invoices already stored in ImageKit keep the layout used when they were built;
new jobs use the current layout. `InvoiceCompany.whatsapp` falls back to
`+91 82991 33912` for older snapshots without the field.

## Admin transactions page (`/admin/payments`)

- Page: `src/app/[locale]/admin/payments/page.tsx` renders
  `src/app/(components)/Pages/Admin/AdminPaymentsClient.tsx`.
- API: `GET /api/admin/payments` in `src/app/api/admin/payments/route.ts`,
  guarded by `requireAdmin()` (admin and super_admin only; managers do not pass).
- The page always sends `status=captured_refunded`, so the visible list shows
  captured and refunded payments. The API also accepts `status` values `all`,
  `captured`, `refunded`, `failed`, `pending` and `captured_refunded` for direct
  callers.
- Search, paging and summary are in the API. `summary` is whole-table and ignores
  search/status:
  - `capturedAmount` sums `payments.amount` where status is `captured` or
    `refunded`.
  - `refundedAmount` sums `orders.total_before_fee` for refunded rows (the
    Razorpay fee is excluded; personalization extra charges are included because
    they are part of `total_before_fee`).
  - `netEarned = capturedAmount - refundedAmount`.
  - It also returns pending (`created`/`authorized`) and failed counts.
- Each payment row joins the order, buyer (`users` row with shipping fallback),
  payment/order statuses, Razorpay ids, method, refund/failure data, invoice
  breakdown (including `extraCharges`, summed from `order_items.extra_charges`),
  shipping snapshot and order line items. The invoice dialog shows the extra
  charges row only when the total is greater than 0.
- Payment cards show amount, status, order number, paid date, buyer name and
  contact, Razorpay payment and order ids, method, order payment status and order
  status. **View invoice** opens the full detail dialog.
- The detail dialog includes buyer, shipping address, payment details with the
  full payment record id, invoice breakdown, refund/failure info and items.
- Do not truncate data on this page. Long ids, emails and SKUs wrap with
  `break-all`/`break-words`; the payment record id and Razorpay ids are shown in
  full.
- The **Download invoice** button sits in the dialog header and downloads the
  stored PDF through `/api/manager/orders/[orderId]/invoice` when the payment
  has an issued invoice.
- The page and API use `query()`, never `execute()`.

## Order status guard

`PATCH /api/manager/orders/[orderId]` shares rules with the manager picker through
`src/utils/Order/orderStatusRules.util.ts`: a shopper-cancelled order is locked,
managers set `rejected` instead of `cancelled`, a paid order cannot move back to
`pending`, and an unpaid order can only be set to `pending`, `accepted` or
`rejected`. The full rule list and sync steps are in
`README_MANAGER_ORDERS.md`.

## Database rule

All database calls use `query()` (`conn.query` / `pool.query`), never `execute()`.
See `README_API_STRUCTURE.md` and `README_KEEP_IN_MIND_TIDB_DB.md`.

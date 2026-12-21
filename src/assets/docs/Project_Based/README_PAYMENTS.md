# Orders, payments and transactions

This document owns the order money model, the Razorpay checkout flow, the
5-minute payment lock, and the admin transactions page. Manager order status
rules live in `README_MANAGER_ORDERS.md`.

## Money model (keep in sync)

- Order lines sum into `orders.items_sub_total` (goods only: `price × quantity`).
- Each `order_items.extra_charges` is a one-time personalization extra charge on
  that line (never multiplied by quantity; default `0.00`).
- Delivery is charged once per order: the highest variant delivery charge in the
  cart. `orders.discount` is currently `0`.
- `orders.total_before_fee = items_sub_total + delivery_charges - discount + SUM(order_items.extra_charges)`.
  This is the order total **before** the Razorpay fee.
- `orders.razorpay_fee = calculateRazorpayFee(total_before_fee)`: **2% of the
  pre-fee order total plus 18% GST on that fee**, rounded to 2 decimals. This
  base is the same for order placement, manager item edits, the extra-charge
  endpoint and the cart fee quote.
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
  **Total** with `grand_total_fee_included`. The fee row stays visible.

### Cart fee quote

`POST /api/user/checkout/razorpay-fee` is display-only and requires a signed-in
user.

- Body: `{ totalBeforeFee }` (goods subtotal + delivery charges).
- Response: `{ ok: true, totalBeforeFee, razorpay_fee }`.
- The cart sends `goodsTotal = subtotal + deliveryCharges`, receives the fee on
  that pre-fee total, and adds it to show its Grand Total.
- `POST /api/user/orders` recalculates the fee from the placed order totals when
  the order is placed, so a changed client value never changes what is stored.

## Payment flow

| API | Behaviour |
| --- | --- |
| `POST /api/user/orders` | Places the active cart as an order after the profile gate. Stores `items_sub_total`, `delivery_charges`, `discount`, `razorpay_fee` (on `total_before_fee`), `total_before_fee`, `grand_total_fee_included` and each line's `personalization_data` (validated against the variant's current settings); extra charges start at 0. Order and payment statuses start as `pending`. |
| `GET /api/user/orders` | Shopper's orders, newest first, with items, shipping, cancellation request and `invoice` block. |
| `GET /api/manager/orders` | Every order for staff, same shape, behind `requireManager()`. |
| `POST /api/user/orders/[orderId]/pay` | Requires an `accepted`, unpaid order. Takes the 5-minute lock, creates a Razorpay order for `grand_total_fee_included`, and stores one `payments` row as `created`. |
| `POST /api/user/orders/[orderId]/verify` | Checkout success handler. Verifies the signature, fetches and captures the payment with Razorpay, checks amount/currency and marks `payments.captured` and `orders.payment_status = 'paid'`. Ensures the invoice job exists with `queueOrderInvoiceJob()` (also on the early idempotent return) and runs one `JobQueueCheckJobs()` pass. Idempotent with the webhook. |
| `POST /api/user/orders/[orderId]/cancel-payment` | Called when Checkout closes. Marks matching `created`/`authorized` payments `failed`, marks expired active rows `failed`, clears the order lock, and moves `orders.payment_status` from `pending` to `failed` when no active payment remains. Never changes a captured payment. Idempotent. |
| `POST /api/public/webhooks/razorpay` | Independent Razorpay confirmation for captured and failed events. On capture it also calls `queueOrderInvoiceJob()`, so the invoice job is queued even when the webhook wins the race with verify. Refund events are ignored; refunds are manual UPI refunds. See `README_RAZORPAY_WEBHOOKS.md`. |

## 5-minute payment window

One 5-minute window (`paymentLock.util.ts`: `PAYMENT_LOCK_MINUTES = 5`,
`PAYMENT_LOCK_SECONDS = 300`, `PAYMENT_LOCK_MS = 300000`) protects one order
from two live checkouts:

1. **Server lock:** `orders.payment_lock_until` (migration
   `20261215164259375_order_payment_lock.sql`) is the single source of truth.
   While it is in the future, `POST /api/user/orders/[orderId]/pay` rolls back
   and answers `409 PAYMENT_IN_PROGRESS` with `retryAfterMinutes` (minimum 1).
   When the lock is free, every `created`/`authorized` row for the order is
   marked `failed` with reason "Payment session timed out" before a new attempt
   starts. Closing the tab leaves the lock, and it expires on its own.
   `cancel-payment` clears expired active rows before it counts remaining
   active rows, so a stale row does not keep the lock alive. The lock is
   cleared only when no active payment remains.
2. **Razorpay Checkout timeout:** `OrdersClient.tsx` passes
   `timeout: 300` seconds through `RAZORPAY_CHECKOUT_TIMEOUT_SECONDS`, which is
   `PAYMENT_LOCK_SECONDS`. Razorpay closes Checkout itself after 5 minutes. The
   app does **not** run a client `setTimeout` timer or call `checkout.close()`
   on timeout. When Checkout closes, `modal.ondismiss` calls `cancel-payment`
   unless the payment handler already ran. Razorpay documents `timeout` as an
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

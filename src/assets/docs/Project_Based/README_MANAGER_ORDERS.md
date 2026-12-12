# Manager Orders (`/manager/orders`)

Staff queue for every order in the store. It reuses the shopper order cards from
`/dashboard/orders`, so a manager sees the same photo, shipping block, status,
payment and line items that the customer sees. The old `/admin/orders` placeholder
page was removed; the navbar's **Enquiries / Orders** link now opens this page.

## Files

| File                                                        | Purpose                                                                                 |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `src/app/[locale]/manager/orders/page.tsx`                   | Route shell and page metadata                                                           |
| `src/app/(components)/Pages/Manager/ManagerOrdersClient.tsx` | The list UI: page header, refresh, loading, error, empty state and one card per order   |
| `src/app/api/manager/orders/route.ts`                        | `GET` — every order with its lines, behind `requireManager()`                           |
| `src/app/api/manager/orders/[orderId]/route.ts`              | `PATCH` — change one order's status, behind `requireManager()`                          |
| `src/app/api/manager/orders/[orderId]/cancel-request/route.ts` | `PATCH` — approve or reject the shopper's cancellation request, behind `requireManager()` |
| `src/app/api/user/orders/[orderId]/cancel/route.ts`          | `POST` — the shopper cancels a `pending` order directly, or asks to cancel a started one  |
| `src/utils/Order/orders.util.ts`                             | `loadStoreOrders(conn)` — the same loader as `loadUserOrders`, without the user filter  |
| `src/i18n/messages/en.json`, `hi.json`                       | `manager.orders` copy; the card labels stay in `dashboard.orders`                       |

## Access

`/manager/*` and `/admin/*` pages admit manager and above, and the API uses
`requireManager()`. A manager, admin and super admin can all open the queue;
a customer gets a redirect to sign in.

## What the page shows

- Newest order first.
- The customer's order number and placed-at time.
- Ship-to name, full address and phone, taken from the order's shipping snapshot.
- Order status (coloured text), payment status and total.
- The order lines: photo, product and version name, SKU, quantity, unit price and
  line total. A live product links to its product page; a deleted or switched-off
  one stays plain and shows why.
- The status picture sits top-right as a watermark, the same as the shopper page.
- Refresh button, loading state, error state with retry, and an empty state.

## Changing the status

Next to **Order status** on each card there is a small **Change** button. It opens
an **Enter**-style picker: every status top to bottom, each with its lifecycle
picture on the right. The current status is marked **Current**. Tap a status card
and the page sends `PATCH /api/manager/orders/[orderId]` with
`{ orderStatus }`. On success the card shows the new status at once and the modal
closes; on failure the modal stays open with the error and the card does not
change.

The route fills the milestone timestamps the first time they are reached:
`shipped_at`, `delivered_at` and `cancelled_at`. It writes `updated_at` and an
`ORDER_STATUS_CHANGED` entry in `audit_logs`. A move to `cancelled` also answers
any open cancellation request for that order: the request becomes `approved`, so
the shopper stops seeing "waiting for the studio" on a closed order.

## Cancellation requests

A shopper cancels a `pending` order themselves from `/dashboard/orders`. Once the
studio has the order in hand (`accepted`, `crafting_in_progress`, `slight_delay`,
`almost_done`, `shipped`) that page shows **Request cancellation** instead: the
request opens a dialog for an optional reason, stores one `order_cancel_requests`
row as `pending` through `POST /api/user/orders/[orderId]/cancel`, and
leaves the order untouched.

A card with a waiting request shows a white panel under the totals: the red
**Cancellation request** title, the reason in quotes and italic (or "No reason was
given."), the time the shopper asked, then **Approve** and **Reject**. Both answers
open the shared `ConfirmDialog` first and then send
`PATCH /api/manager/orders/[orderId]/cancel-request` with `{ decision }`.

- **Approve** cancels the order in one transaction: the request becomes `approved`
  with `decided_by` and `decided_at`, and `orders.order_status` becomes `cancelled`
  with `cancelled_at` and `updated_at`. The card shows the new status at once.
- **Reject** closes only the request. The order keeps its status, the reason stays
  on the row, and the shopper sees a "studio declined" note instead of the button,
  so the same order cannot be asked about again.
- Every answer writes an audit row: `ORDER_CANCEL_APPROVED` or
  `ORDER_CANCEL_REJECTED`. A new request writes `ORDER_CANCEL_REQUESTED`, and a
  direct cancellation of a `pending` order writes `ORDER_CANCELLED` from
  `POST /api/user/orders/[orderId]/cancel`.
- An order with no waiting request answers 409 `NO_PENDING_REQUEST`, and an order
  that is already `delivered` or `cancelled` answers 409 `ORDER_FINISHED`.
- Both lists carry the newest request per order as `cancelRequest`, so one read of
  `/api/manager/orders` or `/api/user/orders` is enough to draw the panel.

## Notes

- No Pay Now or Download Invoice buttons: those belong to the shopper and are
  still disabled there until a payment gateway and an invoices table exist.
- Payment status is not editable here yet; only the order status is.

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
`ORDER_STATUS_CHANGED` entry in `audit_logs`.

## Notes

- No Pay Now or Download Invoice buttons: those belong to the shopper and are
  still disabled there until a payment gateway and an invoices table exist.
- Payment status is not editable here yet; only the order status is.

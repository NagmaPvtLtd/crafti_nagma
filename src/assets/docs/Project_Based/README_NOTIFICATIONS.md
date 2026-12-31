# In-app notifications

The store sends in-app notifications to signed-in users. They appear in the
navbar bell, show an unread badge, and open a list of the latest rows. No
email or push message is sent.

## Files

| File | Purpose |
| --- | --- |
| `src/lib/Database/Migrations/20261217153048109_notifications.sql` | Creates `notifications` with `user_id`, `type`, `title`, `body`, `link`, `metadata`, `read_at` and `created_at`, plus indexes on `(user_id, created_at)` and `(user_id, read_at)` |
| `src/types/Notification/notification.types.ts` | `NotificationType`, `NotificationView`, `NotificationsResponse` |
| `src/services/Notification.service.ts` | `NotificationService`: `create()`, `listForUser()`, `getUnreadCount()`, `markRead()`, `markAllRead()` |
| `src/app/api/user/notifications/route.ts` | `GET` latest rows + unread count; `PATCH` mark one row or all rows read |
| `src/app/(components)/Navbar/NotificationBell.tsx` | Bell button, unread badge, desktop popup, mobile full-screen panel |
| `src/i18n/messages/en.json`, `hi.json` | `notifications.*` keys, including `notifications.close` |

## Who receives what

Every notification is written through `notificationService.create()`. The
caller passes `audience`:

- `{ userId }` reaches one exact account.
- `{ role, onlyRole? }` reaches active accounts with that role and every role
  above it by rank (`customer` < `manager` < `admin` < `super_admin`). Pass
  `onlyRole: true` to reach only that exact role.

Rows are stored per recipient, one row for each resolved account. A failure
to create a notification is logged by the caller and never fails the order or
decision response.

Current events:

| Event | Type | Recipient | Link |
| --- | --- | --- | --- |
| Shopper places an order | `order_placed` | Role `manager` (manager, admin, super_admin) | `/manager/orders` — title `Pending orders`, body `You got X pending orders` where X is the live count of `pending` orders |
| Shopper's payment is verified (verify endpoint or Razorpay webhook; `applyCapturedPayment` fires it once, only when the order changes to `paid`) | `order_paid` | Role `manager` (manager, admin, super_admin) | `/manager/orders` — title `Order paid`, body `Order <number> has been paid by the customer.` |
| Manager changes order status | `order_status_changed` | The order's shopper | `/dashboard/orders` |
| Manager approves a cancellation request | `cancel_request_approved` | The order's shopper | `/dashboard/orders` |
| Manager rejects a cancellation request | `cancel_request_rejected` | The order's shopper | `/dashboard/orders` |

Titles, bodies and links are stored in English in the row; `metadata` keeps
the order id, order number and related flags and is never shown directly.

## API

Both methods sit behind `requireAuth()` and return `Cache-Control: no-store`.

- `GET /api/user/notifications` returns the signed-in user's latest rows (up
  to 30, newest first) and `unreadCount`: `{ ok: true, notifications,
  unreadCount }`.
- `PATCH /api/user/notifications` accepts `{ id }` to mark one owned row read
  or `{ all: true }` to mark every unread row read. It returns `{ ok: true,
  unreadCount }`. A row owned by another user is left alone. Invalid input
  answers `400`.

## Bell and popup

- `NotificationBell` polls `unreadCount` on mount, every minute, and when the
  window gains focus. A guest or network error keeps the badge hidden.
- Desktop (`min-width: 640px`): clicking the bell opens a popup under the
  header. Clicking a row marks it read and opens its `link`; the header button
  marks all rows read.
- Phone (`max-width: 639px`): the list opens as a full-screen panel below the
  header, with the X close button (`notifications.close`). Body scroll is
  locked while the panel is open.
- Each row shows its relative time (`just now`, minutes, hours, days ago). The
  time uses `created_at` as UTC and compares it with the browser's local
  clock.

## Time and storage

`notifications.created_at` and `read_at` are UTC DATETIME values written with
`getCurrentDateTime()`. `listForUser()` reads both columns as plain UTC text
with `DATE_FORMAT(..., '%Y-%m-%d %H:%i:%s')`, so the driver's local time zone
cannot shift them. `NotificationBell.tsx` treats that text as UTC and renders
the relative time in the browser's local time.

## Adding a notification

1. Add the new type value to `NotificationType` in
   `src/types/Notification/notification.types.ts`.
2. Call `notificationService.create()` from the route that performs the
   action, inside a `try/catch` so a notification failure does not fail the
   action.
3. Update this file with the event, recipient and link.

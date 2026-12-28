# Notification plan

Report only. No code is changed yet. Fill the **Your choice** column with `Yes`, `No` or `Later` for each row, then ask to execute the chosen rows.

## How notifications work today

- One channel: the in-app bell in the navbar.
- `notificationService.create()` in `src/services/Notification.service.ts` writes one row per receiver.
- Receiver is one user (`{ userId }`) or a role group (`{ role }`). The `manager` role reaches manager, admin and super admin. Add `onlyRole: true` to reach only that exact role.
- The bell (`src/app/(components)/Navbar/NotificationBell.tsx`) polls the unread count every 60 seconds.
- No email or push notification exists.
- Current types in `src/types/Notification/notification.types.ts`: `order_placed`, `order_status_changed`, `cancel_request_approved`, `cancel_request_rejected`.

## A. Notifications that already exist

| File | What it does | Notification it sends | Present today? |
| --- | --- | --- | --- |
| `src/app/api/user/orders/route.ts` | Places an order from the cart, clears the cart, writes the order and items | On success, `order_placed` to the manager role (manager, admin, super admin). Link `/manager/orders`. Body shows the live count of pending orders | Yes |
| `src/app/api/manager/orders/[orderId]/route.ts` | Manager changes the order status (accept, crafting, shipped, delivered, rejected and so on) | `order_status_changed` to the order's shopper. Link `/dashboard/orders` | Yes |
| `src/app/api/manager/orders/[orderId]/cancel-request/route.ts` | Manager approves or rejects a shopper's cancellation request | `cancel_request_approved` or `cancel_request_rejected` to the order's shopper. Link `/dashboard/orders` | Yes |

No other file calls `notificationService.create()`. `src/app/api/user/notifications/route.ts` only reads rows and marks rows read.

## B. Notifications to add

Rows are in priority order. "Who" shows the receiver.

| # | File | What it does | Notification to add | Present today? | Your choice (Yes / No / Later) |
| --- | --- | --- | --- | --- | --- |
| C1 | `src/utils/Payment/paymentState.util.ts` | Shared payment helpers: `applyCapturedPayment`, `applyOfflinePayment`, `applyFailedPayment`, `voidActivePayments`. Payment verify, Razorpay webhook and offline payment all call these | After commit, and only when this call changes the payment state: shopper gets `payment_success` (link `/dashboard/orders`); manager role gets `order_paid` (link `/manager/orders`); shopper gets `payment_recorded_offline` for cash. When a duplicate capture is found, admin role gets `payment_duplicate_captured` (needs manual refund). Optional: shopper gets `payment_failed` when an attempt fails | No | |
| C2 | `src/app/api/user/orders/[orderId]/cancel/route.ts` | Shopper cancels a pending order directly, or requests cancellation on a started order | On a new request: manager role gets `cancel_request_received` (link `/manager/orders`). On direct cancel: manager role gets `order_cancelled_by_customer` (link `/manager/orders`). The shopper already sees the result on screen | No | |
| C3 | `src/app/api/manager/cancellation-refunds/[orderId]/route.ts` | Marks a cancelled or rejected paid order's manual UPI refund as complete | Shopper gets `refund_completed` (link `/dashboard/orders`). Skip when the order was already refunded | No | |
| C4 | `src/app/api/admin/users/[userId]/route.ts` | Admin changes a user's role or status (active, inactive, banned) and revokes sessions | Affected user gets `account_role_changed` or `account_status_changed` (link `/dashboard`). A banned user cannot sign in, but the row waits in the bell after reactivation | No | |
| C5 | `src/app/api/manager/orders/[orderId]/mark-paid-offline/route.ts` | Marks an accepted order paid offline, then queues the invoice | Do not add here. Add it once in `applyOfflinePayment` (row C1) so all payment paths share it | No | |
| C6 | `src/app/api/manager/orders/[orderId]/items/[itemId]/extra-charge/route.ts` | Manager sets or removes an extra personalization charge on a pending order line. The order total changes | Shopper gets `order_extra_charge` when the total changes (link `/dashboard/orders`) | No | |
| C7 | `src/app/api/manager/orders/[orderId]/items/[itemId]/personalization-status/route.ts` | Manager accepts or rejects personalization on a pending line | Shopper gets `personalization_decided` on a real decision (link `/dashboard/orders`) | No | |
| C8 | `src/app/api/manager/orders/[orderId]/items/[itemId]/route.ts` | Manager changes quantity or removes a line on a pending order. Removing the last item deletes the order | Shopper gets `order_updated` when quantity or items change; `order_cancelled` if the order closes | No | |
| C9 | `src/app/api/user/review-submit/route.ts` | Shopper submits a review. It is stored hidden for moderation | Admin role gets `review_pending` (link `/admin/reviews`) | No | |
| C10 | `src/app/api/admin/reviews/[variantId]/[reviewId]/route.ts` | Admin publishes, hides or deletes a review | Review owner gets `review_published` or `review_hidden` after a real change (link the product page). The PATCH query must also select `user_id` | No | |
| C11 | `src/lib/JobQueue/JobRunner.util.ts` | `runCreateUserOrderInvoice` builds the invoice PDF and stores `order_invoice_pdf` | Shopper gets `invoice_ready` after the first successful insert (link `/dashboard/orders`) | No | |
| C12 | `src/app/api/user/suggestions/route.ts` | Shopper sends a suggestion. It is stored as pending | Admin role gets `suggestion_received` (link `/admin/suggestions`) | No. The suggestions doc lists "no notification" as a product choice | |
| C13 | `src/app/api/admin/suggestions/[suggestionId]/route.ts` | Admin changes the status of a suggestion or deletes it | Submitter gets `suggestion_status_changed` on a real status change. There is no "my suggestions" page, so the link is optional | No. Same product choice as C12 | |
| C14 | `src/utils/Auth/Auth.googleIdentity.util.ts` | Creates a new user row during Google sign-up. Called from `src/app/api/auth/[...nextauth]/route.ts` | New customer gets `welcome` (link `/shop` or `/dashboard`) | No | |
| C15 | `src/app/api/manager/product-studio/[id]/variants/[variantId]/route.ts` and `src/app/api/manager/product-studio/[id]/route.ts` | Manager edits variant price, stock or active status | Later feature: notify users who have that variant in their wishlist when it is back in stock or its price drops (`back_in_stock`, `price_dropped`) | No | |
| C16 | `src/app/api/user/orders/[orderId]/verify/route.ts` and `src/app/api/public/webhooks/razorpay/route.ts` | Verify endpoint and Razorpay webhook. Both call the shared payment helpers | Do not add here. Row C1 covers both and avoids two rows for one payment | No | |

## C. Checked files that do not need a notification

| File | Why no notification |
| --- | --- |
| `src/app/api/user/cart/**`, `src/app/api/user/wishlist/**` | The shopper did the action and sees a toast. The discount plan's "coupon removed from cart" will also use a toast, not the bell |
| `src/app/api/user/orders/[orderId]/pay/route.ts`, `cancel-payment/route.ts` | Payment start or checkout close. The shopper is on the payment screen |
| `src/app/api/manager/orders/[orderId]/invoice/refresh/route.ts`, `invoice/route.ts` | Manual regenerate or download. Notify only on first creation in the job runner (row C11) |
| `src/app/api/auth/profile/**`, `src/app/api/user/checkout/profile/route.ts` | The user edits their own data |
| `src/app/api/admin/settings/**`, `admin/audit-logs/**`, `admin/payments/route.ts`, `admin/redis/**` | Staff-only screens. No customer event |
| `src/app/api/manager/product-studio/` category, media, options and tags routes | Catalog setup, not a shopper event |
| `src/app/api/manager/global-values/**` | Storefront content values. No direct user event |

## D. Rules for every added notification

1. Add the type string to `NotificationType` in `src/types/Notification/notification.types.ts`.
2. Add an icon to `TYPE_ICON` and a style to `TYPE_ICON_STYLE` in `src/app/(components)/Navbar/NotificationBell.tsx`. Both are typed as `Record<NotificationType, ...>`, so TypeScript fails until every new type is mapped.
3. Call `notificationService.create(db, { audience, type, title, body, link, metadata })` in a `try/catch` after the database commit. A failed notification must not fail the order or payment.
4. Guard against repeats. Verify and the webhook can both call `applyCapturedPayment` for the same payment. Send the notification only when the call changes the state, or check `metadata` for an existing row.
5. Write title and body in English, like the current rows. The bell does not translate stored notification text.
6. Update `src/assets/docs/Project_Based/README_NOTIFICATIONS.md` with the event, receiver and link.
7. Do not touch the discount plan file. Payment rows C1 and C16 are also the hook points for coupons in `src/assets/TODO/01-discount plan.md`.

## E. Product questions to answer

1. Is a shopper "payment failed" notification useful (C1)? A shopper may retry several times, so this can create noise.
2. Do you want suggestion notifications (C12, C13)? The suggestions feature document currently says it has no notifications on purpose.
3. Should staff be told about new reviews (C9) and new suggestions (C12)? The `admin` role is used because managers do not open the moderation screens today.
4. Should the review owner be notified when a review is approved or hidden (C10)?
5. Which link should the `welcome` and `account_role_changed` rows use?

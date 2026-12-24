# 03 — Delivery Address Book and Gift Orders Implementation Plan

- Status: Draft for owner review. Nothing in this plan is implemented yet.
- Scope: saved delivery addresses per account (up to 5), named addresses, primary address, "Mark as Home", checkout address picker with "Add new", gift toggle for non-primary addresses, gift snapshot on orders, manager and shopper gift display, and address management on the profile page.
- Codebase: Crafti Nagma — Next.js 16.5.1 (App Router), TypeScript, Tailwind CSS 4, MySQL locally / TiDB Cloud in production, Upstash Redis, Razorpay, NextAuth v4, Zod v4, react-hot-toast, next-intl.
- Plan file: `src/assets/TODO/03-address book plan.md`.

## 0. Execution protocol

1. The owner reads this plan and answers the open questions in §11 (or says "use defaults").
2. Work runs step by step, 1 → 10.
3. After each step I report what changed and what checks ran, then wait for confirmation before the next step.
4. Every step follows the project rules:
   - Read the relevant Next.js guide in `node_modules/next/dist/docs/` before writing route or component code.
   - No code comments anywhere.
   - Relative imports only, no `@/` alias.
   - Always `query()`, never `execute()`.
   - IDs from `generateULID("adr")` at the call site.
   - UTC timestamps from `getCurrentDateTime()`.
   - Shared Zod schema per API input under `src/utils/zod/<area>/`.
   - One column per `ALTER`, no `AFTER` pointing at a new column, no transactions in migrations, append-only migration files, update `LATEST_SCHEMA.sql` in the same change.
   - `src/assets/docs` is read-only until the owner asks for the documentation update (Step 10).
   - Static checks: `npx tsc --noEmit`, `npx eslint <touched files>`, `npm run i18n:check` when messages change.
   - Runtime testing (migrations, clicking checkout, placing gift orders, calling APIs) is done by the owner. I do not start the dev server.
5. Steps 4 and 5 form one deploy unit: the order API starts asking for an address before the new checkout UI sends it, so do not deploy between those two steps.

## 1. What exists now (facts the plan depends on)

### 1.1 Profile and address storage

- `users` has single-address columns: `first_name`, `last_name`, `full_name`, `phone`, `address_line_1`, `address_line_2`, `landmark`, `city`, `state`, `postal_code`, `country`, `profile_completed`.
- `GET /api/auth/profile` returns those columns in `ProfileResponse`.
- `POST /api/auth/profile/update-profile` validates with `profileUpdateSchema` (`src/utils/zod/auth.profile.zod.ts`), which requires name, phone, both address lines, landmark, city, state and pincode. It writes the address columns on `users` and computes `profile_completed` from the same fields.
- `POST /api/user/checkout/profile` validates with `checkoutProfileSchema` (`src/utils/zod/checkout/checkoutProfile.zod.ts`): name, phone, both address lines, city, state, pincode. It writes those columns to `users` and returns `missing` from `missingCheckoutProfileFields()` (`src/utils/Profile/profileCheckout.util.ts`).
- The re-usable phone rules are `indianPhoneSchema` and `indianPincodeSchema` in `src/utils/zod/auth.profile.zod.ts`. `normalizeIndianMobile()` and `formatIndianPhone()` live in `src/utils/Auth/Auth.phone.util.ts`.

### 1.2 Checkout today

- `CartClient.tsx` "Place order" (`placeOrder()`) reads `GET /api/auth/profile`.
- If `missingCheckoutProfileFields(profile)` is not empty, `submitOrder()` posts with no body; the API answers 409 `PROFILE_INCOMPLETE` with `missing`, and `CheckoutProfileModal` collects only those fields, saves through `POST /api/user/checkout/profile`, then retries the order.
- If the profile address is complete, `ConfirmAddressModal` shows the one saved address from the profile. "Yes, it is correct" calls `submitOrder()`.
- `submitOrder()` sends `POST /api/user/orders` with no body.
- `POST /api/user/orders` has no request body today. It re-reads `users` address columns, answers 409 `PROFILE_INCOMPLETE` when any of the eight fields is empty, then copies the profile values into the order's `shipping_*` snapshot inside the order transaction.
- There is no address table, no address list, no address limit and no gift field anywhere.

### 1.3 Order snapshot and displays

- `orders` stores the immutable shipping snapshot: `shipping_first_name`, `shipping_last_name`, `shipping_phone`, `shipping_email`, `shipping_address_line_1`, `shipping_address_line_2`, `shipping_landmark`, `shipping_city`, `shipping_state`, `shipping_postal_code`, `shipping_country`.
- `OrderShipping` in `src/types/Order/Order.types.ts` is built in one place: `loadOrders()` in `src/utils/Order/orders.util.ts`. Both the shopper list (`loadUserOrders`) and staff lists (`loadStoreOrders`, `loadRefundOrders`) use it.
- The manager order card and the cancellation-refund card are the same component in `src/app/(components)/Pages/Manager/ManagerOrdersClient.tsx`. The "Ship To" block (around line 553) shows the receiver phone with `PhoneContactButton`.
- The shopper order card in `src/app/(components)/Pages/Dashboard/OrdersClient.tsx` (around line 573) shows the same "Ship To" block and a plain phone number.
- The admin payments route `GET /api/admin/payments` and `AdminPaymentShipping` in `src/types/Payment/payment.types.ts` build a separate shipping object. `AdminPaymentsClient.tsx` shows it in the payment detail dialog.
- The invoice snapshot (`src/utils/Invoice/invoiceSnapshot.util.ts`, `InvoiceAddress` in `src/types/Invoice/invoice.types.ts`) freezes the order shipping fields. `invoicePdf.util.ts` draws the shipping name, address, email and phone (around line 354). Old snapshots already in `job_queue` or ImageKit rows do not have new fields, so any new invoice field must be optional in the type and read with a default.

### 1.4 Database and conventions

- Migrations: `src/lib/Database/Migrations/<timestamp>_name.sql`, runner sorts by filename and strips `-- ` comments. Rules in `README_MIGRATIONS.md`: one change per statement, no `AFTER` on a new column, no generated columns (unless verified on TiDB), no transactions, append-only, update `LATEST_SCHEMA.sql`.
- `audit_logs.entity_type` is an ENUM. `audit_logs.action` already includes `CREATE`, `UPDATE`, `DELETE`. New entity types are appended with `MODIFY COLUMN`.
- `src/lib/Database/Index/Indexing.ts` holds only a few manual secondary indexes; keys declared inside `CREATE TABLE` do not need an entry there.
- `src/proxy.ts`: every `/api/user/*` path needs a session and uses the generic `API_USER` rate limit of 250 requests per minute. Special tighter rules exist only for paths such as `/api/user/review-submit` and `/api/user/suggestions`.
- `src/app/(components)/utils/ConfirmDialog.tsx` is the shared confirmation dialog. `src/app/(components)/utils/Form/Field.tsx` and `TextInput.tsx` are the shared form pieces.

## 2. Decisions that resolve the ambiguity

These are the recommended answers. Say "use defaults" to accept all of them.

| # | Topic | Recommended decision | Why |
| --- | --- | --- | --- |
| D1 | Address storage | One new table `user_addresses`. Each row belongs to one account and holds title, receiver name, receiver phone, address lines, landmark, city, state, pincode, country, `is_primary`, timestamps. Maximum **5** rows per account, hard delete. Orders never reference the table; they keep the shipping snapshot. | A separate table supports named addresses and editing without touching order history. Hard delete keeps the 5-row limit simple and safe because snapshots do not depend on the row. |
| D2 | "Home" vs "Primary" | They are two separate things. `title` is the name of the address ("Home", "Work", "Friend's house"). `is_primary` is the default delivery address. "Mark this as Home?" sets `title = "Home"`. The first address is always primary. Later addresses can be made primary from a "Make this my primary address" checkbox when adding, and from a "Make primary" action on the address card in the picker and the profile. | The request asks for both a Home marker and a chosen primary address. Keeping them separate lets a Work address be primary while "Home" stays Home. |
| D3 | Title rules | Title is 1–40 trimmed characters. Titles are unique per account, compared case-insensitively. A duplicate answers 409 `ADDRESS_TITLE_TAKEN`. The "Mark this as Home?" question is shown only when the user has no address titled "Home"; when a "Home" address already exists, the form shows the title input instead. | Stops two cards both saying "Home". Editing the existing Home address is the right fix for a changed home. |
| D4 | Primary invariant | Exactly one primary address whenever at least one address exists. All address writes lock the user's row (`SELECT id FROM users WHERE id = ? FOR UPDATE`) before they read or write addresses. Creating the first address forces `is_primary = TRUE`. Making another address primary clears the old primary in the same transaction. Deleting the primary address promotes the oldest remaining address (`created_at ASC, id ASC`); deleting the last address leaves zero addresses and no primary. | MySQL and TiDB have no partial unique index, so one-primary is enforced in one locked helper. The user-row lock also makes the 5-address limit race-safe. |
| D5 | Address fields | Receiver `first_name` (required, 1–100), `last_name` (required, 1–100), `phone` (required Indian mobile, stored as `+91XXXXXXXXXX` with `indianPhoneSchema`), `address_line_1` (required, 1–255), `address_line_2` (required, 1–255), `landmark` (optional, max 255, default empty), `city` (required, 1–100), `state` (required, 1–100), `postal_code` (required, `indianPincodeSchema`), `country` fixed to `India` on the server. This matches the current checkout rules. | Reuses the validators the checkout already trusts. Landmark stays optional because checkout never asked for it and a missing landmark must not block a sale. |
| D6 | Max 5 limit | `MAX_USER_ADDRESSES = 5` in a client-safe util. `POST /api/user/addresses` counts inside the locked transaction and answers 409 `ADDRESS_LIMIT_REACHED`. The picker and profile hide or disable "Add new" at 5 and show one line explaining why. `GET /api/user/addresses` returns `maxAddresses: 5`. | One shared number for UI and API, race-safe on the server. |
| D7 | Checkout flow | Place order asks for missing contact fields first (name, phone), then opens the address picker. With no saved addresses, the add-address form opens directly. Saved addresses open a picker that defaults to the primary address, shows a note when the selected address is primary, shows "Add new" at the top right, and shows the gift toggle only when the selected address is not primary. Continue sends `POST /api/user/orders` with `{ addressId, isGift }`. | Matches the requested flow and keeps one order path. |
| D8 | Gift rule | `isGift` can only be true for a non-primary address. The UI hides the "Is this a gift?" toggle while the primary address is selected and resets it to false when the selection changes to primary. The server repeats the rule and answers 409 `GIFT_NOT_ALLOWED` when `isGift` is true and the chosen address is primary. It also answers 409 `GIFTER_PHONE_REQUIRED` if the account has no phone. | The client cannot bypass a hidden toggle. The account phone is needed for "Gift from". |
| D9 | Gift snapshot | Add two columns on `orders`: `is_gift BOOLEAN NOT NULL DEFAULT FALSE` and `gift_from_phone VARCHAR(20) DEFAULT NULL`. At placement, `gift_from_phone` is the account's `users.phone` when `is_gift` is true, else `NULL`. The receiver's phone stays in `shipping_phone`. The snapshot copies the selected address fields only; editing or deleting the address later never changes an order. | The order must remember the gifter's number even if the profile phone changes later. Old orders default to not-a-gift. |
| D10 | Gift display | Manager cards (order queue and cancellation refunds) show a `Gift` badge next to "Ship To". When the order is a gift, the phone block shows `Gift for` with the receiver phone and below it `Gift from` with the gifter phone. Both numbers open the existing Call / WhatsApp picker. The shopper order card shows the same badge and labels. Admin payments detail and the invoice PDF show the same gift lines. Non-gift orders look exactly as they do today. | The manager can call the gifter without ruining the surprise and still has the receiver's number for shipping. |
| D11 | Profile page | The profile page gets an "Delivery addresses" section with cards for every saved address: title, primary badge, receiver name and phone, full address, Edit, Make primary (on non-primary cards), Delete (through `ConfirmDialog`), and Add address. The old address rows in view mode and the address inputs in the profile edit form are removed. `POST /api/auth/profile/update-profile` stops asking for and writing address columns; it edits personal, business and security fields only. | One place to manage addresses. Keeping address inputs in the profile form would create two editors for the same data. |
| D12 | Legacy address fields | The `users` address columns are not dropped. `GET /api/auth/profile` keeps returning them so the response shape does not break. A lazy helper seeds one `Home` primary address for an existing user who has zero address rows and a complete legacy address. It runs on `GET /api/user/addresses`. Legacy columns are never updated again after this change. | No SQL backfill with fake ids, no data loss for existing accounts, no risky drop of old columns. |
| D13 | `profile_completed` | New rule: first name, last name and phone are filled, and the user has at least one saved address. One helper recalculates it after profile edits, checkout contact saves, address create and address delete. No landmark requirement. | The old rule depended on address columns that no longer change. The flag is shown only as a badge in admin User Manager and carried in the JWT. |
| D14 | Checkout contact gate | The checkout gate now asks only for `first_name`, `last_name` and `phone`. Missing contact fields still answer 409 `PROFILE_INCOMPLETE` with `missing`. The address is validated separately from the body: missing `addressId` is 400 validation, an address not owned by the caller is 404 `ADDRESS_NOT_FOUND`. | The delivery address now comes from the address book, not from `users`. |
| D15 | API style | Address routes live under `/api/user/addresses` behind `requireAuth()`. JSON bodies and views use camelCase (`firstName`, `addressLine1`, `postalCode`, `isPrimary`). Order placement takes `{ addressId, isGift }`. All responses are `Cache-Control: no-store`. Failures to write the audit row never fail the request. | Matches the newer order and cart APIs. The mapping between DB snake_case and view camelCase lives in one util. |
| D16 | Audit trail | Append `USER_ADDRESS` to `audit_logs.entity_type`. Address create writes `CREATE`, edit and make-primary write `UPDATE`, delete writes `DELETE`, with `entity_id = addressId` and metadata `{ addressId, title, isPrimary, previousPrimaryId? }`. No full address or phone goes into the audit text. | Matches the audit pattern used by suggestions and reviews without copying personal data into the log. |
| D17 | Notifications | No new notification types. Address changes are self-service. Order placement keeps its existing `order_placed` manager notification. | No request for address notifications in the notification plan. |

## 3. Data model

### 3.1 `user_addresses`

```sql
CREATE TABLE user_addresses (
    id CHAR(40) NOT NULL PRIMARY KEY,
    user_id CHAR(40) NOT NULL,
    title VARCHAR(40) NOT NULL,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    phone VARCHAR(20) NOT NULL,
    address_line_1 VARCHAR(255) NOT NULL,
    address_line_2 VARCHAR(255) NOT NULL DEFAULT '',
    landmark VARCHAR(255) NOT NULL DEFAULT '',
    city VARCHAR(100) NOT NULL,
    state VARCHAR(100) NOT NULL,
    postal_code VARCHAR(10) NOT NULL,
    country VARCHAR(100) NOT NULL DEFAULT 'India',
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    UNIQUE KEY uq_user_addresses_title (user_id, title),
    KEY idx_user_addresses_user_primary (user_id, is_primary),
    KEY idx_user_addresses_user_created (user_id, created_at),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
```

- `is_primary` is enforced by application code under the user-row lock, not by a database constraint.
- The unique key is a backstop. The route checks `LOWER(title) = LOWER(?)` before writing so the result does not depend on the table collation.

### 3.2 `orders`

One column per `ALTER` statement, in one migration file for the orders table:

```sql
ALTER TABLE orders
ADD COLUMN is_gift BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE orders
ADD COLUMN gift_from_phone VARCHAR(20) DEFAULT NULL;
```

- Old rows read as `is_gift = FALSE`, `gift_from_phone = NULL`.
- No index is needed on these columns.

### 3.3 `audit_logs`

Append `'USER_ADDRESS'` after `'SUGGESTION'` in `audit_logs.entity_type` with `MODIFY COLUMN`, repeating the full current list of entity values. No new action values are needed.

### 3.4 List order

`GET /api/user/addresses` returns:

```ts
type AddressView = {
  id: string;
  title: string;
  firstName: string;
  lastName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  landmark: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isPrimary: boolean;
  createdAt: string;
  updatedAt: string | null;
};

type AddressListResponse = {
  ok: true;
  addresses: AddressView[];
  maxAddresses: number;
};
```

Order: primary first, then `created_at ASC, id ASC`.

### 3.5 Legacy seed

`ensureUserAddressSeed(conn, userId)` in `src/utils/Address/address.util.ts`:

1. Fast read: `SELECT COUNT(*) FROM user_addresses WHERE user_id = ?`. When it is above zero, return.
2. Open a transaction, lock the user row with `FOR UPDATE`, and count again inside the lock.
3. When still zero, read the legacy `users` address columns. Seed only when all of `first_name`, `phone`, `address_line_1`, `address_line_2`, `city`, `state`, `postal_code` are non-empty and the phone passes `isValidIndianMobile`.
4. Insert one row: `id = generateULID("adr")`, title `Home`, `is_primary = TRUE`, receiver name from `users.first_name` / `last_name`, phone as stored (`users.phone` is already `+91XXXXXXXXXX` for current rows; normalize old bare numbers with the phone util), address fields copied, `landmark` and `country` copied with the same defaults.
5. Commit. A concurrent call waits on the user-row lock and then sees the seeded row.

Incomplete legacy addresses are not seeded. Those users start with an empty list and the checkout add-address form.

## 4. API contract

All routes call `requireAuth()` and return `Cache-Control: no-store`. IDs are checked for trimmed length 10–40. Every write runs in one transaction and locks the user row first. Audit rows are written after commit in a `try/catch`.

### 4.1 Endpoints

| Method and path | Body | Success | Errors |
| --- | --- | --- | --- |
| `GET /api/user/addresses` | none | 200 `{ ok: true, addresses, maxAddresses: 5 }`, after the lazy legacy seed | 401, 403, 500 |
| `POST /api/user/addresses` | strict `addressCreateSchema`: all address fields, `title`, optional `isPrimary` (default false) | 201 `{ ok: true, address, addresses }` | 400 validation, 404 user gone, 409 `ADDRESS_LIMIT_REACHED`, 409 `ADDRESS_TITLE_TAKEN`, 401, 403, 500 |
| `PATCH /api/user/addresses/[addressId]` | strict `addressUpdateSchema`: all address fields and `title`; no `isPrimary` | 200 `{ ok: true, address, addresses }` | 400 validation, 404 `ADDRESS_NOT_FOUND`, 409 `ADDRESS_TITLE_TAKEN`, 401, 403, 500 |
| `DELETE /api/user/addresses/[addressId]` | none | 200 `{ ok: true, addresses }` | 400 bad id, 404 `ADDRESS_NOT_FOUND`, 401, 403, 500 |
| `PATCH /api/user/addresses/[addressId]/primary` | none | 200 `{ ok: true, address, addresses }` | 400 bad id, 404 `ADDRESS_NOT_FOUND`, 401, 403, 500 |
| `POST /api/user/orders` | strict `placeOrderSchema`: `{ addressId: string, isGift?: boolean }` | 201 unchanged `PlaceOrderResponse` | 400 validation, 409 `PROFILE_INCOMPLETE` (contact fields only), 409 `ADDRESS_NOT_FOUND`, 409 `GIFT_NOT_ALLOWED`, 409 `GIFTER_PHONE_REQUIRED`, plus the existing order errors |

Notes:

- `ADDRESS_NOT_FOUND` is returned both for an unknown id and for another user's address, so ownership is never leaked.
- Making the current primary primary again is a 200 no-op with no audit row.
- Deleting an address never touches orders, payments or invoices.

### 4.2 Shared helpers and schemas

- `src/utils/Address/addressRules.util.ts` (client-safe): `MAX_USER_ADDRESSES = 5`, `ADDRESS_TITLE_MAX = 40`, `ADDRESS_TITLE_HOME = "Home"`, `canGiftToAddress(address: { isPrimary: boolean }): boolean` (returns `!isPrimary`).
- `src/utils/Address/address.util.ts`: row shape, `mapAddressRow`, `listUserAddresses`, `ensureUserAddressSeed`, `lockUserAddressBook`, `findOwnedAddress`, `titleTaken`, `setPrimaryAddress`, `deleteAddressAndPromote`, `syncProfileCompleted` call site helpers.
- `src/utils/Profile/profileCompleted.util.ts`: `recomputeProfileCompleted(conn, userId)` — true when `first_name`, `last_name` and `phone` are non-empty on `users` and at least one `user_addresses` row exists; writes `users.profile_completed`.
- `src/utils/zod/address/address.zod.ts`: `addressCreateSchema`, `addressUpdateSchema`, `addressParamsSchema`. Reuses `indianPhoneSchema` (plus a non-empty refine), `indianPincodeSchema`, and the same text limits as D5. `country` is not an input; the server writes `India`.
- `src/utils/zod/order/placeOrder.zod.ts`: strict `placeOrderSchema`.
- `src/utils/zod/checkout/checkoutProfile.zod.ts`: narrow to `first_name`, `last_name`, `phone`.
- `src/utils/Profile/profileCheckout.util.ts`: `CHECKOUT_PROFILE_FIELDS` narrowed to `first_name`, `last_name`, `phone`; exported names stay the same so existing imports keep working.
- `src/utils/zod/auth.profile.zod.ts`: `profileUpdateSchema` drops the address fields and `landmark`. Phone stays required.

## 5. Checkout flow

### 5.1 Client flow in `CartClient.tsx`

1. Shopper presses **Place order**.
2. Load `GET /api/auth/profile` and `GET /api/user/addresses`.
3. If `missingCheckoutProfileFields(profile).length > 0`, open `CheckoutProfileModal` (name and phone only). After it saves, return to step 2.
4. If the address list is empty, open `AddressFormModal` in add mode, prefilled with the account's first name, last name and phone. Saving creates the address and selects it, then opens the picker with it selected so the shopper can press Continue.
5. If addresses exist, open `AddressSelectModal`:
   - Header: "Select delivery address", close button, and **Add new** at the top right. At 5 addresses the button is disabled and a short line says the limit is 5 and one must be deleted first.
   - One card per address: title, **Primary** badge, receiver name, phone, full address. The primary card is selected by default.
   - When the selected card is primary, a note reads: "You will use this primary delivery address."
   - When the selected card is not primary, the **Is this a gift?** toggle is shown below the list. The helper line explains: "The manager will see Gift for (receiver phone) and Gift from (your phone)." Changing the selection to a primary address hides the toggle and clears it.
   - Non-primary cards carry a **Make primary** action. It calls `PATCH /api/user/addresses/[addressId]/primary` and refreshes the list and selection. Making an address primary in the picker does not place an order.
   - Footer: **Cancel** and **Continue**. Continue calls `submitOrder(addressId, isGift)`.
6. "Add new" opens `AddressFormModal` in add mode. After save, reload the list, select the new address, and show the picker so the shopper can continue.
7. `submitOrder` sends `POST /api/user/orders` with `{ addressId, isGift }`. On 409 `ADDRESS_NOT_FOUND` (deleted in another tab), reload addresses and reopen the picker with an error toast. On 409 `GIFT_NOT_ALLOWED`, reopen the picker and clear the gift toggle.

### 5.2 Add / edit address form (`AddressFormModal`)

- Fields: address title (see step 2), receiver first name, receiver last name, mobile number with fixed `+91` prefix (10 digits), address line 1, address line 2, landmark (optional), city, state, pincode. Country is shown read-only as India.
- Step order:
  1. Address details.
  2. If the user has no "Home" address and is adding: ask "Mark this as your Home address?" — **Yes** sets the title to "Home"; **No** reveals the required title input. If the user already has a "Home" address, skip the question and show the title input.
  3. When adding an address and the user already has a primary address: checkbox "Make this my primary delivery address", default off. When this is the first address, the checkbox is hidden and the address is saved as primary.
- Edit mode: same fields and title input; no primary checkbox. Saving calls `PATCH /api/user/addresses/[addressId]`.
- Client validation uses the same `addressCreateSchema` / `addressUpdateSchema` with `safeParse` before sending. Server field errors map back to fields when `details` is present. A duplicate title error is shown under the title field.
- The modal is shared by checkout and the profile page.

### 5.3 Room rules and lock order

- Address writes (`POST`, `PATCH`, `DELETE`, `primary`): begin transaction → lock `users` row `FOR UPDATE` → read/check addresses → write → recompute `profile_completed` when addresses were created or deleted → commit → audit.
- Order placement: begin transaction → read profile contact fields → lock and read the selected address row `FOR UPDATE` with `user_id = ?` → validate gift rule → lock cart lines as today → insert order and items → clear cart → commit.
- The two flows never take locks in the reverse order: address writes never lock cart rows, and order placement never locks the `users` row.

### 5.4 Order placement changes (`POST /api/user/orders`)

1. Parse the JSON body with `placeOrderSchema`. Missing or malformed body is 400.
2. Read the user row (`first_name`, `last_name`, `phone`, `email`, `country`). Check `missingCheckoutProfileFields` (now name and phone only). Missing answers 409 `PROFILE_INCOMPLETE` with `missing`, before any write.
3. Resolve the cart and begin the transaction as today.
4. Lock and read the selected address:

```sql
SELECT id, title, first_name, last_name, phone,
       address_line_1, address_line_2, landmark,
       city, state, postal_code, country, is_primary
  FROM user_addresses
 WHERE id = ? AND user_id = ?
 FOR UPDATE
```

   Missing row answers 409 `ADDRESS_NOT_FOUND`.
5. When `isGift` is true and `is_primary` is true, answer 409 `GIFT_NOT_ALLOWED`. When `isGift` is true and the account phone is empty, answer 409 `GIFTER_PHONE_REQUIRED`.
6. Insert the order using the address values for every `shipping_*` field, the account email for `shipping_email`, and:
   - `is_gift = isGift ? 1 : 0`
   - `gift_from_phone = isGift ? profile.phone : NULL`
7. Keep every other step unchanged: availability, personalization, totals, order items, category snapshot, cart clear, commit, audit, `order_placed` notification.
8. The order transaction never writes to `user_addresses`; the snapshot is a copy.

### 5.5 Contact save changes

- `POST /api/user/checkout/profile` accepts and validates `first_name`, `last_name`, `phone` only. It updates name, `full_name`, phone, `phone_verified`, `profile_completed` (new rule) and `updated_at`. It no longer writes any address column.
- `CheckoutProfileModal` keeps the two-step layout: step 1 confirms or fills the name; step 2 asks only for a missing phone. The address inputs and the address-only fields are removed. Its success still calls `onComplete`, which retries `placeOrder()`.
- Address line, city, state and pincode questions move to `AddressFormModal`.

## 6. Order data and display

### 6.1 Types and loader

- `OrderShipping` gains `isGift: boolean` and `giftFromPhone: string` (empty string when not a gift).
- `loadOrders()` selects `o.is_gift`, `o.gift_from_phone` and maps them into `shipping.isGift` and `shipping.giftFromPhone`. Both shopper and staff lists get them from this one place.
- `AdminPaymentShipping` gains `isGift: boolean` and `giftFromPhone: string`. `GET /api/admin/payments` selects and maps the same columns.
- `InvoiceAddress` gains optional `isGift?: boolean` and `giftFromPhone?: string`. `buildOrderInvoiceSnapshot()` selects the two order columns and fills them. The PDF builder reads `ship.isGift === true` and `ship.giftFromPhone ?? ""`, so invoices queued before this change still render.

### 6.2 Manager order card (`ManagerOrdersClient.tsx`)

- The same card serves the order queue and cancellation refunds, so one change covers both.
- Next to the "Ship To" heading, show a small **Gift** badge when `shipping.isGift` is true.
- When not a gift: the existing phone line stays exactly as it is.
- When a gift, replace the single phone line with two lines:
  - `Gift for` followed by `shipping.phone` (the receiver), using `PhoneContactButton` with `contactName` set to the receiver name.
  - `Gift from` followed by `shipping.giftFromPhone` (the account phone), using `PhoneContactButton` without a contact name or labelled as the gift sender.
- Do not change the search box in this plan. Search keeps matching the receiver name, email and receiver phone as today.

### 6.3 Shopper order card (`OrdersClient.tsx`)

- Same **Gift** badge beside "Ship To" and the same `Gift for` / `Gift from` labels in the phone block when `shipping.isGift` is true. The shopper's card keeps plain text numbers (no call picker).

### 6.4 Admin payments detail and invoice PDF

- `AdminPaymentsClient.tsx` detail dialog: in the shipping section, show the **Gift** badge and, when a gift, `Gift for` (receiver phone, clickable through `PhoneContactButton`) and `Gift from` (gifter phone, clickable).
- `invoicePdf.util.ts`: under the shipping phone, when `ship.isGift === true`, add two lines: `Gift for: <receiver phone>` and `Gift from: <gifter phone>`. Non-gift invoices and old snapshots print nothing new.

## 7. Profile page

### 7.1 Address section

- Add `src/app/(components)/Pages/Dashboard/AddressBook.tsx`, rendered on `/dashboard/profile` outside the existing view/edit toggle so it is always available.
- View mode removes the old "Shipping address" group. The profile "Edit" button now edits personal, business and security fields only.
- AddressBook shows a "Delivery addresses" heading with a count (`2 of 5`), an **Add address** button, and up to five cards ordered like the API list:
  - Title, **Primary** badge on the primary card.
  - Receiver name and phone.
  - Full address lines, landmark, city, state, pincode, country.
  - Actions: **Edit** (opens `AddressFormModal` in edit mode), **Make primary** (hidden on the primary card), **Delete** (opens `ConfirmDialog`; when the target is primary and other addresses exist, the dialog says the primary role will move to the oldest remaining address).
- At 5 addresses, **Add address** is disabled with the limit note.
- Loading, error with retry, and empty state are required. The empty state invites the shopper to add the first address.
- After any mutation, replace the list from the API response. A failed request shows a toast and leaves the list unchanged.

### 7.2 Profile API and schema changes

- `profileUpdateSchema` drops `address_line_1`, `address_line_2` and `landmark`.
- `POST /api/auth/profile/update-profile` stops updating those columns and stops requiring them for `profile_completed`. It recalculates `profile_completed` with `recomputeProfileCompleted()` after its update.
- `ProfileClient.tsx` `EditForm` removes the address fields and the shipping section. `GET /api/auth/profile` and `ProfileResponse` stay unchanged, so the old fields remain in the API response as legacy values.
- `GET /api/user/addresses` drives all address display; `ProfileClient` loads it through `AddressBook`.

## 8. Steps

### Step 1 — Database migrations and schema

- Add `src/lib/Database/Migrations/<ts>_user_addresses.sql` with the `CREATE TABLE` from §3.1.
- Add `src/lib/Database/Migrations/<ts>_orders_gift_fields.sql` with the two `ALTER TABLE orders` statements from §3.2.
- Add `src/lib/Database/Migrations/<ts>_audit_logs_user_address_entity.sql` with the `MODIFY COLUMN entity_type` statement that appends `'USER_ADDRESS'`.
- Update `src/lib/Database/Dump/LATEST_SCHEMA.sql`: add `user_addresses` (before `orders` or in a logical spot), add the two `orders` columns, and add `'USER_ADDRESS'` to the audit enum.
- Check timestamps are later than every existing migration. No changes to `Indexing.ts`.
- Check: read back the three migration files and the schema diff. SQL runs are the owner's job at server start.

### Step 2 — Types, rules, schemas and shared utils

- Add `src/types/Address/address.types.ts` with `AddressView`, `AddressListResponse`, mutation response shapes and `PlaceOrderRequest = { addressId: string; isGift?: boolean }`.
- Add `src/utils/Address/addressRules.util.ts` and `src/utils/Address/address.util.ts` (§4.2, §3.5, lock/primary/delete helpers).
- Add `src/utils/Profile/profileCompleted.util.ts`.
- Add `src/utils/zod/address/address.zod.ts` and `src/utils/zod/order/placeOrder.zod.ts`.
- Extend `OrderShipping` (`isGift`, `giftFromPhone`), `AdminPaymentShipping` (`isGift`, `giftFromPhone`) and `InvoiceAddress` (optional `isGift`, `giftFromPhone`).
- Add the `missingCheckoutContactFields()` helper (or equivalent) used by the order route in Step 4. Keep the old `missingCheckoutProfileFields()` until Step 5 switches the checkout UI, so every step still compiles.
- Do not change `checkoutProfileSchema` or `profileUpdateSchema` in this step.
- Check: `npx tsc --noEmit`, `npx eslint src/types/Address/address.types.ts src/utils/Address/address.util.ts src/utils/Address/addressRules.util.ts src/utils/Profile/profileCompleted.util.ts src/utils/zod/address/address.zod.ts src/utils/zod/order/placeOrder.zod.ts`.

### Step 3 — Address API routes

- Add `src/app/api/user/addresses/route.ts` (`GET`, `POST`).
- Add `src/app/api/user/addresses/[addressId]/route.ts` (`PATCH`, `DELETE`).
- Add `src/app/api/user/addresses/[addressId]/primary/route.ts` (`PATCH`).
- Use the locked transaction helpers: max 5, unique title, single primary, primary promotion on delete, legacy seed on GET, audit rows after commit.
- Create with `isPrimary: true` when it is the first address. Recompute `profile_completed` on create and delete.
- `proxy.ts` needs no new rule: these paths fall under the existing `/api/user` session gate and generic rate limit. Confirm the prefix rule during this step.
- Check: `npx tsc --noEmit`, `npx eslint` on the three route files.

### Step 4 — Order placement and order data

- Update `src/app/api/user/orders/route.ts` per §5.4: parse `placeOrderSchema`, check contact fields only, lock the selected address, apply the gift rules, snapshot the address, write `is_gift` and `gift_from_phone`, keep the rest of the flow unchanged.
- Update `src/utils/Order/orders.util.ts` to select and map `is_gift`, `gift_from_phone`.
- Update `src/utils/Invoice/invoiceSnapshot.util.ts` and `src/app/api/admin/payments/route.ts` (query, row type and mapped shipping object) for the new columns.
- Check: `npx tsc --noEmit`, `npx eslint` on the touched files. Do not deploy this step without Step 5.

### Step 5 — Checkout UI and contact save

- Add `src/app/(components)/Pages/Address/AddressFormModal.tsx`.
- Add `src/app/(components)/Pages/Address/AddressSelectModal.tsx`.
- Rewrite the place-order flow in `src/app/(components)/Pages/CartClient.tsx` per §5.1. Remove the `ConfirmAddressModal` usage and delete `src/app/(components)/Pages/ConfirmAddressModal.tsx` after the new picker is wired.
- Narrow `CheckoutProfileModal.tsx` to name and phone (`checkoutProfileSchema`, `profileCheckout.util.ts`, `POST /api/user/checkout/profile` per §5.5). Remove the old address-only `missingCheckoutProfileFields` helper once no consumer is left.
- Add i18n keys under `cart.checkout` (and a shared address namespace if both checkout and profile use it) in `en.json` and `hi.json`: picker title, Add new, limit note, Primary badge, primary note, gift toggle and helper, Make primary, form labels, Mark as Home question, title input, primary checkbox, errors.
- Check: `npx tsc --noEmit`, `npx eslint` on touched files, `npm run i18n:check`.

### Step 6 — Profile page and profile API

- Add `src/app/(components)/Pages/Dashboard/AddressBook.tsx` per §7.1.
- Update `src/app/(components)/Pages/Dashboard/ProfileClient.tsx`: render AddressBook, remove the old shipping rows and address inputs.
- Update `src/utils/zod/auth.profile.zod.ts` and `src/app/api/auth/profile/update-profile/route.ts` per §7.2.
- Add the remaining i18n keys under `dashboard.profile` (address section, dialogs, errors) in `en.json` and `hi.json`.
- Check: `npx tsc --noEmit`, `npx eslint` on touched files, `npm run i18n:check`.

### Step 7 — Gift display on cards, admin payments and invoice

- `src/app/(components)/Pages/Manager/ManagerOrdersClient.tsx`: Gift badge and the `Gift for` / `Gift from` phone block per §6.2. Add i18n keys under `manager.orders`.
- `src/app/(components)/Pages/Dashboard/OrdersClient.tsx`: badge and labels per §6.3. Add keys under `dashboard.orders`.
- `src/app/(components)/Pages/Admin/AdminPaymentsClient.tsx`: gift badge and phone lines in the shipping section. Add keys under `admin.payments`.
- `src/utils/Invoice/invoicePdf.util.ts`: `Gift for:` and `Gift from:` lines per §6.4. Treat missing optional fields as not a gift.
- Check: `npx tsc --noEmit`, `npx eslint` on touched files, `npm run i18n:check`.

### Step 8 — Cleanup and edge cases

- Remove dead imports, dead types and the old `ConfirmAddressModal.tsx` if it is still present.
- Verify every new error code has a client message path: `ADDRESS_LIMIT_REACHED`, `ADDRESS_TITLE_TAKEN`, `ADDRESS_NOT_FOUND`, `GIFT_NOT_ALLOWED`, `GIFTER_PHONE_REQUIRED`, `PROFILE_INCOMPLETE`.
- Check the 5-address state in both the picker and the profile; check the deleting-primary confirmation text; check empty-list state; check disabled states during save.
- Check keyboard and overlay behavior on both new modals follow existing modals: Escape closes, backdrop click closes, body scroll locks, mobile width fits.
- Check: `npx tsc --noEmit`, `npx eslint` on all touched files, `npm run i18n:check`.

### Step 9 — Verification and handover

- Run `npx tsc --noEmit`, `npx eslint <all touched files>`, `npm run i18n:check`.
- Report the changed files and the commands run. Do not start the app.
- Give the owner the manual QA checklist in §9.

### Step 10 — Documentation (only when the owner asks)

- `src/assets/docs` is read-only until this step is requested.
- Then add `README_ADDRESS_BOOK.md` and update the relevant parts of `README_CART.md` (checkout flow), `README_MANAGER_ORDERS.md` (gift display), `README_PAYMENTS.md` (order snapshot/invoice), and any route list that mentions checkout or orders.

## 9. Manual QA checklist for the owner

- New account with no contact details and no address: Place order asks name, then phone, then address details. Answering Yes to "Mark this as your Home address?" saves title `Home`. The first address is primary. The order is placed and the order card shows that address.
- Existing account with a complete legacy address: `/api/auth/profile` still returns the old fields; opening checkout or the profile shows one seeded `Home` primary address.
- Existing account with an incomplete legacy address: no seeded address; checkout opens the add-address form.
- Add addresses up to 5. The sixth is blocked in the UI. A direct `POST /api/user/addresses` at 5 answers 409 `ADDRESS_LIMIT_REACHED`.
- Duplicate title, including different case (`home` when `Home` exists), answers 409 `ADDRESS_TITLE_TAKEN`.
- Picker with saved addresses: primary card is selected by default and the primary note is shown; no gift toggle is shown.
- Select a non-primary address: the gift toggle appears. Tick it and continue. The order row has `is_gift = 1` and `gift_from_phone` equal to the account phone. The receiver's phone is in `shipping_phone`. The manager card, shopper card, admin payments detail and invoice show Gift for / Gift from with the correct numbers.
- Select primary and force `isGift: true` directly in the API: 409 `GIFT_NOT_ALLOWED`.
- Select a non-primary address, then switch back to primary: the gift toggle disappears and is cleared.
- Edit an address: the order snapshot of a past order stays as placed. Delete an address: past orders stay as placed.
- Delete the primary address when others exist: the oldest remaining address becomes primary in the API list and in the profile. Delete the last address: checkout opens the add-address form again.
- Make primary from the picker and from the profile: the list reorders, the badge moves, other addresses lose the badge.
- Profile personal edit works without address fields and still saves name, phone, UPI, business and password fields.
- `profile_completed` turns true only when name, phone and at least one address exist.
- Old order cards, old invoices and non-gift orders look exactly as before.
- Hindi UI shows the new copy, and no old `ConfirmAddressModal` appears.

## 10. Risks and interactions

- `POST /api/user/orders` now requires a JSON body. The only caller found is `CartClient.tsx`. Any manual API test or external script that sends no body will get 400 validation.
- The discount plan (`01-discount plan.md`) also changes `POST /api/user/orders` and `CartClient.tsx`. Execute one plan first and merge the other into the result. The address plan does not change money math, cart pricing or coupon fields; the gift fields and address snapshot are independent of the discount block.
- The notification plan (`02-notification plan.md`) does not depend on this work. No notification types are added here.
- One-primary and the 5-row limit are application rules, not database constraints. They hold for every API path because each write locks the user row first. Direct SQL edits can still break them.
- Address title uniqueness uses an application-side lower-case compare under the lock; the unique index is only a backstop because collation can differ between local MySQL and TiDB.
- `GET /api/user/addresses` can perform one insert for legacy seeding. It is idempotent and serialized by the user-row lock, and returns `no-store`.
- Invoice snapshots created before this change have no gift fields. The type keeps them optional and the PDF builder defaults them to not a gift.
- `profile_completed` keeps its old meaning for accounts that had it set, until one of the recalculating writes runs. Admin User Manager may show the old badge for untouched accounts.
- New pages and modals must follow the Server/Client boundary rule: pass plain data only, never a function or component, from a Server Component to a Client Component.

## 11. Open questions

1. Confirm D2: "Home" is the address title, and "Primary" is a separate default flag. Or should answering Yes to "Mark as Home" also make that address primary immediately?
2. Confirm D3: titles must be unique per account, so a second address cannot be called "Home". The user edits the existing Home instead. Or do you want to allow duplicate titles?
3. Confirm D4: deleting the primary address automatically promotes the oldest remaining address. Or should deletion of the primary be blocked until another address is made primary?
4. Confirm D5: address line 2 is required and landmark is optional. Or should line 2 also be optional?
5. Confirm D8: gift is allowed from every non-primary address (Work, Friend's house, and so on). Correct?
6. Confirm D10: gift labels appear on manager cards, the shopper order card, admin payments and the invoice PDF. Should the shopper card and invoice stay unchanged, with gift labels on manager-facing screens only?
7. Confirm D12: legacy `users` address columns stay in `GET /api/auth/profile` for compatibility but are no longer written. Or should the profile API drop them in the same change?

## 12. File index

### New files

| File | Purpose |
| --- | --- |
| `src/lib/Database/Migrations/<ts>_user_addresses.sql` | Creates `user_addresses` |
| `src/lib/Database/Migrations/<ts>_orders_gift_fields.sql` | Adds `orders.is_gift` and `orders.gift_from_phone` |
| `src/lib/Database/Migrations/<ts>_audit_logs_user_address_entity.sql` | Appends `USER_ADDRESS` to the audit enum |
| `src/types/Address/address.types.ts` | Address view and response types |
| `src/utils/Address/addressRules.util.ts` | Shared limit, title length and gift rule (client-safe) |
| `src/utils/Address/address.util.ts` | Address queries, seed, lock, primary and delete helpers |
| `src/utils/Profile/profileCompleted.util.ts` | Recalculates `users.profile_completed` |
| `src/utils/zod/address/address.zod.ts` | Create, update and param schemas |
| `src/utils/zod/order/placeOrder.zod.ts` | Order placement body schema |
| `src/app/api/user/addresses/route.ts` | `GET` list and `POST` create |
| `src/app/api/user/addresses/[addressId]/route.ts` | `PATCH` edit and `DELETE` remove |
| `src/app/api/user/addresses/[addressId]/primary/route.ts` | `PATCH` make primary |
| `src/app/(components)/Pages/Address/AddressFormModal.tsx` | Shared add/edit address form with Home question |
| `src/app/(components)/Pages/Address/AddressSelectModal.tsx` | Checkout address picker with Add new and gift toggle |
| `src/app/(components)/Pages/Dashboard/AddressBook.tsx` | Profile address list and actions |

### Modified files

| File | Change |
| --- | --- |
| `src/lib/Database/Dump/LATEST_SCHEMA.sql` | New table, new order columns, audit enum value |
| `src/types/Order/Order.types.ts` | `OrderShipping` gift fields, placement request type |
| `src/types/Payment/payment.types.ts` | `AdminPaymentShipping` gift fields |
| `src/types/Invoice/invoice.types.ts` | Optional gift fields on `InvoiceAddress` |
| `src/utils/Profile/profileCheckout.util.ts` | Contact fields only |
| `src/utils/zod/checkout/checkoutProfile.zod.ts` | Contact fields only |
| `src/utils/zod/auth.profile.zod.ts` | Address fields removed |
| `src/utils/Order/orders.util.ts` | Select and map gift fields |
| `src/utils/Invoice/invoiceSnapshot.util.ts` | Snapshot gift fields |
| `src/utils/Invoice/invoicePdf.util.ts` | Print gift lines |
| `src/app/api/user/orders/route.ts` | Body, address snapshot, gift validation |
| `src/app/api/user/checkout/profile/route.ts` | Save contact fields only, new `profile_completed` |
| `src/app/api/auth/profile/update-profile/route.ts` | Stop address writes, new `profile_completed` |
| `src/app/api/admin/payments/route.ts` | Select and map gift fields |
| `src/app/(components)/Pages/CartClient.tsx` | New checkout flow |
| `src/app/(components)/Pages/CheckoutProfileModal.tsx` | Name and phone only |
| `src/app/(components)/Pages/ConfirmAddressModal.tsx` | Removed after the picker replaces it |
| `src/app/(components)/Pages/Dashboard/ProfileClient.tsx` | AddressBook section, address fields removed from edit |
| `src/app/(components)/Pages/Dashboard/OrdersClient.tsx` | Gift badge and phone labels |
| `src/app/(components)/Pages/Manager/ManagerOrdersClient.tsx` | Gift badge and phone labels |
| `src/app/(components)/Pages/Admin/AdminPaymentsClient.tsx` | Gift badge and phone lines |
| `src/i18n/messages/en.json`, `hi.json` | New checkout, address and gift copy |

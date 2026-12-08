# User Manager (`/admin/user-manager`)

Admin-only screen that lists every registered account and controls staff access by
changing `users.role`, and trust-and-safety by changing `users.status`. Reached from
the navbar's Admin section (`User Manager`, role `admin` and above).

## Files

| File                                                     | Purpose                                                                                              |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `src/app/[locale]/admin/user-manager/page.tsx`           | Route shell and page metadata                                                                        |
| `src/app/(components)/Pages/Admin/UserManagerClient.tsx` | List UI, filters, pagination, role and status selects, contact modal — copy lives in the `admin.users` namespace |
| `src/app/(components)/utils/ContactModal.tsx`            | Reusable Call / WhatsApp popup for a selected phone number                                           |
| `src/app/(components)/utils/ConfirmDialog.tsx`           | Shared confirmation panel used before a suspend / ban                                               |
| `src/app/api/admin/users/route.ts`                       | `GET` — searchable, filterable, paginated user list                                                  |
| `src/app/api/admin/users/[userId]/route.ts`              | `PATCH` — role change, status change (ban / suspend / reactivate)                                    |
| `src/utils/zod/admin/userManager.zod.ts`                 | `USER_ROLES`, `USER_STATUSES`, `userUpdateSchema`                                                    |

## Roles

`customer < manager < admin < super_admin`. Selecting **Customer (no access)** is how
staff access is removed; the explicit **Remove access** button does the same in one
click.

Guards enforced by `PATCH`:

- A user can never change their own role (409).
- Only a `super_admin` may change the role of an existing `admin` or `super_admin`.
- Only a `super_admin` may promote anybody to `super_admin`.
- The last remaining `super_admin` cannot be demoted (409).
- A role that already matches returns `200` with `Role unchanged` and writes nothing.

The API uses `requireAdmin`, so a `manager` gets `403` even if they open the URL
directly.

## Status

`active` / `inactive` / `banned` live in `users.status`, and the rest of the app
already enforces them: credentials login throws `account_banned` / `account_inactive`,
Google sign-in redirects with `account_banned`, `requireRole` answers `403`, and the
proxy treats a non-active token as logged out. `PATCH /api/admin/users/[userId]` is
what actually writes the column.

The row's status select does the work; reactivating is one click, while choosing
`inactive` or `banned` goes through the shared `ConfirmDialog` first.

Guards enforced by `PATCH`:

- A user can never change their own role **or** status (409).
- Only a `super_admin` may change the status of an existing `admin` or `super_admin`.
- The last **active** `super_admin` cannot be suspended or banned (409).
- A status that already matches writes nothing and returns `200` with `No changes`.
- Setting `inactive` or `banned` deletes every `user_sessions` row of that account, so
  the ban takes effect immediately instead of waiting for the JWT to expire. Reactivating
  does not create sessions — the user signs in again normally.

## What the screen shows

- Stored profile photo with initials fallback, display name, email, clickable phone
  (always shown in its stored `+91XXXXXXXXXX` form via `formatIndianPhone`), role,
  status, profile-completion badge, password badge, verified mark and join date.
- Clicking a phone number opens the shared contact modal with Call and WhatsApp
  actions for that number.
- Accounts are sorted A-Z by display name.
- Facet counts for roles and statuses, total account count.
- Filters: free-text search (name, email, phone), role, status; 25 per page.
- The caller's own row is marked "(you)" and its controls are disabled.

## Audit trail

Every accepted role change writes a `ROLE_CHANGED` row in `audit_logs`
(`entity_type = 'USER'`) with `{ from, to, email }` metadata, visible in
`/admin/audit-logs`. Every accepted status change writes a matching
`STATUS_CHANGED` row with the same metadata shape.

A role change that succeeds while its audit insert fails still returns success, so
the trail can be **incomplete**. That gap is not silent: the service counts it and
`/admin/audit-logs` shows an "N actions succeeded without an audit row" banner
(with the last failure time and the recent events) above the entries. Read it
before trusting a quiet log.

## Notes

- `carts.session_id` remains reserved and unused. Both writes here revoke sessions: a
  role change and a status change each delete that account's `user_sessions` rows.
- **A stale token cannot keep the old authority.** Both writes also bump
  `users.role_version` (`role_version = role_version + 1`, never a timestamp compare).
  The NextAuth `jwt` callback re-reads that column and keeps the token's role/status
  claims only while the two match, so a demoted manager is a customer on the next
  request instead of at the end of the six-month token window. Details live in
  `README_AUTH_SESSIONS.md` → _Token freshness_.
- Runtime behaviour (sign-in, hitting the API, 403/409 paths) is manually tested by
  the owner, per `README_GENERIC_PROJECT_INSTRUCTIONS.md`.

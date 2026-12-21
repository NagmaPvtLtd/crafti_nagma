# Profile menu pending counters (nav counts)

The profile menu shows a rose count bubble on the right side of certain rows,
styled like the cart counter. It appears in **both** menu surfaces:

- **Desktop** — the profile dropdown in the navbar (`MenuItem`).
- **Mobile** — the full-screen menu opened from the navbar (`MobileLink`),
  including when the avatar is tapped.

Counts are not rendered on page load. They are fetched fresh from
`GET /api/user/nav-counts` every time either menu opens, so the numbers are
current each time the user looks at them. A count of `0` hides its badge;
counts above `99` display `99+`.

## Files

| File                                           | Purpose                                                                                                                                                                 |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ----------------------------------------------------------------------------------------------------------------------------- |
| `src/utils/NavCounts/navCounts.config.ts`      | The single registry of counters. Each entry has `href`, `minRole` and one read-only `sql` query returning one `total` column.                                           |
| `src/utils/NavCounts/navCounts.util.ts`        | `loadNavCounts(pool, role)` filters the registry by role rank, runs each query, and returns `Record<href, number>` (0 on empty or failed query).                        |
| `src/app/api/user/nav-counts/route.ts`         | `GET` endpoint behind `requireAuth()`. Returns `{ ok: true, counts }` for the signed-in user's role with `Cache-Control: no-store`. Customers receive `{ counts: {} }`. |
| `src/app/(components)/Navbar/useNavCounts.ts`  | Client hook. Fetches `/api/user/nav-counts` only while `enabled` is true (a menu is open). Failures keep the last counts / hide badges.                                 |
| `src/app/(components)/Navbar/CountBadge.tsx`   | The rose bubble rendered on the right of a menu row; returns `null` when count is missing or `<= 0`.                                                                    |
| `src/app/(components)/Navbar/NavbarClient.tsx` | Computes `menuOpen = userMenuOpen                                                                                                                                       |     | mobileOpen`, calls `useNavCounts(Boolean(user) && menuOpen)`, and passes `navCounts[link.href]`into`MenuItem`and`MobileLink`. |
| `src/app/(components)/Navbar/navLinks.ts`      | Defines `NavLink.href` and which role sees each section (`MANAGER_LINKS`, `ADMIN_LINKS`, etc.). The counter `href` MUST match a link here.                              |
| `src/utils/Auth/Auth.requireRole.util.ts`      | Exports `ROLE_RANK` and `hasRoleAtLeast(role, minimum)`, used to gate counters by role: `customer` < `manager` < `admin` < `super_admin`.                               |

## What each counter currently does

| Href                            | `minRole` | Query meaning                                                                                                  |
| ------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------- |
| `/manager/orders`               | `manager` | Orders whose `order_status` is not `delivered`, `cancelled`, or `rejected` (still in flight).                  |
| `/manager/cancellation-refunds` | `manager` | Orders with `order_refunded = TRUE` and `payment_status <> 'refunded'` (manual refund still pending).          |
| `/admin/suggestions`            | `admin`   | Suggestions whose `status <> 'completed'`.                                                                     |
| `/admin/reviews`                | `admin`   | Reviews with `is_hidden = 1` and `variant_id IS NOT NULL` (the review manager's pending / unapproved backlog). |

Role rules mirror the nav lists: `MANAGER_LINKS` rows are visible to manager,
admin and super admin; `ADMIN_LINKS` rows are visible to admin and super admin.
`getSectionsForRole()` in `navLinks.ts` and `hasRoleAtLeast()` are the source
of truth — do not duplicate role checks on the client.

Relevant schema facts:

- `orders.order_status` ENUM: `pending`, `accepted`, `crafting_in_progress`,
  `slight_delay`, `almost_done`, `shipped`, `delivered`, `cancelled`, `rejected`.
- `orders.order_refunded` is set TRUE when a cancelled/rejected paid order
  needs a manual UPI refund. Completing the refund sets
  `orders.payment_status = 'refunded'` (the flag itself stays TRUE), so a
  "pending" refund must filter `payment_status <> 'refunded'`.
- `suggestions.status`: `pending`, `considered`, `approved`, `completed`.
- `product_reviews.is_hidden = 1` means the review is pending / unapproved and
  hidden from the storefront. The review manager only lists rows with
  `variant_id IS NOT NULL`.

## Adding a new nav counter

1. Pick the target `NavLink.href` from
   `src/app/(components)/Navbar/navLinks.ts` (create the `NavLink` first if
   the page is new; counters only attach to existing nav rows).
2. Add one object to `NAV_COUNT_DEFINITIONS` in
   `src/utils/NavCounts/navCounts.config.ts`:

   ```ts
   {
     href: "/manager/some-page",
     minRole: "manager",
     sql: `SELECT COUNT(*) AS total
             FROM some_table
            WHERE some_state = 'pending'`,
   }
   ```

   Requirements for `sql`:
   - Read-only `SELECT` only.
   - Returns exactly one row with one numeric column alias `total`.
   - Use a top-level `COUNT(*) AS total` (or equivalent) — the loader reads
     `rows[0].total` and coerces with `Number(...)`.
   - Do not include `?` placeholders unless `loadNavCounts` is extended to
     pass parameters; current definitions are parameterless.

3. No client changes are needed. `NavbarClient` looks up
   `navCounts[link.href]` for every row, and the API includes every definition
   whose `minRole` the signed-in role satisfies. The badge shows on desktop
   and mobile automatically.
4. Add a row to the "What each counter currently does" table above (present
   tense, describing current behaviour) and update this doc if the flow
   changes.

## Editing or removing a counter

- **Change the rule:** edit that entry's `sql` in `navCounts.config.ts`.
- **Change who sees it:** edit `minRole` (must stay in step with the role
  that can open the target page, see the nav-list guard table in
  `README_API_STRUCTURE.md`).
- **Move it to another row:** change `href` to the other link's `href`.
- **Remove it:** delete the entry from `NAV_COUNT_DEFINITIONS` and remove its
  row from this doc. Leaving a stale entry only wastes a query; it cannot
  break the menu because unknown hrefs are simply ignored by the client.

## Response contract

`GET /api/user/nav-counts` (auth required, `no-store`) returns:

```json
{ "ok": true, "counts": { "/manager/orders": 3, "/admin/suggestions": 1 } }
```

- Keys are the `href` strings from the registry, not page labels, so renaming
  a menu label does not affect badges.
- Every allowed definition appears with a number (0 when there are no pending
  items). The client hides badges for `<= 0`.
- A failing individual query is logged as `[NAV COUNTS] failed for <href>` and
  reported as `0`; the rest of the menu still works.
- `401` for guests / expired sessions; `500` with `SERVER_ERROR` only if the
  database pool itself cannot be reached.

## Verifying a change

- Type-check and lint the touched files:
  `npx tsc --noEmit` and `npx eslint <files>`.
- Sign in as a staff role, open the desktop profile dropdown and the mobile
  menu, and confirm the badge appears on the right of the intended row, hides
  at 0, and caps at `99+`.
- Change a record's state (e.g. mark the last pending order delivered) and
  reopen the menu to confirm the count refreshes on open.
- Sign in as a role below `minRole` (e.g. manager for an `admin` counter) and
  confirm the counter key is absent from the API response and no badge shows.

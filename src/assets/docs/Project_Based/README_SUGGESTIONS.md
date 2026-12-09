# Suggestions (`/suggestions`, `/admin/suggestions`)

A one-way inbox for customers. A signed-in customer writes one message and sends it; it lands
in the admin inbox as `pending` and the customer is done. The admin can move it between four
states and delete it. Nothing else happens — there is no reply, no notification and no
customer-facing list of what was sent.

The page itself is **public**. A visitor without an account can open it and write, but the
message is only accepted from an account: pressing send parks the text in the browser, sends
them through `/login`, and posts it on the way back.

## Product decisions

- **Accounts only.** `suggestions.user_id` is `NOT NULL` and `POST /api/user/suggestions`
  requires a session. A guest can write, but nothing is stored until they are signed in.
- **The customer gets no read path.** `POST` returns `ok` and a timestamp, never the row id, and
  no route lists a customer's own suggestions. There is no "my submissions" screen, no status
  chip and no email.
- **Four statuses, freely movable.** `pending`, `considered`, `approved`, `completed` are peers.
  Any status can replace any other in either direction, and there is no lock and no state
  machine beyond `audit_logs`.
- **Identity is live, never snapshotted.** Name, picture, email and phone are read from `users`
  at request time. The foreign key cascades, so deleting the account deletes its suggestions —
  the inbox never holds a message whose sender no longer exists.
- **Admin-only.** `requireAdmin` guards every admin route, so a `manager` who opens the URL
  directly sees the page shell and every request answers `403`.

## Files

| File                                                                  | Purpose                                                              |
| --------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `src/app/[locale]/suggestions/page.tsx`                                | Public route shell; `getServerSession` decides the `isSignedIn` prop, `generateMetadata` builds the SEO tags |
| `src/app/[locale]/suggestions/opengraph-image.tsx`                      | 1200×630 Open Graph card, rendered with `renderOG` and the `suggestions` copy |
| `src/app/(components)/Pages/Dashboard/SuggestionFormClient.tsx`        | The form, the guest draft, the counter and the thank-you panel — copy in `dashboard.suggestions` |
| `src/app/[locale]/admin/suggestions/page.tsx`                          | Admin route shell and page metadata                                  |
| `src/app/(components)/Pages/Admin/SuggestionManagerClient.tsx`         | Inbox list, filters card (search + status filter), paging, per-row status chips, delete — copy in `admin.suggestions` |
| `src/app/api/user/suggestions/route.ts`                                | `POST` — store one suggestion                                        |
| `src/app/api/admin/suggestions/route.ts`                               | `GET` — searchable, filterable, paginated inbox                      |
| `src/app/api/admin/suggestions/[suggestionId]/route.ts`                | `PATCH` — status change; `DELETE` — hard delete                      |
| `src/types/Suggestion/suggestion.types.ts`                             | `SuggestionStatus` and the admin payload types                       |
| `src/utils/zod/suggestion/suggestion.zod.ts`                           | `SUGGESTION_STATUSES`, `suggestionCreateSchema`, `suggestionStatusSchema`, `suggestionListQuerySchema`, `suggestionParamsSchema` |
| `src/i18n/routing.ts`                                                  | `"/suggestions"` in `LOCALE_SCOPED_PREFIXES`, so `/hi/suggestions` renders |
| `src/lib/Database/Migrations/20261209110539361_suggestions.sql`        | Table, indexes and the `SUGGESTION` audit entity type                 |

## Data model

`suggestions`: `id CHAR(40) PK`, `user_id CHAR(40) NOT NULL`, `message VARCHAR(2000) NOT NULL`,
`status ENUM('pending', 'considered', 'approved', 'completed') NOT NULL DEFAULT 'pending'`,
`created_at DATETIME NOT NULL`, `updated_at DATETIME NULL`, `updated_by CHAR(40) NULL`.

- `user_id` is required and `ON DELETE CASCADE`, so a suggestion cannot outlive the account that
  sent it. `updated_by` stays nullable with `ON DELETE SET NULL` — it records whoever last moved
  the status, and that is allowed to be nobody.
- `idx_suggestions_status_created` serves the status filter, `idx_suggestions_created`
  the newest-first listing, `idx_suggestions_user_created` the once-per-24-hour count.
- `audit_logs.entity_type` gained `'SUGGESTION'`, appended after `'GLOBAL_VALUE'`.

The table is mirrored in `src/lib/Database/Dump/LATEST_SCHEMA.sql`.

## API

### `POST /api/user/suggestions`

Any signed-in user. Body is strict: `{ message }` only, trimmed, 10–2000 characters, so a
`userId`, `id` or `status` in the body is a `400`. The author comes from the session and
`status` is left to the column default. A rolling 24-hour cap of **10** messages per
account answers `429 DAILY_LIMIT`; `created_at` is compared against the same UTC clock
`getCurrentDateTime()` writes with, so the window cannot be doubled either side of
midnight. Success is `201 { ok: true, createdAt }` — no id.

A guest never reaches this handler. The page parks the text and the login round trip happens
first; without a session the route answers `401` before it looks at the body.

There is **no `GET` on this path.** A read route is the first half of a "my submissions"
screen, which this feature does not have. Do not add one without a product decision.

### `GET /api/admin/suggestions`

`requireAdmin`. Query: `search` (message, display name, email, phone; max 100), `status`
(one of the four), `page` (1–10000), `limit` (1–50, default 20). Blank query values are
treated as absent. The join to `users` is an `INNER JOIN`, which is safe because `user_id` is
required and the key cascades. Rows are ordered `s.created_at DESC, s.id DESC`.

The response also carries whole-table `counts` (`all`, `pending`, `considered`, `approved`,
`completed`) computed ignoring both filters. The screen does not show them; the field stays
in the payload for the API's own tests.

### `PATCH /api/admin/suggestions/[suggestionId]`

`requireAdmin`. Body is strict: `{ status }`. The row is read `FOR UPDATE` inside a
transaction and compared with the requested status. The same status answers
`200 { ok: true, changed: false }` and writes nothing — not even an audit row. A real
change writes `status`, `updated_at` and `updated_by`, plus one `STATUS_CHANGED` /
`SUGGESTION` audit row, and commits them together.

### `DELETE /api/admin/suggestions/[suggestionId]`

`requireAdmin`. Hard delete inside a transaction, then one `DELETE` / `SUGGESTION` audit
row whose description carries a one-line excerpt (80 characters), never the whole
message. An audit failure after the delete does not fail the request. `404` when the row
is already gone.

## Screens

**Customer, signed in** (`/suggestions`): eyebrow back to `/dashboard`, title, one textarea, a
live `count / max` counter and a send button. The counter and the length checks use JavaScript
string length, exactly what zod validates, so the number on screen can never be lower than the
number the server sees. Submit validates locally first, then `POST`s; success swaps the form for
a thank-you panel with **Send another**, which returns to a blank form.

**Customer, guest** (`/suggestions`): the same card, with "Back to home", the greeting lead and
a button reading **Submit your Suggestion**. Pressing it validates first, parks the text and pushes
`/login?callbackUrl=<current path>` — locale included, so `/hi/suggestions` comes back Hindi.
The page container is `max-w-7xl`, like every other page. The textarea uses the shared
`inputClass` style from the add-product form. The counter sits alone on the right; there is
no length help text and no note under the button.

**Admin** (`/admin/suggestions`): the standard structure of the other admin pages —
`PageWrapper` + `max-w-7xl` container, header with refresh, then a filters card
(`rounded-2xl border-white/60 bg-white/85 backdrop-blur`) holding a full-width search
with the countdown ring and a clear button beside a plain status `<select>` — `All` plus
the four statuses, no chips. 25 rows per page, like the audit log. Each row shows the
stored picture or initials, display
name, clickable `mailto:` and `tel:` contact, the message with its line breaks intact, and
the four status chips — `Pending` → `Considered` → `Approved` → `Completed`, arrow
between each pair, the active one coloured and the rest plain — tapping any chip writes
that status. On desktop the chips run left to right under the message; on mobile they run
top to bottom at the top right of the row, above the delete button. A delete button sits
behind `ConfirmDialog`.
A status change paints the new chip immediately and rolls back on failure. A
`changed: false` answer means another admin got there first, so the screen reloads
instead of claiming the change. Changing a status while its filter is active removes the row
from the filtered list. Deleting the only row on a page steps back one page. A row with no
phone shows a muted "No phone" instead of a blank line, and a message longer than ~240
characters is clamped to three lines behind a **Show more / Show less** toggle. The filters
card shows a **Clear filters** button while a search or status is active, and the empty
filtered state offers the same reset. The relative time carries the full absolute time in
its `title`.

## The guest round trip

1. The guest writes, then presses **Submit your Suggestion**. The message passes the same validation a
   member's does, is stored in `sessionStorage` under `crafti:suggestion-draft` (with a
   timestamp) and the visitor is sent to `/login` with the current path as `callbackUrl`.
2. `sessionStorage` is deliberate: it survives the redirect, dies with the tab, and never
   shares one person's half-written message with a tab somebody else is using. A browser that
   refuses storage just loses the draft; the sign-in still happens.
3. After sign-in the visitor lands back on `/suggestions`, now with a session. The page reads
   the draft **once** — it is removed before the request goes out, so neither a refresh nor
   React's double-run in development can send the same text twice — restores it into the
   textarea and posts it. The thank-you panel appears as if they had sent it in one go.
4. A draft older than 24 hours, or one that no longer passes the length rules, is dropped
   instead of sent. If the resumed send fails, the text stays in the box with the error, so a
   retry costs nothing.

A session that expires while the tab sits open takes the same path: the `401` parks the text
and sends the visitor through login, and the message is posted on the way back.

## Entry points

- Navbar: `Suggestions` in the customer section (`menu.suggestions`) and `Manage
  Suggestions` in the Admin section (`menu.manageSuggestions`), both with the `Lightbulb`
  icon. The customer link points at `/suggestions`, not at a dashboard sub-page, because the
  page is public.
- Account hub: a fifth card in `src/app/[locale]/dashboard/page.tsx`
  (`dashboard.home.suggestionsTitle` / `suggestionsBody`).
- `src/app/sitemap.ts`: `/suggestions` is listed with its `en` / `hi` / `x-default` alternates,
  priority `0.5`, like `/contact` — the page itself is public.

## SEO and social cards

- `generateMetadata` calls `buildPageMetadata({ locale, path: "/suggestions", … })`, so the
  page gets an absolute title, a canonical URL, the `en` / `hi` / `x-default` hreflang set,
  Open Graph and Twitter tags — the same helper every public page uses, which is what keeps
  the canonical and the card from disagreeing.
- Copy lives in the `suggestions` namespace: `metaTitle`, `metaDescription` and the
  `eyebrow` the card prints above the headline.
- `opengraph-image.tsx` renders through the shared `renderOG`, so the card matches
  `/about` and `/contact` — same gradient, type scale and brand line. Next serves it as
  `/[locale]/suggestions/opengraph-image` and links it from the page's metadata.
- The page is indexable: `robots.ts` only hides the private areas (dashboard, cart, admin,
  manager, login), and none of those prefixes match `/suggestions`. `/suggestions` also sits in
  the explicit `allow` list beside `/contact`, so the page stays crawlable even if a broad
  disallow is added later. `/hi/suggestions` is a real route because `"/suggestions"` is in
  `LOCALE_SCOPED_PREFIXES`.
- The page also carries a `WebPage` JSON-LD block (name, locale-aware URL, `isPartOf` the
  site), the same way `contact` carries its structured data.
- The footer links to `/suggestions` from the Help column (`footer.suggestions`), like
  `contact`, so every public page hands visitors and crawlers a path to it.

## Limits and guards

- `src/proxy.ts` has a rule above the generic `/api/user` one: `/api/user/suggestions`,
  10 requests per minute, 5-minute block, `fallback: "closed"` so a Redis outage cannot
  turn it into a spam cannon. First match wins, which is why the order matters.
- The daily cap in the route is a second, slower limit (10 per rolling 24 hours).
- The page has no guard and the API has one — that split is the whole design. A page that reads
  the session cannot be a way in.

## Audit trail

Only admin actions write rows: `STATUS_CHANGED` and `DELETE`, both
`entity_type = 'SUGGESTION'` with `{ from, to, submitterEmail, excerpt }` (plus
`wasStatus` on a delete). The submitter's own `POST` writes no audit row — the
suggestion is the record. Everything appears in `/admin/audit-logs`.

## Deliberate omissions

No replies, no email, no notification, no "my submissions" page, no status shown to the
customer, no soft delete, no restore, no bulk actions and no ordering by anything other
than newest first. Each of those needs a product decision, not a refactor.

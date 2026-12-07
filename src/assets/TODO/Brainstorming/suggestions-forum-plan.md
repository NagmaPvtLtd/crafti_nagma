# Suggestions Forum — implementation plan

A logged-in idea board where customers post "please add / please fix / this would be nicer"
suggestions, vote on each other's, and see the studio's answer (planned, in progress, shipped,
declined). Admins moderate from a matching screen under `/admin`.

This document is the plan only — nothing here is implemented yet.

---

## 0. Product decisions (why it looks like this)

| Decision                                                     | Choice                                                                                                              | Reason                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who may read                                                 | Any **active signed-in user** (customers, staff)                                                                    | The brief is "logged-in user can only enter". A public board is a later marketing decision, not part of this.                                                                                                                                                                                                                                                       |
| Where the page lives                                         | `/dashboard/suggestions` (detail: `/dashboard/suggestions/[suggestionId]`)                                          | `src/proxy.ts` already guards the whole `/dashboard` prefix for any active user, `CUSTOMER_LINKS` already feeds the navbar and the dashboard hub, and a dashboard URL never lands in the sitemap or a crawl. A top-level `/suggestions` would need a new entry in `LOCALE_SCOPED_PREFIXES`, a new proxy guard and decide a public/private split for nothing gained. |
| Vote model                                                   | One vote per user per suggestion, toggleable                                                                        | Simple, abuse-resistant through the primary key. No downvotes in v1 — a small handmade studio gets more value from "me too" than from scoring.                                                                                                                                                                                                                      |
| Who sees identity                                            | Admins see the author; other shoppers see the author's snapshot name, or "Anonymous" when the poster ticked the box | Someone may want to suggest a feature without their name on a board. Moderation still needs the account.                                                                                                                                                                                                                                                            |
| Suggestions are never deleted by their author once moderated | Author can soft-delete only while `status = 'open'`                                                                 | Keeps votes meaning something. Admin can hide/delete for abuse.                                                                                                                                                                                                                                                                                                     |
| Where moderation lives                                       | `/admin/suggestions` + `/api/admin/suggestions`                                                                     | Mirrors the review manager (admin-only nav list, `requireAdmin`).                                                                                                                                                                                                                                                                                                   |
| Comments / threads                                           | **Phase 2**, not v1                                                                                                 | A suggestion board works with votes + a status and admin note. Threads double the surface (moderation, spam, depth) and can be added without a schema rewrite because `suggestion_updates` already carries a `note`.                                                                                                                                                |

Status lifecycle:

```
open ──▶ under_review ──▶ planned ──▶ in_progress ──▶ shipped
  │            │
  └────────────┴──────▶ declined
  └───────────────────▶ duplicate   (admin note points at the original)
```

Categories: `feature`, `improvement`, `bug`, `content`, `other`.

---

## 1. Data model

New migration: `src/lib/Database/Migrations/20261208120000000_suggestions_forum.sql`
(timestamp sorts after `20261207112927391`; follow `README_MIGRATIONS.md` — one change per
statement, no `AFTER` on a fresh column, no transaction, append-only).

```sql
-- ---------------------------------------------------------------------------
-- Suggestions board: customer ideas, their votes, and the moderation history.
-- Anonymous posts keep user_id (moderation) and hide it from every public read.
-- ---------------------------------------------------------------------------

CREATE TABLE suggestions (
    id CHAR(40) NOT NULL PRIMARY KEY,
    user_id CHAR(40) DEFAULT NULL,
    author_name VARCHAR(150) NOT NULL,
    is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
    title VARCHAR(120) NOT NULL,
    body TEXT NOT NULL,
    category ENUM('feature', 'improvement', 'bug', 'content', 'other')
        NOT NULL DEFAULT 'feature',
    status ENUM(
        'open',
        'under_review',
        'planned',
        'in_progress',
        'shipped',
        'declined',
        'duplicate'
    ) NOT NULL DEFAULT 'open',
    admin_note VARCHAR(1000) DEFAULT NULL,
    is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    KEY idx_suggestions_status_created (status, created_at),
    KEY idx_suggestions_user (user_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE suggestion_votes (
    suggestion_id CHAR(40) NOT NULL,
    user_id CHAR(40) NOT NULL,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (suggestion_id, user_id),
    KEY idx_suggestion_votes_user (user_id),
    FOREIGN KEY (suggestion_id) REFERENCES suggestions(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE suggestion_updates (
    id CHAR(40) NOT NULL PRIMARY KEY,
    suggestion_id CHAR(40) NOT NULL,
    from_status ENUM(
        'open',
        'under_review',
        'planned',
        'in_progress',
        'shipped',
        'declined',
        'duplicate'
    ) DEFAULT NULL,
    to_status ENUM(
        'open',
        'under_review',
        'planned',
        'in_progress',
        'shipped',
        'declined',
        'duplicate'
    ) NOT NULL,
    note VARCHAR(1000) DEFAULT NULL,
    created_by CHAR(40) DEFAULT NULL,
    created_at DATETIME NOT NULL,
    KEY idx_suggestion_updates_suggestion (suggestion_id, created_at),
    FOREIGN KEY (suggestion_id) REFERENCES suggestions(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

ALTER TABLE audit_logs
MODIFY COLUMN entity_type ENUM(
    'USER', 'CATEGORY', 'PRODUCT', 'VARIANT', 'OPTION', 'OPTION_VALUE',
    'PERSONALIZATION', 'FEATURE', 'CARE_INSTRUCTION', 'GIFT_INCLUDED',
    'IMAGEKIT_FILE', 'CART', 'CART_ITEM', 'ORDER', 'ORDER_ITEM', 'PAYMENT',
    'TAG', 'SYSTEM', 'PRODUCT_REVIEW', 'SUGGESTION'
) NOT NULL;
```

Notes:

- `author_name` is a **snapshot** taken at creation (same idea as the order-category snapshots),
  so a rename or a deleted account never changes who posted it. `is_anonymous` decides whether
  the public read sends it at all.
- `user_id` is `ON DELETE SET NULL`, so an account removal keeps the idea (and its votes) rather
  than erasing history.
- Vote count is **never stored**. `COUNT(*)` over `suggestion_votes` is cheap at this volume and
  cannot drift the way a denormalised counter does (the classic double-vote bug becomes a
  unique-key violation instead of a wrong number).
- Same migration must be mirrored into `src/lib/Database/Dump/LATEST_SCHEMA.sql` (golden rule 4).
- `AuditEntityType` in `src/types/AuditLog/auditLog.types.ts` gains `"SUGGESTION"`.

New types file: `src/types/Suggestion/suggestion.types.ts`

```ts
export type SuggestionCategory =
  | "feature"
  | "improvement"
  | "bug"
  | "content"
  | "other";
export type SuggestionStatus =
  | "open"
  | "under_review"
  | "planned"
  | "in_progress"
  | "shipped"
  | "declined"
  | "duplicate";

export interface SuggestionView {
  id: string;
  title: string;
  body: string;
  category: SuggestionCategory;
  status: SuggestionStatus;
  adminNote: string | null;
  isPinned: boolean;
  /** Snapshot name, or null when the poster chose to stay anonymous. */
  authorName: string | null;
  isMine: boolean;
  votedByMe: boolean;
  voteCount: number;
  createdAt: string;
  updatedAt: string | null;
}

export interface SuggestionListResponse {
  ok: true;
  generatedAt: string;
  query: {
    search: string;
    status: SuggestionStatus | null;
    category: SuggestionCategory | null;
    sort: "top" | "new";
    mine: boolean;
    page: number;
    limit: number;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  counts: {
    open: number;
    planned: number;
    inProgress: number;
    shipped: number;
  };
  suggestions: SuggestionView[];
}
```

New schema file: `src/utils/zod/suggestion/suggestion.zod.ts`

- `suggestionCreateSchema` — `title` trimmed 8–120, `body` trimmed 20–2000,
  `category` enum, `isAnonymous` boolean default false.
- `suggestionListQuerySchema` — `search` ≤ 60, `status`/`category` enums optional,
  `sort` `"top" | "new"` default `"top"`, `mine` boolean coercion, `page` 1–10000,
  `limit` 1–50 default 10 (same shape as `reviewListQuerySchema`).
- `suggestionModerateSchema` — `status` enum optional, `adminNote` trimmed ≤ 1000 optional,
  `isPinned` boolean optional, `isHidden` boolean optional, with a refine requiring at least
  one key.

Shared read helper: `src/utils/Suggestion/suggestion.util.ts`
(`loadSuggestionList(conn, viewer, query)` and `loadSuggestion(conn, viewer, id)`) so the user
list, the user detail and the admin list all build rows the same way. Keep the vote join and
the `isMine`/`votedByMe` flags in one place.

---

## 2. API

Every handler follows the house order: **guard → zod `safeParse` → `getPool()` →
`try / catch / finally { conn.release() }`**, `getCurrentDateTime()` for timestamps,
`generateULID("sug" | "sugv" | "supd")` for ids, `apiError(status, CODE, message)` for branchable
failures, `invalidInput()` for 400s, `Number(...)` on every aggregate, `Cache-Control: no-store`
on every read (it is per-user data).

### 2.1 Customer routes — `/api/user/suggestions`

Proxy already requires a session for `/api/user/*`; `requireAuth()` inside is still mandatory
because it is the trusted source of `guard.session.user.id`.

| Route                                            | Notes                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/user/suggestions`                      | Filters: `status`, `category`, `search`, `mine`, `sort=top\|new`, `page`, `limit`. Excludes `is_hidden = 1` unless the row is the viewer's own. Joins the viewer's vote. Counting subquery for `voteCount`. `counts` = open / planned / in-progress / shipped totals (unfiltered by `status`, so the chips keep their numbers). no-store. |
| `GET /api/user/suggestions/[suggestionId]`       | One suggestion + its `updates` timeline (`fromStatus`, `toStatus`, `note`, `createdAt`, admin name). 404 when hidden and not the author's.                                                                                                                                                                                                |
| `POST /api/user/suggestions`                     | Body from `suggestionCreateSchema`. Daily cap (see §5). `author_name` snapshot from `COALESCE(full_name, 'first last', email)`. Inserts the row + an initial `suggestion_updates` row (`from_status = NULL`, `to_status = 'open'`) in one transaction. Returns the created `SuggestionView`.                                              |
| `POST /api/user/suggestions/[suggestionId]/vote` | Toggle. `INSERT` → `voted: true`; `ER_DUP_ENTRY` (via `isDuplicateEntry`) → `DELETE` and `voted: false`. 409 `HIDDEN` when the suggestion is hidden. Returns `{ ok, voted, voteCount }` so the client can settle the optimistic button. No audit row (a vote is not an admin action).                                                     |
| `DELETE /api/user/suggestions/[suggestionId]`    | Own row only, `status = 'open'` only, otherwise 409 `LOCKED`. Hard delete (cascades votes and updates). `403` for someone else's id.                                                                                                                                                                                                      |

Deliberately **not** in v1: editing a suggestion, comments, downvotes, attachments/screenshots.
(Attachments would reuse `imagekit_files` with a new `file_purpose`, which means touching the
CHECK constraints again — worth its own ticket.)

### 2.2 Admin routes — `/api/admin/suggestions`

`requireAdmin()`; proxy gates the group already.

| Route                                          | Notes                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/admin/suggestions`                   | Same list + `isHidden` rows + the real author (`id`, `name`, `email`, `isAnonymous`) + `updates` count. Filters: `status`, `category`, `search`, `hidden`, `sort`, `page`, `limit`. Facet counts per status for the header chips.                                                                                            |
| `PATCH /api/admin/suggestions/[suggestionId]`  | `suggestionModerateSchema`. Writes `status`, `adminNote`, `isPinned`, `isHidden`; appends a `suggestion_updates` row **only when the status actually changed**; audits `STATUS_CHANGED` / `SUGGESTION` with `{ from, to, note, email }` metadata. `No changes` early return, exactly like `PATCH /api/admin/users/[userId]`. |
| `DELETE /api/admin/suggestions/[suggestionId]` | 409 while it still has votes? **No** — deleting a suggestion removes votes by definition, and the admin action is the exceptional path. Cascade it, audit with `DELETE /SUGGESTION` including the title and vote count in the description.                                                                                   |

One page → one client component → one API tree: the admin screen uses `/api/admin/suggestions`,
never the user route.

---

## 3. Pages, components and navigation

| Path                                                              | Change                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/[locale]/dashboard/suggestions/page.tsx`                 | New. Server shell: `generateMetadata()` with `t("dashboard.suggestions.metaTitle")` + `robots: { index: false, follow: false }` (private page), renders `<SuggestionsClient />`.                                                                     |
| `src/app/[locale]/dashboard/suggestions/[suggestionId]/page.tsx`  | New. Same shell, passes `suggestionId`; `notFound()` on a malformed id.                                                                                                                                                                              |
| `src/app/(components)/Pages/Dashboard/SuggestionsClient.tsx`      | New. List + composer + vote + filters (details in §4).                                                                                                                                                                                               |
| `src/app/(components)/Pages/Dashboard/SuggestionDetailClient.tsx` | New. One suggestion, vote button, status timeline, admin note.                                                                                                                                                                                       |
| `src/app/[locale]/admin/suggestions/page.tsx`                     | New. `metadata = { title: "Suggestions · Crafti Nagma" }` like the other admin pages.                                                                                                                                                                |
| `src/app/(components)/Pages/Admin/SuggestionManagerClient.tsx`    | New. Moderation queue.                                                                                                                                                                                                                               |
| `src/app/(components)/Navbar/navLinks.ts`                         | Add `{ href: "/dashboard/suggestions", label: "Suggestions", labelKey: "suggestions", icon: Lightbulb }` to `CUSTOMER_LINKS`; add `{ href: "/admin/suggestions", label: "Suggestions", labelKey: "suggestions", icon: Lightbulb }` to `ADMIN_LINKS`. |
| `src/app/[locale]/dashboard/page.tsx`                             | Add a fifth card to `SECTIONS` (`/dashboard/suggestions`, `Lightbulb`, `suggestionsTitle`, `suggestionsBody`).                                                                                                                                       |
| `src/proxy.ts`                                                    | Add two `RATE_LIMIT_RULES` entries (see §5). Nothing else: `/dashboard` and `/api/user`, `/api/admin` are already gated by prefix.                                                                                                                   |
| `src/i18n/messages/en.json`, `hi.json`                            | `dashboard.suggestions.*`, `admin.suggestions.*`, `menu.suggestions`. Parity enforced by `npm run i18n:check`.                                                                                                                                       |

Reuse, do not rebuild: `PageWrapper`, `SectionEyebrow`, `SectionDivider`, `ErrorState`,
`ConfirmDialog` (for the admin's destructive actions), `UserAvatar`, `useDebouncedValue`,
`SearchCountdownButton`, `formatDateTime`, `getApiErrorMessage`, `toast` from `react-hot-toast`.
No new dependency is needed.

---

## 4. UI / UX

### 4.1 `/dashboard/suggestions` — the board

```
┌ SectionEyebrow: Your account ─────────────────────────────────────────┐
│ Suggestions                          [ + New suggestion ]            │
│ Tell us what to make next — we read every one.                        │
├ stat strip: ● 128 ideas   ● 12 planned   ● 31 shipped   ● 3 yours      │
├ toolbar:  [search ideas…]  [All ▾ Open Planned Shipped]  [Top ▾]      │
├ list                                                                  │
│  ▲  42   Add a gift-wrap option at checkout            [planned]      │
│         12                         Aditi · 2 days ago   · 4 updates  │
│  ▲   8   Make the care guide printable                 [open]         │
│          3                         Anonymous · 5 days ago             │
└ pagination: Previous   1 / 4   Next                                   ┘
```

- **Card** (`<li>` inside a divided white/`backdrop-blur` list, matching `WishlistClient`):
  - Left: the vote control. A vertical pill — `ChevronUp` + `voteCount`, `aria-pressed` when
    voted, rose fill when voted, `disabled` while its own request is in flight. Optimistic:
    count and fill flip immediately, roll back on failure with an error toast.
  - Middle: title (semibold, `line-clamp-1`), body clamped to two lines (`line-clamp-2`), meta
    row = author snapshot or `t("anonymous")`, relative time via `formatDateTime`, and a
    `t("updateCount")` chip when the status timeline has entries.
  - Right: `status` pill (colour map: open=stone, under_review=amber, planned=sky,
    in_progress=violet, shipped=emerald, declined=rose, duplicate=stone) and a `category` pill.
  - The whole card is a link to the detail page; the vote button stops propagation.
- **Composer** (`SuggestionComposer`, a modal in the same style as `ContactModal`/`ConfirmDialog`):
  title input (counter `0/120`), textarea (counter, `rows={6}`), category select, an
  "Post anonymously" switch with the hint "Your name is hidden from other shoppers, not from
  us", and a footer with Cancel / Post. Client validation mirrors zod exactly; server field
  errors land under the field (`details.title[0]`), other errors in the inline rose callout as
  in `GlobalCategoriesClient`. `Escape` closes when not saving; focus goes to the title on open.
- **States**: skeleton list while loading; `ErrorState` with retry; empty state ("No ideas yet —
  yours can be the first") drawn like the dashboard's dashed card; "no matches" variant when a
  filter is active.
- **Search** debounces through `useDebouncedValue` with `SearchCountdownButton` (the same pair the
  admin screens use), and `Enter` runs it immediately.

### 4.2 `/dashboard/suggestions/[suggestionId]`

Header with back link, title, status/category pills, author + date, vote button on the right.
Body rendered as plain text with `whitespace-pre-line` — **never** `dangerouslySetInnerHTML`.
"Studio response" callout when `adminNote` is set. Then the timeline: one row per
`suggestion_updates` entry, newest last (vertical line, dot per status, note text, relative
date). Empty timeline falls back to "No updates yet".

### 4.3 `/admin/suggestions` — moderation queue

- Header stats: total, open, under review, planned, shipped, hidden.
- Filters: search, status, category, "include hidden", sort (newest first by default).
- Row: vote count, title, category, author (`UserAvatar` + name + email; an "anonymous" chip on
  anonymous posts so the admin knows the public view hides it), age, current status pill.
- Row actions: status `<select>` (same pattern as the user manager's status select — change is
  applied immediately, no confirmation for forward moves), "Add note" (inline textarea →
  `PATCH` with `adminNote`), pin toggle, hide/unhide toggle, delete via `ConfirmDialog`.
- Hiding or declining is never silent: the toast reports the API message and the list refetches.
- Every write is audited, so `/admin/audit-logs` shows the trail for free.

### 4.4 Copy (i18n keys to add)

`dashboard.suggestions`: `metaTitle`, `metaDescription`, `eyebrow`, `title`, `lead`,
`newSuggestion`, `searchPlaceholder`, `searchAria`, `searchTitle`, `filterStatus`, `filterSort`,
`allStatuses`, `sortTop`, `sortNew`, `countIdeas`, `countPlanned`, `countShipped`, `countMine`,
`status.*` (7), `category.*` (5), `anonymous`, `you`, `updateCount`, `voted`, `unvoted`,
`voteFailed`, `loading`, `loadFailed`, `errorTitle`, `emptyTitle`, `emptyBody`, `emptyAction`,
`noMatchTitle`, `noMatchBody`, `previous`, `next`, `composer.*` (title, titleHint, bodyHint,
bodyPlaceholder, categoryLabel, anonymousLabel, anonymousHint, cancel, submit, saving, created,
createFailed, charCount), `detail.*` (back, studioResponse, timelineTitle, timelineEmpty,
notFound).

`admin.suggestions`: `eyebrow`, `title`, `desc`, `refresh`, `loading`, `loadFailed`,
`errorTitle`, `searchPlaceholder`, `filterStatus`, `filterCategory`, `includeHidden`, `sortNew`,
`sortTop`, `status.*`, `category.*`, `anonymousBadge`, `hiddenBadge`, `pinnedBadge`,
`votes`, `author`, `age`, `actions`, `setStatus`, `noteLabel`, `notePlaceholder`, `saveNote`,
`noteSaved`, `updateFailed`, `pin`, `unpin`, `hide`, `unhide`, `delete`, `deleteTitle`,
`deleteBody`, `deleted`, `deleteFailed`, `emptyTitle`, `emptyBody`, `previous`, `next`.

`menu.suggestions` + `dashboard.home.suggestionsTitle` / `suggestionsBody`.

Both bundles, same tree — `npm run i18n:check` fails the build otherwise.

---

## 5. Security, abuse and limits

- **Auth**: page = proxy's `/dashboard` guard; API = `requireAuth()` / `requireAdmin()`. Every
  query is scoped by `user_id = guard.session.user.id` — a client-supplied user id is never read.
- **Ownership**: `DELETE` and "my hidden suggestion is still visible to me" both compare the
  session id; a mismatch is 403, not 404 (a 404 leaks nothing extra here, but the codebase uses
  403 for "yours to see").
- **Anonymity is presentation-only**: `user_id`, `author_name` and the audit row are always
  stored; only the public projection drops the name. Never add `isAnonymous` to the sort/filter
  keys.
- **Spam**:
  - Proxy rate limit — put these **before** the generic `/api/user` rule so the first match wins:

    ```ts
    { prefix: `${API_USER}/suggestions`,  maxRequests: 20, windowMs: 60_000, blockTimeMs: 5 * 60_000, fallback: "closed" },
    { prefix: `${API_ADMIN}/suggestions`, maxRequests: 60, windowMs: 60_000, blockTimeMs: 5 * 60_000 },
    ```

  - Route-level daily cap: `SELECT COUNT(*) FROM suggestions WHERE user_id = ? AND created_at >= ?`
    (last 24h) — 10 per day and 3 still `open`, answering 400 `DAILY_LIMIT` with a readable
    sentence. Counted before insert, inside the transaction.
  - No URLs allowed in `title`; the body keeps them (people legitimately paste a reference
    product link) but the renderer never linkifies.

- **XSS**: React escapes by default; the body is rendered as text. No `dangerouslySetInnerHTML`
  anywhere in this feature.
- **Race on votes**: primary key `(suggestion_id, user_id)`; `ER_DUP_ENTRY` is the un-vote path.
  Two taps in flight resolve to a consistent `{ voted, voteCount }` payload.
- **Hidden/declined rows** stay out of the customer list but remain readable by their author
  (so the answer is not lost) and by admins.
- **No-store**: every response, including errors, carries `Cache-Control: no-store` — a banned
  or signed-out user must not get a cached board.
- **Audit**: admin status/note/pin/hide/delete writes go through `auditLog.log(pool, …)` inside
  its own try/catch, with `AuditGap` surfaced by the existing audit page (no new work).

---

## 6. Build order (checklist)

**Phase 1 — data + read/write API**

1. [ ] Migration file (above) + mirror `LATEST_SCHEMA.sql`.
2. [ ] `AuditEntityType` gains `"SUGGESTION"`.
3. [ ] `src/types/Suggestion/suggestion.types.ts`.
4. [ ] `src/utils/zod/suggestion/suggestion.zod.ts`.
5. [ ] `src/utils/Suggestion/suggestion.util.ts` (list/detail builders).
6. [ ] `GET`/`POST /api/user/suggestions`, `GET /api/user/suggestions/[id]`,
       `POST …/[id]/vote`, `DELETE …/[id]`.
7. [ ] `GET`/`PATCH`/`DELETE /api/admin/suggestions/…`.
8. [ ] Proxy rate-limit rules.

**Phase 2 — customer UI**

9. [ ] `SuggestionsClient` + composer modal + cards/states/pagination.
10. [ ] `SuggestionDetailClient` + timeline.
11. [ ] Both page shells with `noindex` metadata.
12. [ ] Navbar link, dashboard hub card, `menu.*` copy.

**Phase 3 — admin UI**

13. [ ] `SuggestionManagerClient` (filters, status select, note, pin, hide, delete).
14. [ ] Admin page shell + `ADMIN_LINKS` entry.

**Phase 4 — finish**

15. [ ] `dashboard.suggestions.*` / `admin.suggestions.*` in `en.json` + `hi.json`.
16. [ ] `src/assets/docs/Project_Based/README_SUGGESTIONS.md` (tables, routes, guards, file map,
        manual QA) — every doc lives under `src/assets/docs`.
17. [ ] `npm run i18n:check`, `npx tsc --noEmit`, `npx eslint` on every touched file,
        `npm run build`.

---

## 7. Edge cases to handle explicitly

| Case                                             | Behaviour                                                                                                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two votes in flight                              | Unique key resolves to one vote; the second call becomes the un-vote. Button settles on the returned `{ voted, voteCount }`.                      |
| Author deletes their account                     | `user_id` → NULL, `author_name` snapshot survives, votes cascade with the account.                                                                |
| Author soft-deletes while still `open`           | Row and votes disappear by cascade; a later moderation request for that id answers 404.                                                           |
| Suggestion hidden while a customer is reading it | The next list/detail read answers 404 for everyone but the author and admins; the UI shows the "no longer available" state rather than a spinner. |
| Admin sets the same status twice                 | `No changes` 200, no `suggestion_updates` row, no audit row.                                                                                      |
| `duplicate` status                               | `adminNote` is the pointer ("Duplicate of #…"); no merge logic in v1.                                                                             |
| Very long body / emoji                           | Server trims and caps at 2000 chars; counters count code points, not bytes.                                                                       |
| Banned or inactive viewer                        | Proxy already treats them as logged out; API guard answers 401/403.                                                                               |
| Locale                                           | `/hi/dashboard/suggestions` renders Hindi copy and the same board; nothing is stored per locale.                                                  |
| Empty board                                      | Empty state, not an error. Filters never produce a dead end (a "clear filters" action).                                                           |

---

## 8. Definition of done

- A signed-out visitor hitting `/dashboard/suggestions` or any `/api/user/suggestions` route is
  redirected / 401'd; a customer sees only the public projection (no emails, no ids of anonymous
  posters).
- Create → vote → unvote → detail → admin status change → customer sees the new status and note,
  with one audit row per admin change.
- `tsc`, `eslint`, `i18n:check` clean; en/hi key trees identical.
- The migration is applied on staging, `LATEST_SCHEMA.sql` matches, and the board lists in both
  locales.

## 9. Explicitly out of scope (future tickets)

- Public roadmap page (`/roadmap`) fed by `status = 'planned' | 'in_progress'`.
- Comments / threaded discussion, mentions, notifications (in-app or email).
- Screenshot attachments via `imagekit_files` (new `file_purpose` + CHECK constraints).
- Similar-suggestion detection, merging duplicates, weighted trending sort.
- Editing a suggestion after posting.

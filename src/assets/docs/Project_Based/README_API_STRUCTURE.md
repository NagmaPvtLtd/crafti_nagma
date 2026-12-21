# Instructions for creating a backend API

- We are using src\lib\Database\main.db.ts getPool() function to get a pool
- We use mysql2
- In the starting we use the required function among these:

```
export const requireSuperAdmin = (opts?: GuardOptions) =>
  requireRole(["super_admin"], opts);

export const requireAdmin = (opts?: GuardOptions) =>
  requireRole(["admin"], opts);

export const requireManager = (opts?: GuardOptions) =>
  requireRole(["manager"], opts);

export const requireAuth = (opts?: GuardOptions) =>
  requireRole(["customer"], opts);

export const requireOnlyRole = (allowed: UserRole[], opts?: GuardOptions) =>
 requireRole(allowed, { ...opts, allowHigherRoles: false });
```

Note: If we use the requireSuperAdmin then all the perms will be bypassed, if we require for example Manager, then admin can also bypass:

```
 *   requireSuperAdmin()   →  rank >= super_admin
 *   requireAdmin()        →  rank >= admin
 *   requireManager()      →  rank >= manager
 *   requireAuth()         →  any active logged-in user
```

### Reverse check — a role that must not inherit

Every wrapper above is a **minimum rank** check, so a higher role inherits it. Some
actions are the opposite: they belong to one role and nobody above it may perform
them. `requireOnlyRole` bypasses the hierarchy entirely and matches the role exactly:

```
 * requireOnlyRole(["customer"]) → role === customer only
 * (a manager, admin or super_admin is refused)
```

`POST /api/user/review-submit` is the existing example: it calls
`requireOnlyRole(["customer"])`, so staff accounts cannot submit a customer review
even though their rank is higher. Use it whenever the requirement says "only this
role" instead of "this role and up".

Pass `forbiddenMessage` when the refused role is a real user who can read the `403`
body: it replaces the bare `"Forbidden"` the guard sends by default, and the client
forms display it verbatim. The review submit endpoint uses it to tell staff which
account type is allowed to review:

```ts
const guard = await requireOnlyRole(["customer"], {
  label: "POST /api/public/reviews",
  forbiddenMessage:
    "Only customer accounts can submit a review. Manager, admin and super admin accounts cannot post reviews.",
});
```

So keep this in mind:

### Picking the guard: the nav list decides it

`src/app/(components)/Navbar/navLinks.ts` is the role contract for pages, so it also
decides the guard for the API behind them. Find the page that consumes the endpoint and
use the list it lives in (`getSectionsForRole` shows how the lists stack):

| List                | Who sees it                 | Guard in the route                               |
| ------------------- | --------------------------- | ------------------------------------------------ |
| `CUSTOMER_LINKS`    | every active user           | `requireAuth()`                                  |
| `MANAGER_LINKS`     | manager, admin, super_admin | `requireManager()` (rank check - admins inherit) |
| `ADMIN_LINKS`       | admin, super_admin          | `requireAdmin()`                                 |
| `SUPER_ADMIN_LINKS` | super_admin only            | `requireSuperAdmin()`                            |

Two consequences that catch people out:

- Match the **path group to the nav list**, not to the role you happen to be testing with.
  `/manager/wishlist-trend` is in `MANAGER_LINKS`, so its page sits under `/manager` and its
  API under `/api/manager` with `requireManager()` - one page, one route, which admins and
  super admins also pass.
- `src/proxy.ts` gates by **path, not feature**: `/admin/*` pages are staff (manager and
  above), `/api/admin/*` is admin+. Putting a manager page or endpoint under an `admin`
  path would gate the managers it exists for, and adding an admin-only duplicate is the
  same mistake twice - the manager guard already lets admins and super admins through.

- Use the zod schema to validate the same way you are validation frontend and backend
- Use the src\services\AuditLog.service.ts service to properly log the event, and use the appropriate type which is suitable

---

## Checklist (point-wise)

- Order inside a handler: guard → zod `safeParse` → `getPool()` → `try / catch / finally { conn.release() }`.
- Database calls: always use `query()` — `conn.query(...)` or `pool.query(...)`. **Never use `execute()`** (`conn.execute(...)` / `pool.execute(...)`).
- `requireManager()` (etc.) is still required inside the route even though `src\proxy.ts` already gates `/api/manager` — the guard is the trusted source of `guard.session.user.id`.
- Ids: `generateULID("<prefix>")` (`src/utils/generateULID.util.ts`) for **every** ID — CHAR(40) keys, audit entity ids, anything that needs a unique ID. Use a short lowercase prefix that identifies the entity, e.g. `generateULID("prod")` → `prod_<ulid>`, `generateULID("img")` → `img_<ulid>`, `generateULID("aud")` for audit logs, `generateULID("cat")` for categories, `generateULID("opt")` for global options, `generateULID("optv")` for option values, `generateULID("po")` for product options, `generateULID("pov")` for product option values, `generateULID("var")` for variants. **Never call `generateULID()` with no prefix.** Never hand-roll IDs with `randomUUID` or `crypto.randomUUID` — that is banned. Do not wrap `generateULID` in another function like `newId()` / `newCategoryId()` / `newOptionId()` / `newValueId()` — call `generateULID("<prefix>")` directly at the call site where the id is used. The only exception is a random short token that is **not** a row id (e.g. a 4-char uniqueness suffix inside a generated code like product codes) — that can use `generateULID().slice(0, 4)` from the util (not a direct `ulid()` import). Example: in `src/app/api/manager/product-studio/route.ts`, the `newCode()` function uses `generateULID().slice(0, 4).toUpperCase()` for the product code suffix.
- Product codes: the `PREFIX` portion of a product code / variant SKU is **not** the first four letters of the name. `src/utils/Formator/productIdentity.util.ts` draws it once, at creation, with `randomProductCodePrefix(name)` — four **random, distinct** alphanumeric characters from anywhere in the name (spaces/punctuation ignored, uppercased, padded with `X` when short) — and `buildProductCode` stores them inside the code. Two products with the same name therefore get different prefixes, and `CHARGER COVER` may yield something like `AGE` instead of `CHAR`. **Never derive a prefix from the name afterwards:** `productCodePrefix(code)` reads the letters back from the stored code, and every later SKU `buildVariantSku({ productCode, … })` uses it, so renaming a product or regenerating its variants cannot move a SKU a customer already quoted. `products.code` is read-only after creation — `PUT /api/manager/product-studio/[id]` answers 400 for a different code (an unchanged echo is accepted) and the Edit form renders it greyed out.
- Timestamps: `getCurrentDateTime()` (`src\utils\ValueFetcher\getDateTime.util.ts`) — never `new Date()` inline.
- Validation failure: 400 `{ error: "Validation failed", details: parsed.error.flatten().fieldErrors }`.
- Other errors: `{ error: "<a sentence a manager can read>" }` — the UI prints that string as-is.
- MySQL hands back `COUNT(*)` / `SUM()` as strings → `Number(...)` before sending JSON.
- Catch `ER_DUP_ENTRY` and turn it into a field error (400), not a 500 — the DB is the final word on uniqueness.
- Audit every write with `auditLog.log(pool, …)` inside its own try/catch, so a failed audit never breaks the response. The audit log row id is generated with `generateULID("aud")` inside `AuditLogService.log` by default — pass `id` only when you need a specific one.
- **A swallowed audit write is a visible gap, not silence.** `AuditLogService.log` already catches, logs to `console.error` and returns `null`; it also calls `AuditGap.record(...)`, an in-process counter (`src/services/AuditLog.service.ts`) of writes that never landed. `GET /api/admin/audit-logs` returns it as `gap` (`total`, `lastFailureAt`, `recent` newest-first, trimmed to 100 entries) and the page renders an "N actions succeeded without an audit row" banner above the list; the super-admin dashboard carries the same snapshot as `analytics.auditGap`. The count is per process — a restart resets it, which is why it is a floor ("at least N"). Never present a partial log as complete: if you add a page that reads `audit_logs`, surface `AuditGap.snapshot()` next to it. `npm run test:audit` pins the behaviour (record, newest-first, `throwOnError` still throws, reset).
- **A file deletion leaves exactly one audit row.** `ImageKitService.deleteFile` / `deleteFileStrict` write `FILE_DELETION_STARTED` (`Deleting <fileId> file`) _before_ calling ImageKit, then discard it (`AuditLogService.discard`) and write the outcome: `FILE_DELETED` (`Deleted <fileId> file`) or `FILE_DELETION_FAILED` (`Failed to delete <fileId> file — <reason>. It is still stored and still billed; nothing was retried.`). The start row only survives when the process dies mid-delete — that leftover is the stuck deletion an admin checks. **Nothing is retried automatically:** a failure row is the admin's cue to act in ImageKit. Pass `ImageKitDeletionContext` (`userId`, `entityId`, `metadata`) from the route so the row names the manager and the media, and do **not** add a second `FILE_DELETED` row for the same file.
- Destructive `DELETE`: refuse with 409 + the reason while related rows still exist; do not cascade silently.
- Slugs: never hand-roll. `src\utils\Slug\slug.util.ts` exports `slugify`, `isValidSlug`, `isSlugTaken(db, source, slug, ignoreId)` and `buildUniqueSlug(db, source, base, { ignoreId })`. `source` is a key of `SLUG_SOURCES`, never a request value.
- **Run the insert through `insertWithUniqueSlug(db, { source, base }, (slug) => …)`, not through `buildUniqueSlug` + a separate `INSERT`.** The check cannot see a row another request commits between the `SELECT` and the `INSERT`, so two same-name creates would collide and one would surface as a 500. The helper inserts inside the caller's transaction and, on `ER_DUP_ENTRY`, re-derives the slug (skipping every candidate already rejected) for up to 5 attempts; it returns `{ slug, result }` so the response reports the slug actually stored. Pass `slug` only when the manager typed one — it is then never rewritten. A tag name, a product code or any other unique key that is not the slug still fails loudly, as it should.
- One page → one client component → one API tree; do not spread a feature across two API folders.

## Shared file storage (`imagekit_files`)

- There is **one** polymorphic file table: `imagekit_files`. Do **not** create a separate join table for product/media relations (no `product_media`, no `product_variant_media`, no `*_media` table). A `product_media`-style join table is always a bug: if a migration or a `CREATE TABLE …_media` appears, delete it.
- Every file row already carries `file_purpose` (an ENUM: `product_variant_image`, `category_thumbnail`, `discount_picture`). Use the **existing** `file_purpose` enum to scope queries — do not invent new purposes without adding them to the ENUM first.
- Variant images are stored directly on `imagekit_files` using three columns together: `file_purpose = 'product_variant_image'` + `entity_type = 'product_variant'` + `entity_id = product_variants.id`. A base product has **no** images — images belong to variants only. Do not attach images to the `products` row or to a product-level entity_type unless the requirement explicitly changes.
- When you add ownership columns to `imagekit_files`, do it with an `ALTER TABLE` migration that adds `entity_type` and `entity_id` (and a CHECK constraint + index), not by creating a new table. `entity_type` and `entity_id` are declared in
  `src/lib/Database/Migrations/20261125103548610_initial_schema.sql` and mirrored in
  `src/lib/Database/Dump/LATEST_SCHEMA.sql`; a later change adds a new `ALTER` migration
  instead of editing either file.
- Upload route (`POST /api/manager/product-studio/media`): insert **once** into `imagekit_files` with `file_purpose`, `entity_type`, `entity_id`, `sort_order`, `created_by`, `created_at`. Do not insert twice, and do not leave a second `INSERT` with missing `?` parameters — that fails at runtime.
- The `sort_order` for a new variant image is `COALESCE(MAX(sort_order), -1) + 1` filtered by `file_purpose` + `entity_type` + `entity_id` (the variant id), computed **before** the INSERT so the generated id can be used if needed.
- Media queries must select the columns they actually read. If the response maps `variantId`, `sortOrder`, `createdAt`, `fileId`, `id`, `url`, `altText` — the SQL must select each of those (or alias them), and the row interface must extend `RowDataPacket` with all of them. A query that selects only `f.id, f.url, f.alt_text` but then reads `row.variant_id`, `row.sort_order` or `row.created_at` returns `undefined` at runtime.
- When listing images for a product detail page, join `imagekit_files` to `product_variants` on `entity_id = product_variants.id` and filter on `product_variants.product_id = ?` — because images are stored against the **variant id**, not the product id. Filtering `entity_id = product_id` returns nothing.
- `DELETE /api/manager/product-studio/media?id=<imagekit_files.id>`: look up the row by `imagekit_files.id` + `file_purpose`, delete the ImageKit file via `ImageKitService.deleteFileStrict(file_id, { userId, entityId, metadata })` — which records the deletion's own audit row — then `DELETE FROM imagekit_files WHERE id = ?`.
- Server-side uploads use `isPrivateFile: false`. ImageKit folder is built via `ImageKitService.envFolder(…)`. The next/image `remotePatterns` allows `ik.imagekit.io/nagmapvtltd/**`, and admin-facing images use `<Image />` from `next/image` like every other image in the project — no plain `<img>` and no eslint-disable.
- Response shapes for media live in the zod schema next to the route (`ProductMediaItem` etc.). Keep the route mapping and the zod type in sync: if the schema says `sortOrder: number` and `createdAt: string`, the route must provide them, not `null`.

## Public sitemap (`/sitemap.xml`)

- `src/app/sitemap.ts` stays `dynamic = "force-dynamic"` so `next build` never touches the database, but the catalogue read does **not** run per request: call `loadSitemapPathsCached()` from `src/utils/Seo/sitemap.util.ts`, never `loadSitemapPaths` directly. It wraps the query in `unstable_cache` for `ONE_DAY` (`src/utils/TTL.util.ts`), so every crawler shares one read a day — the product query alone carries three correlated subqueries per row.
- **An empty read is never cached.** `loadSitemapPaths` fails soft with `[]`; the cached function throws on empty instead and the wrapper falls back to a live read, so a database blip cannot blank the catalogue half of the sitemap for a day. A genuinely empty catalogue is simply not cached until it has a row.
- `force-dynamic` pins `revalidate` to 0, so `export const revalidate` in `app/sitemap.ts` would do nothing. The crawler-facing `Cache-Control: public, max-age=0, s-maxage=ONE_DAY, stale-while-revalidate=ONE_DAY` is set per path in `next.config.ts` (`headers()`), which wins over the route's `no-store`.
- To change the window, change `ONE_DAY`; the config header and the data cache both follow it. Until then a newly published product joins the sitemap within a day — crawlers re-read on their own schedule and the product stays reachable through `/collections` meanwhile.

## Shared admin time-range vocabulary (`RangeType`)

- The admin dashboard and admin audit-logs features share a single time-range concept: `"30d" | "90d" | "365d" | "lifetime"`.
- This vocabulary is centralised in `src/utils/AdminRange/adminRange.types.ts` (the `RangeType` union) and `src/utils/AdminRange/adminRange.utils.ts` (the allowed-values list, the label map, and `parseRange`).
- **Do not** redefine this union, the allowed-values list, or the label map in any route or component. Import from the shared module:
  - routes: `import { type RangeType, parseRange } from "../../utils/AdminRange/adminRange.utils"` (adjust `../..` depth to the route's location)
  - components: `import { type RangeType, RANGES } from "../../utils/AdminRange/adminRange.utils"` (adjust depth to the component's location)
- `parseRange(v, fallback)` normalises a query-string range value. Unknown/empty values fall back to `fallback`. Each consumer passes its own fallback because the two admin features historically used different defaults:
  - dashboard fallback → `"90d"`
  - audit-logs fallback → `"30d"`
    Keep that difference explicit by passing the fallback at the call site, not by duplicating the parse logic.
- The shared `RANGES` label map is: `{30d: "30d", 90d: "90d", 365d: "1y", lifetime: "All"}`. Use it for the range-picker UI if you need labels; the raw value is the `RangeType` itself.
- **Do not** re-export `RangeType` from the individual admin route files as if it were the source of truth — the source of truth is `adminRange.types.ts`. If a new admin feature needs the same range concept, import from the shared module; do not copy the union again.

## Security headers and third-party browser scripts (`next.config.ts`)

`next.config.ts` adds a `Content-Security-Policy` plus `X-Content-Type-Options`,
`Referrer-Policy`, frame protection and HSTS (when the platform does not already
send it) to every response. The CSP is an explicit allowlist built from separate
dev and production strings, so a new browser SDK can work in code and still fail
at runtime until its origins are listed here.

| Browser resource                         | Directive     | Example (Google Identity Services)       |
| ---------------------------------------- | ------------- | ---------------------------------------- |
| Script loaded by `<Script>` / `<script>` | `script-src`  | `https://accounts.google.com/gsi/client` |
| `fetch` / XHR / GIS status endpoints     | `connect-src` | `https://accounts.google.com/gsi/`       |
| Cross-origin iframe / prompt endpoint    | `frame-src`   | `https://accounts.google.com/gsi/`       |
| Injected stylesheet                      | `style-src`   | `https://accounts.google.com/gsi/style`  |
| Image / avatar host                      | `img-src`     | `https://lh3.googleusercontent.com`      |

Rules:

- Add the narrow origin/path to **both** the dev and production strings where
  they are split (`scriptSrc`, `connectSrc`); production drops `unsafe-eval` and
  localhost/ws access and adds `upgrade-insecure-requests`.
- Do not broaden rules with `*` or plain `https:` unless deliberately required;
  add only the host/path the integration calls.
- Symptom to recognise: the integration's global is `undefined`, a prompt never
  opens, or the browser console reports
  `Loading the script '…' violates the following Content Security Policy
directive`. Check CSP and the browser Network/Console panels before debugging
  the SDK itself.
- Changing `next.config.ts` requires restarting the dev server or redeploying;
  a running process keeps serving the old headers.
- Google One Tap's exact allowlist and browser prerequisites live in
  `README_AUTH_SESSIONS.md`.

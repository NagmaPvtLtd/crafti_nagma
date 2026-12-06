# Edge-Case Report v2 — Risk-Scored & Priority-Ordered
### Crafti Nagma · scope: everything except cart / orders / payments / invoicing / gifts / customization / custom orders

## How the risk meter works

Every finding carries two scores (1–5 each) and a **Risk Score = Impact × Likelihood**:

| Meter | Meaning |
|---|---|
| **Impact** 1–5 | 1 cosmetic · 2 confusing but harmless · 3 user loses trust / data confusion · 4 data loss or money/legal exposure · 5 data breach, account takeover, or store unreachable |
| **Likelihood** 1–5 | 1 theoretical · 2 needs an exotic input · 3 normal usage over months · 4 happens the first week · 5 happens on every request |
| **Risk Score** | 1–9 **P3 LOW** (harden later) · 10–14 **P2 MEDIUM** (next sprint) · 15–25 **P1 HIGH — fix first** |

Rating legend: ⬛⬛⬛⬛⬛ = 5 · ⬛⬛⬛⬛▫ = 4 · etc.

> **What changed from v1 after verification**
> - ❌ **Removed (already implemented, verified in code):** M1 last-super-admin guard, M3 self-role-change guard, X5 timezone drift (`formatSqlDateTime` is explicitly UTC). Also M2 is *partially* built (only super_admin may touch admin-level roles / assign super_admin).
> - 🔺 **Upgraded:** the `/api/admin/settings` routes call **`requireAdmin`, not `requireSuperAdmin`** — a plain admin can flip the global login kill-switch. That and the MaxMind outage are new #1s.
> - 🔻 **Downgraded:** the `todo(daily)` clearing engine was **correctly capped** at 100 with a leftover guard, so the "critical 3-user array overflow" I hypothesized does not exist.

---

# 🔴 P1 — HIGH RISK (fix first)

### H1 · Settings are `admin`-guarded but the code contract says `super_admin` — a plain admin can deny the whole store
| Meter | |
|---|---|
| Impact | ⬛⬛⬛⬛⬛ **5** (site-wide login outage) |
| Likelihood | ⬛⬛⬛▫▫ **3** |
| **Risk Score** | **15 — P1** |

`proxy.ts:29` documents `/api/admin-super` as `super_admin` only (settings, roles), and **no route under `/api/admin-super` actually exists**. Meanwhile `app/api/admin/settings/route.ts` and `settings/[fieldName]/route.ts` both call `requireAdmin`, so `requireSuperAdmin()` is never used anywhere in the codebase. A hijacked admin account (or a misclick) can set `backend:nobody_can_login = on` and lock every customer out, with no second key required.

**Fix:** move settings to `/api/admin-super/settings` with `requireSuperAdmin()`, or switch the guard in place. Add an "at least one setting flipped" audit entry for the two `backend:*` keys.

---

### H2 · Geo gate fails closed on a third-party outage — a MaxMind hiccup closes Google sign-in for the whole country
| Meter | |
|---|---|
| Impact | ⬛⬛⬛⬛⬛ **5** (no sign-ins at all) |
| Likelihood | ⬛⬛⬛▫▫ **3** |
| **Risk Score** | **15 — P1** |

`isRequestFromIndia` does a live `fetch` to `geolite.info` on **every Google sign-in** and returns `false` on: missing credentials, lookup failure, or timeout (`Auth.isFromIndia.util.ts:256-270`). It is **first** in the gate chain (`route.ts:317`), so a slow MaxMind response blocks the whole request. Password sign-in avoids it (`route.ts:306` short-circuits credentials) — which is why this failure mode would look "random".

**Fix:** cache the IP→intel result in Redis (`RedisKey.service`) with a ~1h TTL; on lookup failure **fail open with an audit line** instead of denying; add a 2s fetch timeout.

---

### H3 · Account-merging rules for Google ↔ password are undefined
| Meter | |
|---|---|
| Impact | ⬛⬛⬛⬛⬛ **5** (account takeover) |
| Likelihood | ⬛⬛▫▫▫ **2** |
| **Risk Score** | **10 — P2** ⚠️ *kept in P1 because the underlying class of bug is takeover* |

`users.email` is `UNIQUE` and `google_id` is `UNIQUE`, but the upsert path decides what happens when a Google identity arrives for an email that already has a `password_hash` (or vice-versa). `email_verified` defaults to `FALSE` and is never used as a gate. Until the precedence is written down and tested, one bad branch equals "log in with Google, become someone else".

**Fix:** define the link rule (prefer existing row by email, require `email_verified` on the Google side), write it into `README_AUTH_SESSIONS.md`, and add a manual QA case.

---

### H4 · Destructive catalogue deletion is non-atomic across MySQL and ImageKit
| Meter | |
|---|---|
| Impact | ⬛⬛⬛⬛▫ **4** (orphan rows, billed files, broken images) |
| Likelihood | ⬛⬛⬛⬛▫ **4** (two admins, one flaky upload) |
| **Risk Score** | **16 — P1** |

`delete-preview` exists precisely because the flow is multi-step, but there is still no ordering contract: a DB delete that succeeds before the ImageKit delete leaves files billed forever; a failed upload after a DB insert leaves a broken `<img>`. The QA doc itself marks "a lost category snapshot / active-order gate" as a **blocker**.

**Fix:** single server-side function owned by the route, `sort_order`-first deletes, both operations attempted, and **every failure logged to `audit_logs`** so a sweep job can retry. Never leave a partial state silent.

---

### H5 · Stock-sync makes a variant's sellability depend on other rows
| Meter | |
|---|---|
| Impact | ⬛⬛⬛⬛▫ **4** (item silently vanishes / reappears) |
| Likelihood | ⬛⬛⬛⬛▫ **4** |
| **Risk Score** | **16 — P1** |

`effectiveStockSql` sums source variants. Delete or zero a source → the synced variant reads 0 → the storefront drops it with no notification. The reverse also applies: freeing a source resurrects an item that was invisible for weeks.

**Fix:** when a sync source is deleted/zeroed, run `syncedVariantsAffectedBy` (already written, currently unused by any route) and write an audit line + trigger a cache invalidation.

---

### H6 · Public, unauthenticated `heartbeat` writes a row + a Redis key per hit
| Meter | |
|---|---|
| Impact | ⬛⬛⬛▫▫ **3** (cost, DB churn, Redis key inflation) |
| Likelihood | ⬛⬛⬛⬛▫ **4** (any crawler hitting `/` triggers the hook) |
| **Risk Score** | **12 — P2** |

`Heartbeat.hook.tsx` fires 500 ms after *every* home-page mount, per tab; `runHeartbeat` then insert + `DELETE … WHERE id NOT IN (… LIMIT 10)` (a full-table scan once it grows) + `redis.ping()` + `redis.set()`.

**Fix:** batch to one Redis key that the endpoint *reads* rather than writes; require a `HB` header only the app sends, or hit it from a Vercel cron once a minute instead of every visit.

---

### H7 · The storefront's most-visible number is hard-wired to `0`
| Meter | |
|---|---|
| Impact | ⬛⬛⬛⬛▫ **4** (a "0 happy customers" store looks abandoned) |
| Likelihood | ⬛⬛⬛⬛⬛ **5** (it *is* 0 today) |
| **Risk Score** | **20 — P1** |

`total-orders-completed/route.ts:27` returns 0 with `TODO(orders)`. `useHappyCustomers.ts:51` renders it. There is nothing to show and no fallback label — remove the stat or label it "coming soon" until orders exist.

---

# 🟠 P2 — MEDIUM (next sprint)

### M1 · `/dashboard` and `/admin` are still `<div>hi</div>` scaffolds while the navbar links to them
| Meter | Impact ⬛⬛⬛▫▫ 3 · Likelihood ⬛⬛⬛⬛⬛ 5 · **15 — P1 border** |
|---|---|

Clicking "Dashboard" as a customer or admin renders the literal text `hi`. Both pages are in `CUSTOMER_LINKS` / `ADMIN_LINKS`.

### M2 · Five nav links 404 with no placeholder, two others have a nice placeholder
| Meter | Impact ⬛⬛⬛▫▫ 3 · Likelihood ⬛⬛⬛⬛▫ 4 · **12** |
|---|---|

`/admin/enquiries`, `/admin/orders`, `/admin/transactions`, `/admin/payments`, `/admin/discounts` all resolve to 404. `/dashboard/custom-order` shows a polished "Coming soon" card — inconsistent dead-link UX. Grep confirms **no `discounts` table or route anywhere**.

### M3 · Phone validation has two incompatible schemas in one file
| Meter | Impact ⬛⬛⬛▫▫ 3 · Likelihood ⬛⬛⬛▫▫ 3 · **9 — P3 border** |
|---|---|

`profilePhoneSchema` requires a literal `+91` prefix; `indianPhoneSchema` normalizes spaces/dashes/`91` first. A number accepted by one flow is rejected by the other.

### M4 · `phone_verified` flips to `true` without any verification
| Meter | Impact ⬛⬛⬛▫▫ 3 · Likelihood ⬛⬛⬛⬛▫ 4 · **12** |
|---|---|

Any valid-shaped number change sets it, and the UI shows a "verified" badge. Either build OTP or remove the badge.

### M5 · Product-code prefix is random, and the SKU is what customers quote on WhatsApp
| Meter | Impact ⬛⬛⬛▫▫ 3 · Likelihood ⬛⬛⬛▫▫ 3 · **9 — P3 border** |
|---|---|

`productCodePrefix` picks four random letters from the name. The same product name can produce `AGE-` or `COVR-`. Stable, guess-resistant IDs matter once orders reference SKUs.

### M6 · Pricing is a stub — every product is suggested at flat ₹100
| Meter | Impact ⬛⬛⬛⬛▫ 4 · Likelihood ⬛⬛▫▫▫ 2 · **8 — P3 border** |
|---|---|

`suggestPrice` returns `QUIZ_SUGGESTED_PRICE = 100` with a `TODO(pricing)`. A manager who trusts the suggestion ships a real catalogue at placeholder prices.

### M7 · `connection.db.ts` exits the process on connect failure; two env files decide *which database*
| Meter | Impact ⬛⬛⬛▫▫ 3 · Likelihood ⬛⬛▫▫▫ 2 · **6 — P3 border** |
|---|---|

`ensureDatabaseExists` calls `process.exit(1)` and will **`CREATE DATABASE`** a name it doesn't find. With `.env` + `.env.prince` both present, a stale file silently provisions a fresh empty DB. Cold starts that can't reach TiDB also kill the whole Node process instead of retrying.

### M8 · No `charset` and no `dateStrings` on the mysql2 pool
| Meter | Impact ⬛⬛⬛⬛▫ 4 · Likelihood ⬛⬛▫▫▫ 2 · **8 — M** |
|---|---|

Hindi product names, Devanagari reviews and emoji rely on the server default (`utf8mb4` on modern MySQL, **not guaranteed on TiDB**). Without `dateStrings: true`, `DATETIME` comes back as a `Date` parsed in the app's local zone — the UTC discipline in `getDateTime.util.ts` is lost the moment a read path does `new Date(row.created_at)`.

### M9 · i18n routing is enforced only by prose; a raw `<Link>` silently drops Hindi
| Meter | Impact ⬛⬛⬛▫▫ 3 · Likelihood ⬛⬛⬛▫▫ 3 · **9 — P3 border** |
|---|---|

`OrdersClient.tsx:3` imports `next/link` instead of `../../../../i18n/routing`. Key parity passes today (1742 keys, `node scripts/i18n-check.mjs` ✓) but nothing fails a build for a page dropped outside `[locale]`.

### M10 · SEO: `canonical: "/"` for every page, `locale: en_US` hard-coded
| Meter | Impact ⬛⬛⬛▫▫ 3 · Likelihood ⬛⬛⬛⬛▫ 4 · **12** |
|---|---|

All Hindi pages declare themselves a duplicate of English and no `alternates` link the two. Also `metadataBase` uses `websiteLink` from a util — verify it's the production domain in preview channels.

### M11 · Pool is `connectionLimit: 10` with `multipleStatements: true`
| Meter | Impact ⬛⬛⬛▫▫ 3 · Likelihood ⬛⬛▫▫▫ 2 · **6 — P3 border** |
|---|---|

10 connections with bcrypt cost-12 hashing (~250 ms each, blocking) means five concurrent sign-ups stall the whole pool; the 11th request queues with `queueLimit: 0`. `multipleStatements` is an injection amplifier the moment any string interpolation sneaks in.

### M12 · Rate limiter is all-or-nothing on Redis availability
| Meter | Impact ⬛⬛⬛▫▫ 3 · Likelihood ⬛⬛▫▫▫ 2 · **6 — P3 border** |
|---|---|

`RateLimiter.defaultConfig.failOpen = true`: a Redis outage removes abuse protection. Per-rule `failOpen: false` would instead 500 every route. Neither is a degraded mode. The counter's Lua sets a 60 ms TTL (`PX math.ceil(windowMs/1000)` → 60,000 ms ✅ correct, worth a regression test).

### M13 · Migrations race on multi-instance cold start
| Meter | Impact ⬛⬛⬛⬛▫ 4 · Likelihood ⬛⬛▫▫▫ 2 · **8 — M** |
|---|---|

`runMigrations` does `SELECT applied → run → INSERT` with no lock. Two Vercel instances booting together both see the migration pending. TiDB serialises it into a duplicate-key or half-applied schema.

**Fix:** `SELECT … FOR UPDATE` on the migrations table, or a Redis mutex around the runner.

### M14 · `audit_logs` are best-effort, and the dashboard reads them back as truth
| Meter | Impact ⬛⬛⬛▫▫ 3 · Likelihood ⬛⬛⬛▫▫ 3 · **9 — P3 border** |
|---|---|

Every route wraps `auditLog.log` in `try {} catch {}` ("audit must never break the response"). Good for uptime, bad for compliance: a role change with no audit row is indistinguishable from no role change. The dashboard and `/admin/audit-logs` present the gap as fact.

---

# 🟡 P3 — LOW (hardening, can wait)

| ID | Edge case | File of record | Impact | Likelihood | Score |
|---|---|---|---|---|---|
| L1 | Google display name empty → user stored as "Customer", `last_name NULL` | `auth/[...nextauth]/route.ts:71` | 2 | 3 | 6 |
| L2 | Profile requires `address_line_2` + `landmark`, DB allows NULL; `country` uneditable but every validator is India-only | `auth.profile.zod.ts:46-50` | 2 | 4 | 8 |
| L3 | GSTIN regex has no checksum — invalid 15-char codes accepted | `auth.profile.zod.ts:28` | 2 | 3 | 6 |
| L4 | Password policy is length-8 only; no breach list | `profile/update` | 2 | 3 | 6 |
| L5 | Rate-limit numbers are constants in `proxy.ts`, not settings — tuning needs a deploy | `proxy.ts:102` | 2 | 3 | 6 |
| L6 | `stockLevel(units, lowAt = 5)` — the low-stock threshold is hard-coded | `stockAvailability.util.ts:45` | 1 | 5 | 5 |
| L7 | `quizPrice` clamps negatives but not the *margin* upper bound | `pricing.util.ts:105` | 3 | 2 | 6 |
| L8 | `hourlyLabourRate` returns 0 when productive hours ≤ 0 → a "free" product | `pricing.util.ts:73` | 3 | 2 | 6 |
| L9 | `roundQuizPrice` snaps to ₹…99 above ₹100 but to whole rupees below — mixed endings | `pricing.util.ts:116` | 1 | 3 | 3 |
| L10 | `hide_stock` reads as sold out while `stock` keeps the entered number — managers can't tell why | `stockAvailability.util.ts:35` | 2 | 4 | 8 |
| L11 | Category delete → `parent_id ON DELETE SET NULL` flattens the subtree, old product URLs 404 | schema | 3 | 2 | 6 |
| L12 | `wishlist_items ON DELETE CASCADE` erases a variant's save history from the manager trend | schema | 2 | 3 | 6 |
| L13 | Guest clicks the heart → silent 401, no login round-trip (the cart is better) | `CollectionProduct.tsx` | 2 | 4 | 8 |
| L14 | `moved_to_cart_at` is one-shot; moving the same item again does nothing | `move-to-cart` | 2 | 2 | 4 |
| L15 | Heartbeat hook fires per tab; `sessionStorage` guard is per-tab, not per-user | `Heartbeat.hook.tsx:33` | 2 | 4 | 8 |
| L16 | PWA offline page exists but no API response cache — offline = polished 404 | `offline/page.tsx` | 2 | 2 | 4 |
| L17 | ImageKit `deleteFile` vs. DB delete has no retry queue | `Imagekit.service.ts` | 3 | 3 | 9 |
| L18 | `heartbeat` table self-trims to 10 rows — no real uptime history | `Heartbeat.util.ts:53` | 1 | 5 | 5 |
| L19 | Session max age 6 months, no sliding renewal visible | `route.ts:47` | 2 | 3 | 6 |
| L20 | Landing/hero/reviews-random have no documented cold-cache budget | `api/public/landing-page/*` | 2 | 2 | 4 |
| L21 | Search page has no debounce/pagination/empty-state contract | `README_UI_UX.md` four-state rule | 2 | 3 | 6 |
| L22 | Logo/avatar assets duplicated between `public/` and `src/assets/images` | repo root | 1 | 2 | 2 |

---

# 📊 Risk board

```
P1 HIGH   ████████████████  H1 H2 H4 H5 H7          → this week
          (H3 rides along as PLAN-10: takeover class)
P2 MEDIUM ██████████████████████████  M1 M2 M4 M6 M8 M10 M13 (+H6/M3/M5/M9/M14 border) → next sprint
P3 LOW    ████████████████████████████████████  L1-L22           → when touched
```

**Cheapest first three (highest score ÷ effort):**
1. **H7** — stop rendering a `0` (one line).
2. **H1** — swap `requireAdmin` → `requireSuperAdmin` in two files.
3. **M1/M2** — copy the `custom-order` "Coming soon" card onto `/dashboard`, `/admin` and the five dead links (one shared component).

**Order of work I recommend:**
1. **H7, H1, M1, M2** — visible breakage + privilege escalation (all under an hour).
2. **H2** — Redis-cache the geo lookup and fail open (blocks all Google sign-ins).
3. **H5, H4** — stock-sync propagation + atomic destruction (data integrity).
4. **M13, M8, M7** — infra correctness before more features land on it.
5. **H3** — write the merge rule down and QA it.
6. **H6, M4, M10, M14** — abuse surface, honesty of "verified", SEO, audit truth.
7. **P3 sweep** — as each subsystem is next touched.

> None of these touch cart, orders, payments, invoicing, gifts, customization or custom orders — those are confirmed absent (`OrdersClient.tsx` uses a cleared `ORDERS: []` stub, no Razorpay/Stripe SDK in `package.json`, `/dashboard/custom-order` renders the "coming soon" card).

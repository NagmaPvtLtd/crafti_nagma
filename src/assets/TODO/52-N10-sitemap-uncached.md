# N10 · The sitemap queries the database on every crawl with no cache

| Meter          | Value                                                          |
| -------------- | -------------------------------------------------------------- |
| Impact         | 2 — DB load and slow crawls                                    |
| Likelihood     | 4 — every sitemap fetch                                        |
| **Risk Score** | **8 — P3 LOW**                                                 |
| Source         | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`sitemap.ts` is `export const dynamic = "force-dynamic"` (because the build has no DB), and `loadSitemapPaths()` runs live queries for categories and every active product. There is no `revalidate` and no cache header, so every crawler hit — Google, Bing, an SEO tool polling repeatedly — executes the catalogue queries.

## Files of record

- `app/sitemap.ts`
- `utils/Seo/sitemap.util.ts`

## Status

Decided — **24-hour cache**, shared across all crawlers. `/sitemap.xml` is public, unauthenticated, identical for every visitor, and its content changes only when the catalogue does.

---

# Why 24 hours is safe

The cache does not freeze the list at deploy time. It stores the result of the **first request**, then reuses it for a day. So:

- You deploy. Nothing renders the sitemap.
- A crawler asks at 09:00 → queries run once, result cached.
- Every other crawler for the next 24 hours → instant response, **zero** queries.
- At 09:00 tomorrow the next request re-queries and picks up every product added since.

## The trade, stated plainly

A product published at 09:05 will **not** appear in the sitemap until the next day. That is the deliberate cost of the 24h window, and it is fine for a sitemap: search engines treat `<lastmod>` and re-crawls on their own schedule (days to weeks), so a sub-day lag is invisible to ranking. The products are still reachable — crawlable through `/collections` links, reached by the catalog page crawl.

If same-day appearance ever matters, lower the TTL in one place (see step 2); nothing else changes.

## What it fixes

| Who                             | Before                                | After                      |
| ------------------------------- | ------------------------------------- | -------------------------- |
| Googlebot + Bingbot + SEO tools | a full catalogue scan each, every hit | **one** scan per day total |
| `curl /sitemap.xml` flood       | 1 scan per request                    | 1 scan, then cached        |

The `products` query has three correlated subqueries per row (`sitemap.util.ts:39-64`), so at 250 products one hit is ~1000 subquery executions. Twenty SEO-tool polls a day = 20,000. That is what this removes.

---

# Steps

## 1. Add the 24h TTL constant

`utils/TTL.util.ts` already exports `ONE_DAY`. Use it — do not invent a number.

## 2. Cache the catalogue read, not the whole route

`app/sitemap.ts` keeps `dynamic = "force-dynamic"`. That is load-bearing: `next build` runs in CI **without a database**, and the DB bootstrap calls `process.exit(1)` on connect failure, which no `try/catch` can absorb. The static entries must keep being built cheaply; only the DB half needs a cache.

Wrap `loadSitemapPaths()` in `unstable_cache` in **`utils/Seo/sitemap.util.ts`**:

```ts
import { unstable_cache } from "next/cache";
import { ONE_DAY } from "../../utils/TTL.util";

export const loadSitemapPathsCached = unstable_cache(
  loadSitemapPaths,
  ["sitemap:catalogue"],
  { revalidate: ONE_DAY, tags: ["sitemap"] },
);
```

and in `app/sitemap.ts:66`:

```ts
const catalogue = await loadSitemapPathsCached();
```

Notes:

- `unstable_cache` persists in the Next **data cache** (the same store `revalidate` uses), so it survives across requests and processes — not just a per-instance `Map`.
- The `tags: ["sitemap"]` is the escape hatch: when a product is created/updated/deleted in the manager routes, call `revalidateTag("sitemap")` and the next crawl is fresh. **Optional** — add it only if a same-day update is wanted; it also lets `ONE_DAY` stay at a day.
- `unstable_cache` degrades gracefully: if the DB is down, `loadSitemapPaths()` already returns `[]` (its own `try/catch`, `sitemap.util.ts:110-113`), and that empty list would then be cached for 24h. **Guard it**: if the result is empty, bypass the cache (`return []` from a wrapper that checks) so an outage does not blank the sitemap for a day.

### Guard sketch

```ts
async function readCatalogueCached(): Promise<SitemapPath[]> {
  const cached = await loadSitemapPathsCached();
  if (cached.length > 0) return cached;
  /* Never let an empty (failed) read poison the cache for a whole day. */
  await revalidateTag("sitemap");
  return loadSitemapPaths();
}
```

Verify the exact `revalidateTag` signature for this Next version before copying — Next 16 changed it to require a cache-life argument in some builds.

## 3. Send a matching `Cache-Control`

`dynamic = "force-dynamic"` makes Next emit `no-store` on the response. With the data cached, the CDN/edge should mirror the 24h window:

```ts
export const dynamic = "force-dynamic";
```

add to the route (or set on the returned `MetadataRoute.Sitemap` response via a `headers()` export if available in this Next version):

```ts
/* 3600 keeps the edge honest if the TTL is ever lowered in ONE_DAY. */
export const revalidate = ONE_DAY;
```

`revalidate` on a dynamic route only sets the route-level cache metadata; combined with the data cache in step 2 it gives crawlers a `Cache-Control: s-maxage=86400, stale-while-revalidate`. Confirm with `curl -I` after deploy — the header must not read `no-store`.

## 4. Verify

1. `curl -s https://<site>/sitemap.xml | grep -c "<loc>"` → catalogue count.
2. `curl -I https://<site>/sitemap.xml` → `Cache-Control` includes `s-maxage=86400`, **not** `no-store`.
3. Second request immediately after → check the DB log; **no** catalogue query should fire.
4. In staging, set `ONE_DAY` to 10s, hit twice 11s apart → content refreshes.
5. Stop the DB, hit the endpoint → static routes still served, nothing poisoned in the cache, next hit after restart repopulates.
6. `npx tsc --noEmit -p tsconfig.json` and `npx eslint` on touched files.

## 5. Close out

Re-read this file; if nothing new was appended, delete it.

---

## Files to touch

| File                        | Change                                                                    |
| --------------------------- | ------------------------------------------------------------------------- |
| `utils/Seo/sitemap.util.ts` | export an `unstable_cache`-wrapped `loadSitemapPaths`, empty-result guard |
| `app/sitemap.ts`            | call the cached loader; `revalidate = ONE_DAY`                            |

Not changed: `proxy.ts` does not intercept `/sitemap.xml`. Its `config.matcher` (line 420) ends with `.*\.(?:...|txt|xml)$`, so every `.xml` path is excluded before the middleware runs. Nothing else in the proxy needs editing.

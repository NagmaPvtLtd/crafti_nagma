# N10 · The sitemap queries the database on every crawl with no cache

| Meter | Value |
|---|---|
| Impact | 2 — DB load and slow crawls |
| Likelihood | 4 — every sitemap fetch |
| **Risk Score** | **8 — P3 LOW** |
| Source | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`sitemap.ts` is `export const dynamic = "force-dynamic"` (because the build has no DB), and `loadSitemapPaths()` runs live queries for categories and every active product. There is no `revalidate` and no cache header, so every crawler hit — Google, Bing, an SEO tool polling repeatedly — executes the catalogue queries.

## Files of record

- `app/sitemap.ts`
- `utils/Seo/sitemap.util.ts`

## Fix

Keep it dynamic for the build, but cache the result (`unstable_cache`/Redis with a 1-hour TTL, or `revalidate = 3600`) so one regeneration serves all crawlers. Confirm the response's `Cache-Control` on `/sitemap.xml`.

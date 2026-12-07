# L16 · PWA offline page exists but no API response cache

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 2 |
| **Risk Score** | **4 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

The offline page is polished, but no API responses are cached, so every offline navigation falls through to a 404-shaped experience instead of showing the page or last-seen data.

## Files of record

- `offline/page.tsx`
- service worker / PWA config

## Fix

Cache the landing/catalogue shell responses in the service worker with a stale-while-revalidate strategy, and route offline navigations to the offline page.

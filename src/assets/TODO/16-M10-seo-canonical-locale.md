# M10 · SEO: `canonical: "/"` for every page, `locale: en_US` hard-coded

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 4 |
| **Risk Score** | **12 — P2 MEDIUM** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

All Hindi pages declare themselves a duplicate of English, and no `alternates` link the two.

Also `metadataBase` uses `websiteLink` from a util — verify it resolves to the production domain in preview channels.

## Files of record

- per-page metadata exports
- root metadata / `websiteLink` util

## Fix

Emit a per-route canonical including the locale, add `alternates.languages` for `en` / `hi`, and derive `locale` from the active locale instead of hard-coding `en_US`.

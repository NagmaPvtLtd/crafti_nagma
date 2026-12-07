# L22 · Logo/avatar assets duplicated between `public/` and `src/assets/images`

| Meter | Value |
|---|---|
| Impact | 1 |
| Likelihood | 2 |
| **Risk Score** | **2 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

The same logo/avatar files exist in both `public/` and `src/assets/images`, so an update to one leaves the other stale and it is unclear which is referenced.

## Files of record

- `public/`
- `src/assets/images/`

## Fix

Keep a single source of truth (static files in `public/` for anything served directly) and delete the duplicate copy after grepping for its imports.

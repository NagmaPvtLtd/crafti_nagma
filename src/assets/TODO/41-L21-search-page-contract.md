# L21 · Search page has no debounce/pagination/empty-state contract

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 3 |
| **Risk Score** | **6 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

The search page fires a request per keystroke, has no pagination, and does not follow the four-state rule (loading / empty / error / success) documented in `README_UI_UX.md`.

## Files of record

- search page + search API route
- `README_UI_UX.md` four-state rule

## Fix

Add a ~300 ms debounce, `page`/`limit` parameters with a "load more" control, and explicit empty and error states.

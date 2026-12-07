# L5 · Rate-limit numbers are constants in `proxy.ts`, not settings

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 3 |
| **Risk Score** | **6 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Window and limit values are hard-coded, so tuning abuse protection needs a full deploy.

## Files of record

- `proxy.ts:102`

## Fix

Read the limits from the settings store (with safe defaults), and document the shape so the admin UI can expose them later.

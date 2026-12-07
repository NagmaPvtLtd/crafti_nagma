# L3 · GSTIN regex has no checksum

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 3 |
| **Risk Score** | **6 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

The GSTIN validator is a 15-character regex with no checksum digit check, so invalid codes are accepted and later rejected by any invoicing integration.

## Files of record

- `auth.profile.zod.ts:28`

## Fix

Add the GSTIN mod-36 checksum validation on the 15th character (and keep the state-code prefix range check).

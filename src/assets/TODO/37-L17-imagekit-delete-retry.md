# L17 · ImageKit `deleteFile` vs. DB delete has no retry queue

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 3 |
| **Risk Score** | **9 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`deleteFile` is called inline and is not retried. A transient ImageKit error leaves a file billed and unreferenced with no record that it still exists.

## Files of record

- `Imagekit.service.ts`

## Fix

Record every intended deletion (audit row or queue table) before calling ImageKit, and sweep unresolved ones on a schedule.

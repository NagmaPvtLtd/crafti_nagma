# L10 · `hide_stock` reads as sold out while `stock` keeps the entered number

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 4 |
| **Risk Score** | **8 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

With `hide_stock` on, the product reads as sold out even though the `stock` column still holds a positive number, so managers cannot tell why it is unavailable.

## Files of record

- `stockAvailability.util.ts:35`

## Fix

Distinguish "hidden" from "out of stock" in the stock badge, and show both the stored units and the hide flag in the admin list.

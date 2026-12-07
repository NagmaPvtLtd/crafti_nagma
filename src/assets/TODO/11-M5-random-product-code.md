# M5 · Product-code prefix is random, and the SKU is what customers quote on WhatsApp

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 3 |
| **Risk Score** | **9 — P3 border** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`productCodePrefix` picks four random letters from the name, so the same product name can produce `AGE-` or `COVR-`.

Stable, guess-resistant IDs matter once orders reference SKUs.

## Files of record

- `productCodePrefix` (catalogue utilities)

## Fix

Derive a deterministic prefix (or store a generated code on the product row) so a product's SKU never changes, and expose it read-only in the admin UI.

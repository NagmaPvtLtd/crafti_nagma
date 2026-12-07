# L13 · Guest clicks the heart → silent 401, no login round-trip

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 4 |
| **Risk Score** | **8 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

A signed-out visitor clicking the wishlist heart gets a silent 401 and sees nothing happen. The cart does this better, sending the guest through a login round-trip.

## Files of record

- `CollectionProduct.tsx`

## Fix

On 401, redirect to sign-in with a callback back to the product (or open a small "sign in to save" prompt), matching the cart's behaviour.

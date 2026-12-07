# M2 · Five nav links 404 with no placeholder, two others have a nice placeholder

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 4 |
| **Risk Score** | **12 — P2 MEDIUM** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

These admin links all resolve to 404:

- `/admin/enquiries`
- `/admin/orders`
- `/admin/transactions`
- `/admin/payments`
- `/admin/discounts`

Meanwhile `/dashboard/custom-order` shows a polished "Coming soon" card — inconsistent dead-link UX.

Grep confirms there is **no `discounts` table or route anywhere**.

## Fix

Copy the `custom-order` "Coming soon" card onto the five dead routes (one shared component), or remove the links until the pages exist.

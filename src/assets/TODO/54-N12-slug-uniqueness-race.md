# N12 · Slug uniqueness is checked then inserted — concurrent creates collide with a 500

| Meter          | Value                                                          |
| -------------- | -------------------------------------------------------------- |
| Impact         | 3 — duplicate-name product/category creation fails confusingly |
| Likelihood     | 2 — two managers or two tabs                                   |
| **Risk Score** | **6 — P3 LOW**                                                 |
| Source         | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`buildUniqueSlug()` does a `SELECT … WHERE slug = ?` loop and returns the first free candidate; the caller then inserts the row. There is no lock and no retry on the unique index.

Two creations of similarly named products at the same moment both read `crochet-bouquet` as free and both insert → one gets `ER_DUP_ENTRY`. The route's generic catch turns that into a 500 (or a misleading validation error) instead of bumping to `-2`.

## Files of record

- `utils/Slug/slug.util.ts` (`buildUniqueSlug`)
- product/category create routes that insert the returned slug

## Fix

Treat the unique violation as the source of truth: on `isDuplicateEntry`, regenerate the slug with the next suffix and retry a bounded number of times, inside the same transaction as the insert.

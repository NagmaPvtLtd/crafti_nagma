# L2 · Profile requires `address_line_2` + `landmark` while the DB allows NULL

| Meter          | Value                                            |
| -------------- | ------------------------------------------------ |
| Impact         | 2                                                |
| Likelihood     | 4                                                |
| **Risk Score** | **8 — P3 LOW**                                   |
| Source         | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Profile validation requires `address_line_2` and `landmark`, but the DB allows NULL, so rows created elsewhere render incomplete.

`country` is uneditable while every validator is India-only.

## Files of record

- `auth.profile.zod.ts:46-50`
- address columns in the schema

## Fix

1. Make `address_line_2` / `landmark` mandatory just like the DB so write a migration file: use timestamp: "20261207102146396" ;
2. and this website is only for India so we are not going to do anything regarding or letting user edit the Country.

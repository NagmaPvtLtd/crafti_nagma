# L11 · Category delete flattens the subtree and old product URLs 404

| Meter          | Value                                            |
| -------------- | ------------------------------------------------ |
| Impact         | 3                                                |
| Likelihood     | 2                                                |
| **Risk Score** | **6 — P3 LOW**                                   |
| Source         | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`parent_id ON DELETE SET NULL` promotes children to top level, destroying the hierarchy. Any URL built from the category path changes, so existing product category URLs return 404.

## Files of record

- categories schema (`parent_id` FK)

## Fix

Block deletion of a category with children. Show error to assign to other cateogry or delete children sub category before deleting the cateogry

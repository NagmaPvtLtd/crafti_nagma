# L17 · ImageKit `deleteFile` vs. DB delete has no retry queue

| Meter          | Value                                            |
| -------------- | ------------------------------------------------ |
| Impact         | 3                                                |
| Likelihood     | 3                                                |
| **Risk Score** | **9 — P3 LOW**                                   |
| Source         | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`deleteFile` is called inline and is not retried. A transient ImageKit error leaves a file billed and unreferenced with no record that it still exists.

## Files of record

- `Imagekit.service.ts`

## Fix

- Record every intended deletion (audit row or queue table) before calling ImageKit, and sweep unresolved ones on a schedule. -> And the log would be like this:
- Deleting XYZ file -> Deleted XYZ File -> Now it'll remove the " Deleting XYZ file " audit log cz it has deleted so audit log will now only show Deleted XYZ File
- If deletion failed then it'll show like this: Deleting XYZ file -> Failed to delete XYZ File ... and -> REMOVE the " Deleting XYZ file " so when admin will check audit log they'll see the Failed to delete XYZ File
- the point it to log properly, do not retry to delete. the admin will check and act accordingly

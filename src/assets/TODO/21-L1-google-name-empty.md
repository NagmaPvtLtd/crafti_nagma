# L1 · Google display name empty → user stored as "Customer", `last_name NULL`

| Meter          | Value                                            |
| -------------- | ------------------------------------------------ |
| Impact         | 2                                                |
| Likelihood     | 3                                                |
| **Risk Score** | **6 — P3 LOW**                                   |
| Source         | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

When Google returns no display name, the user is stored as "Customer" with `last_name NULL`, which then surfaces as a blank name in profile, orders and emails.

## Files of record

- `auth/[...nextauth]/route.ts:71`

## Fix

1. Fall back to the email local-part (or prompt for a name on first profile visit), and make `last_name` nullable-safe in the UI.
2. ye nhi hoga ki google name hi return na kare pr agar ayesa hota hai toh just enter first name me "customer" and last name me koi random 6 digit alpha numberic string and in the full name ayese krde "Customer {alphaNumberic 6 length wala }"
3. fir user jab kudh jayega toh apna edit krke set krlega apna name

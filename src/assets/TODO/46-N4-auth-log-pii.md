# N4 · Every API request writes the user's email into the logs

| Meter          | Value                                                          |
| -------------- | -------------------------------------------------------------- |
| Impact         | 2 — personal data in logs, log volume                          |
| Likelihood     | 5 — every guarded request                                      |
| **Risk Score** | **10 — P2 MEDIUM**                                             |
| Source         | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`requireRole` logs at three points with the user's identity:

```ts
console.log(`[AUTH - CHECKING] ➤ ${label} — required: …`);
console.warn(`[AUTH - DENY] ✕ ${label} — … | id=${id} email=${email} role=…`);
console.log(
  `[AUTH - ALLOW] >_ ${label} — access granted | id=${id} email=${email} …`,
);
```

That is at least three lines **per guarded API call**, including the success path, carrying email and user id. Over a day of catalogue browsing with cart/wishlist polling this is a large log bill on Vercel, it buries real warnings, and it persists customer email addresses in a third-party log store with no retention policy.

## Files of record

- `utils/Auth/Auth.requireRole.util.ts`

## Fix

Drop the two `console.log` lines (keep the denies, redact the email to a hash or omit it), and gate verbose auth logging behind a `DEBUG_AUTH` env flag.

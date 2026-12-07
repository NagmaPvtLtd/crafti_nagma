# N15 · Malformed `fieldName` in a settings URL becomes a 500, not a 400

| Meter          | Value                                                          |
| -------------- | -------------------------------------------------------------- |
| Impact         | 1 — wrong status code, noisy log                               |
| Likelihood     | 2 — truncated or hand-edited URL                               |
| **Risk Score** | **2 — P3 LOW**                                                 |
| Source         | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

Both settings handlers decode the path segment inside the main `try`:

```ts
const { fieldName } = await ctx.params;
const original = decodeURIComponent(fieldName); // URIError on "backend:%"
```

`decodeURIComponent` throws `URIError: URI malformed` for a lone `%` or a truncated escape. The outer catch maps any error to `500 Internal error`, so a malformed URL looks like a server fault. The same pattern exists in `PUT` and `DELETE`.

## Files of record

- `app/api/admin/settings/[fieldName]/route.ts` (`PUT`, `DELETE`)

## Fix

Decode in a small helper that returns `null` on failure and answer `400 { error: "That setting name is not valid" }`.

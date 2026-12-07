# N8 · The "last super admin" check is a race — two concurrent demotions can remove every super admin

| Meter | Value |
|---|---|
| Impact | 4 — no account left that can change settings or roles |
| Likelihood | 2 — needs two admins acting together |
| **Risk Score** | **8 — P3 LOW** |
| Source | full-page sweep (the guard exists; its concurrency does not) |

## Problem

`PATCH /api/admin/users/[userId]` guards the last super admin like this:

```ts
const [countRows] = await p.query(`SELECT COUNT(*) AS total FROM users WHERE role = 'super_admin'`);
if (Number(countRows[0]?.total ?? 0) <= 1) return 409;
…
await p.execute(`UPDATE users SET role = ? WHERE id = ?`, [nextRole, userId]);
```

The count and the update are separate statements on separate pool connections with no transaction and no lock. Two super admins demoting each other at the same moment both read `2`, both pass, and both writes land — leaving zero super admins. `requireSuperAdmin` then has no one to admit, and settings can never be fixed from the UI.

## Files of record

- `app/api/admin/users/[userId]/route.ts` (`PATCH`)

## Fix

`SELECT … FOR UPDATE` the super-admin rows (or take a `GET_LOCK`/Redis mutex) inside a transaction, re-count, then update. Answer 409 on the second request.

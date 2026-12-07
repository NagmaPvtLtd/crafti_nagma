# N2 · Demoted staff keep their old role until the 6-month token expires

| Meter          | Value                                                          |
| -------------- | -------------------------------------------------------------- |
| Impact         | 4 — a demoted admin keeps admin powers                         |
| Likelihood     | 3 — any role change in normal operation                        |
| **Risk Score** | **12 — P2 HIGH**                                               |
| Source         | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |
| Migration      | `20261207104601518_role_version.sql`                           |

## Problem

`jwt` refreshes `role`, `status`, `profile_completed` from the database **only when it has an email to look up**, and that email is set only by:

```ts
if (account?.provider === "google" && profile) emailToCheck = …
if (user?.email) emailToCheck = user.email          // sign-in
if (trigger === "update" && t.email) emailToCheck = t.email
```

On every later request there is no `account`, no `user` and no `"update"` trigger, so the token is returned untouched. `getToken()` in `proxy.ts` and `getServerSession()` in `requireRole` both read that stale token.

`PATCH /api/admin/users/[userId]` changes `users.role` and writes an audit row, but **does not revoke the target's sessions** (`user_sessions` rows are deleted only on password change and at sign-in pruning). So a manager demoted to customer keeps manager API access and `/manager` / `/admin` pages for up to `SESSION_MAX_AGE_SECONDS` (6 months), and the reverse is true for a promotion.

## Files of record

- `app/api/auth/[...nextauth]/route.ts:472-540` (`jwt`)
- `app/api/admin/users/[userId]/route.ts` (`PATCH`, role update)
- `proxy.ts` (`getToken`, role weight)
- `utils/Auth/Auth.requireRole.util.ts`

## Fix

Two independent halves, both required:

1. **Revoke the target's sessions on a role change.** `requireRole` already validates the caller's `user_sessions` row on every guarded request (`Auth.requireRole.util.ts:240-256`), so deleting the rows invalidates every stale token belonging to that user immediately.
2. **Bump a `role_version` column on every role/status change and carry it in the JWT.** `jwt` compares the token's `role_version` against the DB and rebuilds the claims on a mismatch, so a token can never outlive the authority it was minted with — even if a future code path forgets to revoke sessions.

Half 1 alone fixes today's hole but leaves any later mutation path able to reintroduce it. Half 2 alone is correct but only takes effect on the next request that reaches a guarded route. Together: instant revocation plus a safety net.

Do the same on every **status** change (banned / inactive) for N1 — the ban route does not exist yet, so when it is added it must bump `role_version` and delete `user_sessions` rows as well.

---

# Steps

Sequential. Do not skip. Run `npx tsc --noEmit -p tsconfig.json` and `npx eslint` on every touched path at the end.

## 1. Migration — add `role_version` to `users`

Create **`src/lib/Database/Migrations/20261207104601518_role_version.sql`**.

The runner (`migration.runner.db.ts`) sorts migration files lexicographically, executes each one once, then records its filename in `migrations` — so the timestamp prefix is what orders the run, and it **must** be `20261207104601518` (later than `20261206132245971_variant_stock_sync.sql`, the current newest).

```sql
-- Token freshness stamp: bumped whenever users.role or users.status changes so a
-- stale JWT can no longer carry old authority until SESSION_MAX_AGE_SECONDS (6 months).
ALTER TABLE users
    ADD COLUMN role_version INT UNSIGNED NOT NULL DEFAULT 0;
```

Notes:

- `NOT NULL DEFAULT 0` backfills every existing row in one statement — no data update needed.
- A bump is `role_version = role_version + 1`, never a timestamp comparison, so clock skew and equal-second writes cannot make two different changes look identical.
- If a `status` column change is also made part of N1, use the same column — do not add a second version column.

## 2. Revoke sessions in the role-change route

File: **`src/app/api/admin/users/[userId]/route.ts`**, `PATCH`.

Inside the `try` block, immediately after the existing `UPDATE users` (currently lines 169-173):

```ts
const now = getCurrentDateTime();
await p.execute(
  `UPDATE users SET role = ?, role_version = role_version + 1, updated_at = ? WHERE id = ?`,
  [nextRole, now, userId],
);

/* A role change invalidates every token minted with the old role. requireRole
   re-checks this table on each guarded request, so a fresh sign-in is forced. */
await p.execute(`DELETE FROM user_sessions WHERE user_id = ?`, [userId]);
```

Notes:

- `role_version` is bumped in the same statement as the role write, so no window exists where the role is new but the version is old.
- Deleting the session rows is what makes demotion **immediate**; the version bump is what makes it **correct** even if rows survive.
- Do not delete rows before the audit write if a failure there would leave the user signed out with an unchanged role — update + revoke first, audit after, exactly as the current order.
- Extend the audit metadata (`metadata` block at lines 175-186) with `sessionsRevoked: true` so the log states that the user was signed out, not just re-labelled.

## 3. Teach the token about `role_version`

### 3a. Types — `src/types/User/JWT.types.ts`

Add to `MyJWT`:

```ts
/** users.role_version when this token's claims were last refreshed. */
role_version?: number;
```

Add to `SessionUserClient` only if the UI needs it — it should not; keep the token field off the client session.

### 3b. `jwt` callback — `src/app/api/auth/[...nextauth]/route.ts`

Two changes:

a) In the `SELECT` (currently lines 493-500) add `role_version`:

```ts
`SELECT id, first_name, last_name, full_name, email,
        google_profile_picture,
        role, status, profile_completed, role_version
   FROM users
  WHERE email = ?`;
```

b) Copy it onto the token next to the other claims (currently lines 502-510):

```ts
t.role_version = Number(dbUser.role_version ?? 0);
```

c) **The actual fix** — the early return at line 487 is what freezes the token. Replace it so a stale version forces a refresh even without an email:

```ts
if (!emailToCheck) return t;
```

becomes

```ts
if (!emailToCheck) {
  /* No sign-in context: only refresh when the DB says the token's claims are
     out of date. One indexed primary-key read, so this stays cheap on the hot
     path. A missing token version forces a refresh (tokens minted before the
     migration do not carry one). */
  const targetId = t.id;
  if (!targetId) return t;

  const pool = await getPool();
  const [versionRows] = await pool.query<UserRow[]>(
    `SELECT role_version FROM users WHERE id = ? LIMIT 1`,
    [targetId],
  );

  const dbVersion = Number(versionRows[0]?.role_version ?? 0);
  if (versionRows.length > 0 && t.role_version === dbVersion) return t;

  /* Version moved (or the row is gone) — fall through and rebuild the claims. */
  emailToCheck = t.email ?? null;
  if (!emailToCheck) return t;
}
```

Notes:

- Keep the existing full-refresh branch above untouched; this only extends the "nothing to look up" case.
- If the user row is gone, the `SELECT` returns nothing and the block falls through to `return t` — the token keeps its last known claims. Leave that behaviour as-is (a deleted user's session rows are already gone via `ON DELETE CASCADE`, so `requireRole` 401s on the next guarded request); do not invent a role for a row that no longer exists.
- `t.id` must already exist on the token; it is set at sign-in (line 504). Tokens minted before this change still have it.

## 4. Make the client notice the revocation

`requireRole` returns **401** "Your session is no longer active. Please sign in again." (lines 229-235 / 247-256) — a genuine 401 can also come from `proxy.ts` for API groups, which already returns JSON 401 at the edge. Verify the UI turns a 401 into a sign-out + `/login?error=` redirect rather than a generic toast, and that `proxy.ts` page guards (`respondUnauthorized`) redirect to `/login?callbackUrl=…` with the locale preserved (see `51-N9-locale-lost-on-redirect.md`).

## 5. Verify

1. `ensureDatabaseExists()` + `runMigrations(pool)` applies `20261207104601518_role_version.sql` exactly once; the row lands in `migrations` and `users.role_version` is `0` everywhere.
2. **Demotion:** sign in as a super admin (A) and as a plain admin (B) in two browser profiles. From A, demote B via `PATCH /api/admin/users/<B-id>` — the route refuses a self-change (`409`, line 101), so it must be two accounts. Refresh B's tab → the next guarded request must `401` and force a fresh sign-in.
3. **Promotion:** from A, promote B back to admin. B's tab must reach `/admin` after a refresh, without signing out.
4. **No false refresh:** with no role change, confirm a guarded request performs the `role_version` read and returns early (`[DB]` no UPDATE) — watch that the log does not show a re-sign-in or session re-insert.
5. **Legacy token:** clear `role_version` from a token (or use one minted before the migration) → it must refresh once, not stay stale.
6. `npx tsc --noEmit -p tsconfig.json` and `npx eslint` on all touched files.

## 6. Close out

Re-read this file; if nothing new was appended, delete it.

---

## Files to touch

| File                                                             | Change                                                             |
| ---------------------------------------------------------------- | ------------------------------------------------------------------ |
| `src/lib/Database/Migrations/20261207104601518_role_version.sql` | **new** — `ALTER TABLE users ADD COLUMN role_version`              |
| `src/app/api/admin/users/[userId]/route.ts`                      | bump `role_version`, delete `user_sessions`, extend audit metadata |
| `src/app/api/auth/[...nextauth]/route.ts`                        | select + stamp + compare `role_version` in `jwt`                   |
| `src/types/User/JWT.types.ts`                                    | add `role_version?: number` to `MyJWT`                             |

Not changed: `proxy.ts` and `Auth.requireRole.util.ts` already read the token and already check `user_sessions`; they inherit the fix.

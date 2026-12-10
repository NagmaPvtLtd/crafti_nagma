# Only customer routes (`requireOnlyRole`)

These are API routes where **only the `customer` role** may pass. A `manager`, `admin` or `super_admin` is refused with `403`, even though a higher role normally inherits a lower role's access.

The check happens in the guard itself: `requireOnlyRole` forces `allowHigherRoles: false`.

Definition file: `src/utils/Auth/Auth.requireRole.util.ts`

## Routes using `requireOnlyRole`

| API route                         | File path                                    | Handler | Role allowed    | `forbiddenMessage`                                                                                               |
| --------------------------------- | -------------------------------------------- | ------- | --------------- | ---------------------------------------------------------------------------------------------------------------- |
| `POST /api/public/reviews/submit` | `src/app/api/public/reviews/submit/route.ts` | `POST`  | `customer` only | "Only customer accounts can submit a review. Manager, admin and super admin accounts cannot post reviews."       |
| `POST /api/user/suggestions`      | `src/app/api/user/suggestions/route.ts`      | `POST`  | `customer` only | "Only customer accounts can send a suggestion. Manager, admin and super admin accounts cannot send suggestions." |

## How to cross-check

1. Open `src/utils/Auth/Auth.requireRole.util.ts` and confirm `requireOnlyRole` still forces `allowHigherRoles: false`.
2. Open each file above and confirm the call is `requireOnlyRole(["customer"], { ... })`.
3. Search the whole project for `requireOnlyRole`. The definition, this doc and these two route files should be the only hits. If a new hit appears in a route file, add it to the table above.

# Project-specific instructions — crafti_nagma

The concrete half of `src/assets/docs/README_GENERIC_PROJECT_INSTRUCTIONS.md`. The rules and the reasoning live there; this file only says where **this** repository's answers already are and which ones must never be rewritten. If a line here stops matching the code, fix this file — it is documentation of the codebase, not an aspiration.

Stack: Next.js 16 App Router (`src/app`, localised routes under `[locale]`), React 19, TypeScript, Tailwind 4, next-intl, next-auth v4, MySQL through `mysql2` (`src/lib/Database`), Upstash Redis, ImageKit, axios, zod 4, lucide-react, react-hot-toast, ulid.

## Reuse check — this project's canonical homes

Search these before concluding that something must be written:

- `src/utils/*`
  - `Api/apiResponse.util.ts` — `invalidInput`, `apiError`, `isDuplicateEntry`.
  - `Auth/` — `requireAuth`, `requireRole`, `requireAdmin`, `requireManager`, `requireSuperAdmin`, `requireOnlyRole`, `AuthErrors`, and the default export `getApiErrorMessage` from `Auth.axiosErrorHelper.util.ts`.
  - `Formator/` — `formatCurrency`, `toNumber`, date helpers.
  - `ValueFetcher/getDateTime.util.ts` — `getCurrentDateTime`.
  - `generateULID.util.ts` — `generateULID("<prefix>")`.
  - Domain helpers — `Pricing`, `Slug`, `Tags`, `AdminRange`, `Cart`, `Wishlist`, `Product`, `ProductStudio`, `Review`, `Heartbeat`, `Imagekit`, plus `main.util.ts` and `TTL.util.ts`.
- `src/types/*` together with `src/utils/zod/*` and `src/utils/zod-schema/*` — response shapes, DB row types, schemas and their inferred input types.
- `src/app/(components)/*` — shared UI:
  - `utils/PageWrapper.tsx`, `utils/ErrorState.tsx`, `utils/SectionDiv.tsx` (`SectionDivider`, `SectionEyebrow`), `utils/ConfirmDialog.tsx`, `utils/TagInput.tsx`, `utils/PhotoViewer.tsx`.
  - `utils/Form/*` — `Field`, `TextInput`, `PasswordInput`, `Textarea`, `DimensionFields`, `formErrors`, `fieldStyles`.
  - `utils/Hooks/*` — `useDebouncedValue`, `useWishlist`; `src/hooks/Heartbeat.hook.tsx`.
  - `CustomLoader.tsx` (default export) sits one level above `utils/`, next to `Footer.tsx`, `GoBack.tsx` and `MetricChartCard.tsx`.
- `src/lib/Database` (`getPool` from `main.db.ts`), `src/lib/Redis`, `src/lib/ImageKit`.
- `src/services/*` — `AuditLog`, `Imagekit`, `RedisKey`, `Setting`.
- The sibling route handler under `src/app/api/<area>/<resource>/route.ts` (areas: `admin`, `admin-super`, `auth`, `manager`, `public`, `user`) and that feature's README in `src/assets/docs/Project_Based`.

## Known traps — already solved here, never rewrite

- Axios error text → default export `getApiErrorMessage(err, fallback)` from `src/utils/Auth/Auth.axiosErrorHelper.util.ts`. No local `errorMessage` / `getErrorMessage`, no inline `err.response?.data?.error` extraction.
- Validation 400 → `invalidInput(...)`; duplicate key → `isDuplicateEntry(...)`; both from `src/utils/Api/apiResponse.util.ts`.
- Money → `formatCurrency`; numeric DB strings → `toNumber`; timestamps → `getCurrentDateTime`; ids → `generateULID("<prefix>")`.
- Auth in a route → `requireAuth` / `requireRole` / role wrappers from `src/utils/Auth/Auth.requireRole.util.ts`, never a hand-rolled `getServerSession` check inside a route.
- Page shell, loading, error and section headers → `PageWrapper`, `CustomLoader`, `ErrorState`, `SectionDivider`, `SectionEyebrow`.
- Learn the building blocks before adding one: `src/app/(components)` shows how pages compose shared UI, `src/utils` holds behaviour, and `src/lib` + `src/services` reach MySQL, Redis and ImageKit. Pasting a "small" function that already exists in `src/utils` is exactly the failure mode this section exists to prevent.

## Images and links

- `next/image` and `next/link` as described in the generic document.
- `next.config.ts` → `images.remotePatterns` allows exactly `lh3.googleusercontent.com/**` and `ik.imagekit.io/nagmapvtltd/**`. A new remote host is added there first, never worked around with a plain `<img>`.
- No `@next/next/no-img-element` eslint-disable comments; convert the element to `<Image />`.

## Icons

- `lucide-react` only, sized and coloured with Tailwind classes like the rest of the app (`<Clock className="h-3.5 w-3.5" />`).
- No emoji anywhere — UI copy, toasts, badges, comments, commit messages, docs included.

## Server to Client boundary

- A Server Component hands a `"use client"` component plain data only. Project pattern: pass an icon **name** (`"heart"`, `"package"`) that the client file resolves from its own map, or pass `children` — never an `icon={Heart}` prop.
- Symptom here: the page returns `200`, then the browser console reports "Functions cannot be passed directly to Client Components" or "Only plain objects can be passed to Client Components from Server Components". Fix the prop, not the page.

## Remembered UI state

- Keys are namespaced `crafti:<area>:<thing>` — existing examples: `crafti:pricing-quiz:labour` (with the quiz's salary / hours / days), `WhatsappFloating`'s dismissal, and `Heartbeat.hook`'s session flag.
- Never read storage in a `useState` initialiser; read it in the handler that opens the surface and write on every change, with `try/catch` around parsing and writing.
- Anything that must outlive the tab (preferences, draft orders) goes into MySQL behind an API, not `sessionStorage`.

## Verification

- Do not start `next dev`, do not curl API endpoints or pages, do not click through the app — the owner does that manual testing.
- Static checks only: `npx tsc --noEmit`, `npx eslint` on the touched files, `npx next typegen` when routes or pages changed, and `npm run i18n:check` when translation keys moved.
- No throwaway probe scripts. Anything runtime-dependent is reported as **manually untested**.

## Git

The rules in the generic document apply unchanged; there is no project-specific exception. No staging, no commits, no pushes, no history rewriting without the owner asking for that exact command in that exact turn.

## Where documentation lives in this repository

- `src/assets/docs/*` (root) — generic, reusable instructions. `src/assets/docs/README.md` declares them read-only: edit or rename only when the owner asks.
- `src/assets/docs/Project_Based/*` — this project's feature READMEs (API structure, auth sessions, cart, collections, migrations, product studio, thumbnails, UI/UX, user manager, wishlist, internationalisation, `PROJECT_STRUCTURE.md`). New project documentation goes here.
- `src/assets/TODO/*` — the owner's working queue; `TODO/README.md` defines the read, execute, delete loop.
- `src/assets/TODO/Brainstorming/*` — the owner's private idea space. Do not read or execute files there unless the owner points at one explicitly.
- This file — `src/assets/TODO/Brainstorming/README_PROJECT_SPECIFIC_INSTRUCTIONS.md`.

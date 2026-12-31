import { NextResponse } from "next/server";

/**
 * A JSON response an intermediary must never cache.
 *
 * Per-user payloads (cart, wishlist, profile) and the failures that describe them
 * carry `Cache-Control: no-store` on every branch, including errors: a 200 that
 * lists one shopper's lines must not be replayed for another, and an error still
 * describes state that just changed. `init` passes through, so a status or an
 * extra header still works.
 */
export function noStore(payload: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "no-store");

  return NextResponse.json(payload, { ...init, headers });
}

/**
 * Standard 400 for schema failures. Shape matches what the client forms read:
 * `{ error, details: { field: [message] } }`.
 */
export function invalidInput(details: Record<string, string[]>) {
  return noStore({ error: "Validation failed", details }, { status: 400 });
}

/**
 * A failure the client branches on: a human message plus a stable machine code.
 *
 * `no-store`, because a failure still describes state that just changed (a race
 * lost, a piece already saved) and must never be cached.
 */
export function apiError(
  status: number,
  code: string,
  error: string,
  details?: Record<string, number | string>,
) {
  return noStore(
    details ? { error, code, details } : { error, code },
    { status },
  );
}

/** MySQL unique-key violation — a code, slug, SKU or name is already taken. */
export function isDuplicateEntry(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: string }).code === "ER_DUP_ENTRY"
  );
}

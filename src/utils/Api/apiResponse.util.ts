import { NextResponse } from "next/server";

/**
 * Standard 400 for schema failures. Shape matches what the client forms read:
 * `{ error, details: { field: [message] } }`.
 */
export function invalidInput(details: Record<string, string[]>) {
  return NextResponse.json(
    { error: "Validation failed", details },
    { status: 400 },
  );
}

/**
 * A failure the client branches on: a human message plus a stable machine code.
 *
 * `no-store`, because a failure still describes state that just changed (a race
 * lost, a piece already saved) and must never be cached.
 */
export function apiError(status: number, code: string, error: string) {
  return NextResponse.json(
    { error, code },
    { status, headers: { "Cache-Control": "no-store" } },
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

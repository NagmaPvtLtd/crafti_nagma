"use client";

import axios from "axios";

import type {
  WishlistIdsResponse,
  WishlistResponse,
} from "../../types/Wishlist.types";

/**
 * The heart's state, shared by every surface in the tab.
 *
 *   unknown - the ids are still loading; hearts are locked
 *   ready   - `variantIds` is the truth
 *   guest   - nobody is signed in; hearts still work and send them to login
 */
export type WishlistStatus = "unknown" | "ready" | "guest";

export type WishlistSnapshot = {
  status: WishlistStatus;
  variantIds: ReadonlySet<string>;
};

export type WishlistMutationResult =
  | { ok: true; payload: WishlistResponse }
  | { ok: false; status: number; code: string | null; error: string };

const EMPTY_IDS: ReadonlySet<string> = new Set<string>();

/** The same frozen object on every server render, so SSR never loops. */
const SERVER_SNAPSHOT: WishlistSnapshot = Object.freeze({
  status: "unknown" as const,
  variantIds: EMPTY_IDS,
});

let snapshot: WishlistSnapshot = { status: "unknown", variantIds: EMPTY_IDS };

const listeners = new Set<() => void>();

let inFlight: Promise<void> | null = null;
let lastFetchAt = 0;

/**
 * Bumped on logout. A response that started under an older generation is
 * discarded, so a slow ids request from the previous account can never paint
 * that account's hearts after a sign-out.
 */
let generation = 0;

/* -------------------------------------------------------------------------- */
/*  Cross-tab fan-out                                                         */
/* -------------------------------------------------------------------------- */

const CHANNEL_NAME = "wishlist";

let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (
    typeof window === "undefined" ||
    typeof BroadcastChannel === "undefined"
  ) {
    return null;
  }

  if (!channel) {
    channel = new BroadcastChannel(CHANNEL_NAME);
    /* A saving in another tab only asks for fresh ids - it never trusts the
       message body, so the database stays the single source of truth. */
    channel.onmessage = () => {
      void fetchWishlistIds({ force: true });
    };
  }

  return channel;
}

function postChange(): void {
  getChannel()?.postMessage({ type: "wishlist:changed" });
}

/* -------------------------------------------------------------------------- */
/*  Store lifecycle                                                           */
/* -------------------------------------------------------------------------- */

function setSnapshot(next: WishlistSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

export function subscribeWishlist(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWishlistSnapshot(): WishlistSnapshot {
  return snapshot;
}

export function getWishlistServerSnapshot(): WishlistSnapshot {
  return SERVER_SNAPSHOT;
}

/**
 * Fetches the saved ids.
 *
 * @param {Object} [options] - Freshness controls
 * @param {number} [options.minAgeMs] - Skip when the last answer is younger
 * @param {boolean} [options.force] - Ignore `minAgeMs` (cross-tab, focus)
 * @returns {Promise<void>} Resolves when the attempt settled
 *
 * @description Concurrent calls share one request. A `401` is a normal state
 *              (`guest`), not an error; any other failure keeps the last known
 *              set so a flaky network never blanks the hearts.
 */
export async function fetchWishlistIds(
  options: {
    minAgeMs?: number;
    force?: boolean;
  } = {},
): Promise<void> {
  if (inFlight) return inFlight;

  const minAge = options.minAgeMs ?? 30_000;
  if (!options.force && Date.now() - lastFetchAt < minAge) return;

  const gen = generation;

  inFlight = (async () => {
    let unauthorized = false;

    try {
      const { data } = await axios.get<WishlistIdsResponse>(
        "/api/user/wishlist/ids",
      );
      if (gen === generation) {
        setSnapshot({ status: "ready", variantIds: new Set(data.variantIds) });
      }
    } catch (err) {
      const status = axios.isAxiosError(err) ? (err.response?.status ?? 0) : 0;
      unauthorized = status === 401;
      if (unauthorized && gen === generation) {
        setSnapshot({ status: "guest", variantIds: EMPTY_IDS });
      }
    } finally {
      /* A request from before a reset must not clear the pointer to the newer
         request, nor stamp the clock for an answer nobody will use. A 401 is
         not stamped either, so the next mount asks again (a login may have
         happened in between). */
      if (gen === generation) {
        lastFetchAt = unauthorized ? 0 : Date.now();
        inFlight = null;
      }
    }
  })();

  return inFlight;
}

/** Replaces the ids with a list the caller already has (a list GET answered). */
export function setWishlistIds(variantIds: string[]): void {
  lastFetchAt = Date.now();
  setSnapshot({ status: "ready", variantIds: new Set(variantIds) });
}

/** Replaces the ids with a mutation's own response, which is always the truth. */
export function syncWishlist(payload: WishlistResponse): void {
  setWishlistIds(payload.variantIds);
}

/**
 * Forgets everything: used on sign-out (this tab and, via the window event, any
 * component that observed it). The next heart asks for ids again.
 */
export function resetWishlist(): void {
  generation += 1;
  lastFetchAt = 0;
  inFlight = null;
  setSnapshot({ status: "unknown", variantIds: EMPTY_IDS });
}

/* -------------------------------------------------------------------------- */
/*  Mutations - optimistic, corrected by the response or its error code        */
/* -------------------------------------------------------------------------- */

/**
 * Saves one version.
 *
 * @param {string} variantId - `product_variants.id`
 * @returns {Promise<WishlistMutationResult>} The write's outcome
 *
 * @description The heart fills immediately and the server settles it. A `409
 *              ALREADY_SAVED` means another tab won the race and the optimistic
 *              state was right, so it is kept; any other failure rolls back to
 *              the set from before the tap. `401` switches the store to `guest`.
 */
export async function addToWishlist(
  variantId: string,
): Promise<WishlistMutationResult> {
  const gen = generation;
  const previous = snapshot.variantIds;

  setSnapshot({
    status: "ready",
    variantIds: new Set([...previous, variantId]),
  });

  try {
    const { data } = await axios.post<WishlistResponse>("/api/user/wishlist", {
      variantId,
    });

    if (gen === generation) syncWishlist(data);
    postChange();
    return { ok: true, payload: data };
  } catch (err) {
    const status = axios.isAxiosError(err) ? (err.response?.status ?? 0) : 0;
    const body = axios.isAxiosError(err)
      ? (err.response?.data as { error?: string; code?: string } | undefined)
      : undefined;
    const code = body?.code ?? null;
    const error = body?.error ?? "Could not save this piece";

    if (gen !== generation) return { ok: false, status, code, error };

    if (status === 409 && code === "ALREADY_SAVED") {
      postChange();
      return { ok: false, status, code, error };
    }

    if (status === 401) {
      setSnapshot({ status: "guest", variantIds: EMPTY_IDS });
    } else {
      setSnapshot({ status: "ready", variantIds: previous });
    }

    return { ok: false, status, code, error };
  }
}

/**
 * Removes one saved version.
 *
 * @param {string} variantId - `product_variants.id`
 * @returns {Promise<WishlistMutationResult>} The write's outcome
 *
 * @description Mirrors {@link addToWishlist}: the heart empties at once, a `404
 *              NOT_SAVED` means it was already gone (so the emptied state is
 *              right), and any other failure restores it.
 */
export async function removeFromWishlist(
  variantId: string,
): Promise<WishlistMutationResult> {
  const gen = generation;
  const previous = snapshot.variantIds;

  const next = new Set(previous);
  next.delete(variantId);
  setSnapshot({ status: "ready", variantIds: next });

  try {
    const { data } = await axios.delete<WishlistResponse>(
      `/api/user/wishlist/${encodeURIComponent(variantId)}`,
    );

    if (gen === generation) syncWishlist(data);
    postChange();
    return { ok: true, payload: data };
  } catch (err) {
    const status = axios.isAxiosError(err) ? (err.response?.status ?? 0) : 0;
    const body = axios.isAxiosError(err)
      ? (err.response?.data as { error?: string; code?: string } | undefined)
      : undefined;
    const code = body?.code ?? null;
    const error = body?.error ?? "Could not remove this piece";

    if (gen !== generation) return { ok: false, status, code, error };

    if (status === 404 && code === "NOT_SAVED") {
      postChange();
      return { ok: false, status, code, error };
    }

    if (status === 401) {
      setSnapshot({ status: "guest", variantIds: EMPTY_IDS });
    } else {
      setSnapshot({ status: "ready", variantIds: previous });
    }

    return { ok: false, status, code, error };
  }
}

/* Sign-out clears the tab's set; the event keeps this store decoupled from
   every component that triggers it. */
if (typeof window !== "undefined") {
  window.addEventListener("wishlist:reset", () => resetWishlist());
}

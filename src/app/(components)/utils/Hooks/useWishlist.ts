"use client";

import { useEffect, useSyncExternalStore } from "react";

import {
  fetchWishlistIds,
  getWishlistServerSnapshot,
  getWishlistSnapshot,
  subscribeWishlist,
  type WishlistStatus,
} from "../../../../utils/Wishlist/wishlistStore";

/**
 * The heart's state for the current tab.
 *
 * @returns {Object} `status`, the saved `variantIds`, and `isSaved(id)`
 *
 * @description Reads the shared store, loads the ids once on mount, and refetches
 *              when the tab regains focus after a minute - so a heart saved on a
 *              phone shows up on the laptop without a reload. `isSaved()` is
 *              deliberately `false` until the ids arrive: the heart must never
 *              guess, which is why it is locked while `status` is `unknown`.
 */
export function useWishlist() {
  const snapshot = useSyncExternalStore(
    subscribeWishlist,
    getWishlistSnapshot,
    getWishlistServerSnapshot,
  );

  useEffect(() => {
    void fetchWishlistIds({ minAgeMs: 30_000 });

    const onFocus = () => {
      void fetchWishlistIds({ minAgeMs: 60_000 });
    };

    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const status: WishlistStatus = snapshot.status;

  return {
    status,
    variantIds: snapshot.variantIds,
    isSaved: (variantId?: string | null): boolean =>
      Boolean(
        variantId && status === "ready" && snapshot.variantIds.has(variantId),
      ),
  };
}

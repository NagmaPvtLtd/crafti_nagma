/**
 * The most versions one wishlist can hold.
 *
 * A wishlist is a shortlist, not a save-everything bucket: every extra row is
 * another card on /dashboard/wishlist and another id in the heart's ids payload.
 * The cap counts ROWS (saved versions), so two versions of one product use two.
 */
export const MAX_WISHLIST_ITEMS = 25;

/** The one user-facing copy string for a full wishlist. */
export const WISHLIST_FULL_MESSAGE = `Your wishlist holds ${MAX_WISHLIST_ITEMS} pieces - remove one to save another`;

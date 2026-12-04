/**
 * ═════════════════════════════════════════════════════════════════════
 *  Review limits — shared by the server schema and the review form
 * ═════════════════════════════════════════════════════════════════════
 *
 *  Client-safe on purpose: `review.util.ts` performs queries and is
 *  `server-only`, so the numbers live here where the zod schemas and the
 *  browser form can both import them and can never drift apart.
 * ═════════════════════════════════════════════════════════════════════
 */

/** Longest review title, in characters. */
export const REVIEW_TITLE_MAX = 120;

/** Longest review comment, in characters. */
export const REVIEW_COMMENT_MAX = 2000;

/** One photo per review — enforced in the form, the API and this constant. */
export const REVIEW_MAX_PHOTOS = 1;

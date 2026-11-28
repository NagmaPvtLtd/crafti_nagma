import { z } from "zod";

const variantId = z
  .string()
  .trim()
  .min(2, "A version is required")
  .max(40, "That version reference is not valid");

/** `POST /api/user/wishlist` - the one version to save. */
export const wishlistAddSchema = z.object({ variantId });

export type WishlistAddInput = z.infer<typeof wishlistAddSchema>;

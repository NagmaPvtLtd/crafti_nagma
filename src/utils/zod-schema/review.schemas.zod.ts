import { z } from "zod";

import {
  IMAGEKIT_MAX_FILE_BYTES,
  IMAGEKIT_MAX_FILE_LABEL,
} from "../Imagekit/imagekit.util";
import {
  REVIEW_COMMENT_MAX,
  REVIEW_TITLE_MAX,
} from "../Review/reviewLimit.util";

/* -------------------------------------------------------------------------- */
/* Shared pieces                                                              */
/* -------------------------------------------------------------------------- */

/**
 * @brief The one photo a review may carry.
 *
 * Photos are original uploads, so the same 15 MB per-file ceiling as the
 * product studio applies. Only image types are accepted, and SVG is refused:
 * ImageKit stores non-raster formats untouched, and an SVG can carry script.
 */
export const reviewPhotoSchema = z
  .instanceof(File)
  .refine((file) => file.size > 0, {
    error: "Choose a photo to upload",
  })
  .refine((file) => file.size <= IMAGEKIT_MAX_FILE_BYTES, {
    error: `Photo must be ${IMAGEKIT_MAX_FILE_LABEL} or smaller`,
  })
  .refine(
    (file) =>
      file.type === "" ||
      (file.type.startsWith("image/") && file.type !== "image/svg+xml"),
    {
      error: "Photo must be an image",
    },
  );

/** Any reference a review route accepts: a version id or its SKU. */
const reviewVariantRef = z
  .string()
  .trim()
  .min(2, { error: "Choose a product version" })
  .max(100, { error: "That version reference is not valid" });

/** A review row id — `product_reviews.id` is CHAR(40). */
const reviewRowId = z
  .string()
  .trim()
  .min(2, { error: "Review not found" })
  .max(100, { error: "Review not found" });

/** Title/comment: trimmed, length-limited, blank becomes `null`. */
const reviewTitleField = z
  .string()
  .trim()
  .max(REVIEW_TITLE_MAX, {
    error: `Title must be at most ${REVIEW_TITLE_MAX} characters`,
  })
  .transform((value) => value || null)
  .optional()
  .default(null);

const reviewCommentField = z
  .string()
  .trim()
  .max(REVIEW_COMMENT_MAX, {
    error: `Comment must be at most ${REVIEW_COMMENT_MAX} characters`,
  })
  .transform((value) => value || null)
  .optional()
  .default(null);

const reviewRatingField = z.coerce
  .number({ error: "Choose a rating" })
  .int({ error: "Rating must be a whole number" })
  .min(1, { error: "Choose a rating" })
  .max(5, { error: "Rating must be between 1 and 5" })
  .default(5);

/* -------------------------------------------------------------------------- */
/* Inputs                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * @brief Fields a shopper may send with a review.
 *
 * `variantId` is part of the body (form field or JSON), so the version the
 * review belongs to is validated with the same parse as the text. Stars are
 * mandatory and default to 5; title, comment and photo are all optional. The
 * parser trims text and turns blank strings into null, so the database only
 * ever holds real content.
 */
export const submitReviewSchema = z.object({
  variantId: reviewVariantRef,
  rating: reviewRatingField,
  title: reviewTitleField,
  comment: reviewCommentField,
});

export type SubmitReviewInput = z.infer<typeof submitReviewSchema>;

/**
 * @brief Client-side gate before the composer posts.
 *
 * Same title/comment limits as the server (imported, never copied), without
 * the coercion and blank-to-null transforms that only the API needs.
 */
export const reviewFormSchema = z.object({
  rating: z
    .number({ error: "Choose a rating" })
    .int({ error: "Rating must be a whole number" })
    .min(1, { error: "Choose a rating" })
    .max(5, { error: "Rating must be between 1 and 5" }),
  title: z
    .string()
    .trim()
    .max(REVIEW_TITLE_MAX, {
      error: `Title must be at most ${REVIEW_TITLE_MAX} characters`,
    }),
  comment: z
    .string()
    .trim()
    .max(REVIEW_COMMENT_MAX, {
      error: `Comment must be at most ${REVIEW_COMMENT_MAX} characters`,
    }),
});

export type ReviewFormInput = z.infer<typeof reviewFormSchema>;

/**
 * @brief Admin moderation switch.
 *
 * Only one field is exposed: approving sets `isHidden` to false. Deleting is
 * a separate endpoint.
 */
export const reviewVisibilitySchema = z.object({
  isHidden: z.boolean({ error: "isHidden must be true or false" }),
});

export type ReviewVisibilityInput = z.infer<typeof reviewVisibilitySchema>;

/* -------------------------------------------------------------------------- */
/* Queries and route params                                                   */
/* -------------------------------------------------------------------------- */

/** `GET /api/public/reviews` — one version's approved reviews, paged. */
export const publicReviewsQuerySchema = z.object({
  variantId: z.string().trim().min(2).max(100).optional(),
  sku: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export type PublicReviewsQueryInput = z.infer<typeof publicReviewsQuerySchema>;

/** `GET /api/public/reviews/random` — how many cards the landing strip wants. */
export const spotlightReviewsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

export type SpotlightReviewsQueryInput = z.infer<
  typeof spotlightReviewsQuerySchema
>;

/** `GET /api/admin/reviews` — the review manager's search and paging. */
export const reviewListQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(100, { error: "Search must be at most 100 characters" })
    .default(""),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type ReviewListQueryInput = z.infer<typeof reviewListQuerySchema>;

/** `[variantId]` — one version's review page. */
export const reviewVariantParamsSchema = z.object({
  variantId: reviewVariantRef,
});

/** `[variantId]/[reviewId]` — one review inside its version. */
export const reviewVariantReviewParamsSchema = z.object({
  variantId: reviewVariantRef,
  reviewId: reviewRowId,
});

export type ReviewVariantParamsInput = z.infer<
  typeof reviewVariantParamsSchema
>;
export type ReviewVariantReviewParamsInput = z.infer<
  typeof reviewVariantReviewParamsSchema
>;

/* -------------------------------------------------------------------------- */
/* Responses                                                                  */
/* -------------------------------------------------------------------------- */

/* Runtime mirrors of `src/types/Review/review.types.ts`, so a client can prove
   the payload it received is the payload it was written against instead of
   trusting TypeScript alone. */

const reviewPhotoResponseSchema = z.object({
  id: z.string(),
  url: z.string(),
  altText: z.string().nullable(),
});

const reviewsSummarySchema = z.object({
  average: z.number(),
  count: z.number(),
  breakdown: z.array(
    z.object({
      rating: z.number(),
      count: z.number(),
    }),
  ),
});

const reviewsPaginationSchema = z.object({
  page: z.number(),
  limit: z.number(),
  total: z.number(),
  totalPages: z.number(),
});

/** `GET /api/public/reviews` */
export const publicReviewsResponseSchema = z.object({
  ok: z.literal(true),
  variant: z.object({
    id: z.string(),
    sku: z.string(),
    name: z.string().nullable(),
    productId: z.string(),
    productCode: z.string(),
    productName: z.string(),
    productSlug: z.string(),
  }),
  summary: reviewsSummarySchema,
  reviews: z.array(
    z.object({
      id: z.string(),
      rating: z.number(),
      title: z.string().nullable(),
      comment: z.string().nullable(),
      reviewerName: z.string(),
      reviewerImage: z.string().nullable(),
      photo: reviewPhotoResponseSchema.nullable(),
      createdAt: z.string(),
    }),
  ),
  pagination: reviewsPaginationSchema,
  viewer: z.object({
    signedIn: z.boolean(),
    hasReview: z.boolean(),
    reviewPending: z.boolean(),
  }),
});

/** `GET /api/public/reviews/random` */
export const spotlightReviewsResponseSchema = z.object({
  ok: z.literal(true),
  reviews: z.array(
    z.object({
      id: z.string(),
      rating: z.number(),
      title: z.string().nullable(),
      comment: z.string().nullable(),
      reviewerName: z.string(),
      reviewerImage: z.string().nullable(),
      productCode: z.string().nullable(),
      productName: z.string().nullable(),
      variantId: z.string().nullable(),
      variantName: z.string().nullable(),
      variantSku: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});

const reviewVariantStatusSchema = z.enum(["active", "inactive"]);

const adminReviewVariantSchema = z.object({
  id: z.string(),
  sku: z.string(),
  name: z.string().nullable(),
  status: reviewVariantStatusSchema,
  imageUrl: z.string().nullable(),
  reviewCount: z.number(),
  visibleCount: z.number(),
  pendingCount: z.number(),
  averageRating: z.number().nullable(),
});

/** `GET /api/admin/reviews` */
export const adminReviewsListResponseSchema = z.object({
  ok: z.literal(true),
  generatedAt: z.string(),
  query: z.object({
    search: z.string(),
    page: z.number(),
    limit: z.number(),
  }),
  pagination: reviewsPaginationSchema,
  products: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      slug: z.string(),
      imageUrl: z.string().nullable(),
      reviewCount: z.number(),
      visibleCount: z.number(),
      pendingCount: z.number(),
      averageRating: z.number().nullable(),
      variants: z.array(adminReviewVariantSchema),
    }),
  ),
});

/** `GET /api/admin/reviews/[variantId]` */
export const adminReviewVariantResponseSchema = z.object({
  ok: z.literal(true),
  variant: adminReviewVariantSchema.extend({
    productId: z.string(),
    productCode: z.string(),
    productName: z.string(),
    productSlug: z.string(),
  }),
  summary: reviewsSummarySchema,
  reviews: z.array(
    z.object({
      id: z.string(),
      rating: z.number(),
      title: z.string().nullable(),
      comment: z.string().nullable(),
      reviewerName: z.string(),
      reviewerId: z.string().nullable(),
      reviewerImage: z.string().nullable(),
      isHidden: z.boolean(),
      photo: reviewPhotoResponseSchema.nullable(),
      createdAt: z.string(),
    }),
  ),
});

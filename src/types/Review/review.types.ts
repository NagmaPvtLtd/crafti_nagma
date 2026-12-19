/**
 * Review.types.ts
 *
 * Shapes shared by the storefront review section, the customer submit
 * endpoint and the admin review manager. Reviews are variant-scoped:
 * a shopper reviews one version, and the section under that version lists
 * only that version's approved reviews.
 */

/* -------------------------------------------------------------------------- */
/* Shared row shapes */
/* -------------------------------------------------------------------------- */

export type ReviewPhoto = {
  id: string;
  url: string;
  altText: string | null;
};

export type ReviewRatingBucket = {
  /** 5 down to 1. */
  rating: number;
  count: number;
};

export type ReviewsPagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

/* -------------------------------------------------------------------------- */
/* Storefront */
/* -------------------------------------------------------------------------- */

export type PublicReview = {
  id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  reviewerName: string;
  /** Google profile picture, when the account still has one. */
  reviewerImage: string | null;
  /** At most one photo per review. */
  photo: ReviewPhoto | null;
  createdAt: string;
};

export type ReviewsSummary = {
  /** Approved average, already rounded to at most 2 decimals by SQL. */
  average: number;
  count: number;
  breakdown: ReviewRatingBucket[];
};

export type PublicReviewsVariant = {
  id: string;
  sku: string;
  name: string | null;
  productId: string;
  productCode: string;
  productName: string;
  productSlug: string;
};

export type PublicReviewsResponse = {
  ok: true;
  variant: PublicReviewsVariant;
  summary: ReviewsSummary;
  reviews: PublicReview[];
  pagination: ReviewsPagination;
  viewer: {
    signedIn: boolean;
    /** TRUE when this shopper already reviewed this variant, hidden or not. */
    hasReview: boolean;
    /** TRUE while that review is still hidden — i.e. waiting for an admin. */
    reviewPending: boolean;
  };
};

/**
 * One approved review on the landing strip.
 *
 * Carries nothing the product page's own list does not: the stars, the words,
 * who wrote them, and the product/version they were written about so the card
 * can say what is being praised and the full-screen view can open the piece.
 */
export type PublicSpotlightReview = {
  id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  reviewerName: string;
  /** Google profile picture, when the account still has one. */
  reviewerImage: string | null;
  /** NULL only when the reviewed product has since been deleted. */
  productCode: string | null;
  productSlug: string | null;
  productName: string | null;
  /** The version that was reviewed; NULL when the version was deleted. */
  variantId: string | null;
  /** The version name, falling back to its SKU like every other surface. */
  variantName: string | null;
  /** The version SKU — the "variant" query value on the product URL. */
  variantSku: string | null;
  createdAt: string;
};

export type SpotlightReviewsResponse = {
  ok: true;
  reviews: PublicSpotlightReview[];
};

export type SubmitReviewResponse = {
  ok: true;
  /** Shown verbatim after a successful submission. */
  message: string;
  review: {
    id: string;
    rating: number;
    isHidden: true;
    hasPhoto: boolean;
  };
};

/* -------------------------------------------------------------------------- */
/* Admin — list (rows are products, variants with reviews nested) */
/* -------------------------------------------------------------------------- */

export type ReviewVariantStatus = "active" | "inactive";

export type AdminReviewVariant = {
  id: string;
  sku: string;
  name: string | null;
  status: ReviewVariantStatus;
  /** The variant's own cover, falling back to the product image. */
  imageUrl: string | null;
  reviewCount: number;
  visibleCount: number;
  pendingCount: number;
  averageRating: number | null;
};

export type AdminReviewProduct = {
  id: string;
  code: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  reviewCount: number;
  visibleCount: number;
  pendingCount: number;
  averageRating: number | null;
  /** Only variants with at least one review, never the empty ones. */
  variants: AdminReviewVariant[];
};

export type AdminReviewsListResponse = {
  ok: true;
  generatedAt: string;
  query: {
    search: string;
    page: number;
    limit: number;
  };
  pagination: ReviewsPagination;
  products: AdminReviewProduct[];
};

/* -------------------------------------------------------------------------- */
/* Admin — one variant, full-screen */
/* -------------------------------------------------------------------------- */

export type AdminReview = {
  id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  reviewerName: string;
  reviewerId: string | null;
  reviewerImage: string | null;
  /** TRUE = waiting for an admin and hidden from the storefront. */
  isHidden: boolean;
  /**
   * TRUE when the reviewer had a non-cancelled, non-rejected order containing this version
   * when they posted. A label for the moderator, never a gate.
   */
  verifiedPurchase: boolean;
  photo: ReviewPhoto | null;
  createdAt: string;
};

export type AdminReviewVariantDetail = {
  id: string;
  sku: string;
  name: string | null;
  status: ReviewVariantStatus;
  imageUrl: string | null;
  productId: string;
  productCode: string;
  productName: string;
  productSlug: string;
  reviewCount: number;
  visibleCount: number;
  pendingCount: number;
  averageRating: number | null;
};

export type AdminReviewVariantResponse = {
  ok: true;
  variant: AdminReviewVariantDetail;
  summary: ReviewsSummary;
  reviews: AdminReview[];
};

export type AdminReviewUpdateResponse = {
  ok: true;
  review: {
    id: string;
    isHidden: boolean;
  };
};

export type AdminReviewDeleteResponse = {
  ok: true;
  deleted: {
    reviewId: string;
    photos: number;
  };
};

"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import axios from "axios";
import useEmblaCarousel from "embla-carousel-react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Heart,
  X,
} from "lucide-react";

import UserAvatar from "../utils/UserAvatar";
import { Stars } from "../utils/ReviewBits";
import { Link } from "../../../i18n/routing";
import { formatDateTime } from "../../../utils/Formator/formatDateTime.util";
import { buildProductHref } from "../../../utils/Product/productHref.util";
import { spotlightReviewsResponseSchema } from "../../../utils/zod/review.schemas.zod";
import type {
  PublicSpotlightReview,
  SpotlightReviewsResponse,
} from "../../../types/Review/review.types";

/* -------------------------------------------------------------------------- */
/* Landing testimonial strip: a random draw of approved reviews, looping in */
/* Embla, each card opening the review full-screen on a white canvas. */
/* -------------------------------------------------------------------------- */

/** The version the review is about, falling back to its product. */
function productLine(review: PublicSpotlightReview): string | null {
  return review.variantName ?? review.productName ?? null;
}

/** The clean product URL behind `Open product` (variant SKU path, no query). */
function reviewHref(review: PublicSpotlightReview): string | null {
  const slug = review.productSlug;
  if (!slug) return null;
  return buildProductHref(slug, null, null, review.variantSku);
}

export default function LandingReviews() {
  const [reviews, setReviews] = useState<PublicSpotlightReview[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState<PublicSpotlightReview | null>(null);

  const closeOverlay = useCallback(() => setActive(null), []);

  /* One random draw per mount, so a refresh never replays the same faces.
     The endpoint is fixed at ten cards, so there is no limit to send. */
  useEffect(() => {
    let cancelled = false;

    void axios
      .get<SpotlightReviewsResponse>(
        "/api/public/landing-page/reviews-hero-random",
      )
      .then((response) => {
        if (cancelled) return;
        const parsed = spotlightReviewsResponseSchema.safeParse(response.data);
        if (!parsed.success) {
          setFailed(true);
          return;
        }
        setReviews(parsed.data.reviews);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (!reviews) {
    return failed ? <ReviewFallback /> : <SkeletonStrip />;
  }

  if (reviews.length === 0) {
    return <ReviewInvite />;
  }

  return (
    <>
      <ReviewStrip reviews={reviews} onOpen={setActive} />
      <ReviewOverlay review={active} onClose={closeOverlay} />
    </>
  );
}

/** Honest stand-in when the random draw itself cannot be read. */
function ReviewFallback() {
  const t = useTranslations("home");

  return (
    <p className="mx-auto max-w-md rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-6 py-8 text-center text-sm text-stone-600 dark:text-stone-300 backdrop-blur-sm sm:rounded-3xl">
      {t("reviewsUnavailable")}
    </p>
  );
}

/** The invitation shown while no approved review exists yet. */
function ReviewInvite() {
  const t = useTranslations("home");

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-6 py-8 text-center backdrop-blur-sm sm:rounded-3xl">
      <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-rose-50 dark:bg-rose-500/10">
        <Heart className="h-5 w-5 fill-rose-400 text-rose-400" />
      </span>
      <p className="mt-3 text-sm font-semibold text-stone-900 dark:text-stone-100">
        {t("reviewsEmptyTitle")}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-stone-600 dark:text-stone-300">
        {t("reviewsEmptyBody")}
      </p>
    </div>
  );
}

/** Three placeholder rectangles, sized like the real cards. */
function SkeletonStrip() {
  return (
    <div
      className="mx-auto grid max-w-5xl gap-3 sm:grid-cols-2 lg:grid-cols-3"
      aria-hidden
    >
      {[0, 1, 2].map((key) => (
        <div
          key={key}
          className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-5 backdrop-blur-sm sm:rounded-3xl"
        >
          <div className="h-3 w-24 animate-pulse rounded-full bg-rose-100 dark:bg-rose-500/15" />
          <div className="mt-3 h-3 w-full animate-pulse rounded-full bg-stone-100 dark:bg-stone-800" />
          <div className="mt-2 h-3 w-4/5 animate-pulse rounded-full bg-stone-100 dark:bg-stone-800" />
          <div className="mt-8 flex items-center gap-3">
            <div className="h-9 w-9 animate-pulse rounded-full bg-rose-100 dark:bg-rose-500/15" />
            <div className="h-3 w-24 animate-pulse rounded-full bg-stone-100 dark:bg-stone-800" />
          </div>
        </div>
      ))}
    </div>
  );
}

function ReviewStrip({
  reviews,
  onOpen,
}: {
  reviews: PublicSpotlightReview[];
  onOpen: (review: PublicSpotlightReview) => void;
}) {
  const t = useTranslations("home.testimonials");
  /* Loop whenever there is more than one card, so the strip never dead-ends
     in either direction; a single review has nowhere to loop to. */
  const [emblaRef, emblaApi] = useEmblaCarousel({
    loop: reviews.length > 1,
    align: "start",
    duration: 30,
  });

  return (
    <div className="relative">
      {reviews.length > 1 && (
        <div className="mb-3 flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => emblaApi?.scrollPrev()}
            aria-label={t("previousReviews")}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => emblaApi?.scrollNext()}
            aria-label={t("nextReviews")}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="relative -mx-4">
        <div className="-my-6 overflow-hidden px-4 py-6" ref={emblaRef}>
          <div className="-ml-3 flex touch-pan-y select-none">
            {reviews.map((review) => (
              <div
                key={review.id}
                className="min-w-0 shrink-0 grow-0 basis-[85%] pl-3 sm:basis-1/2 lg:basis-1/3"
              >
                <ReviewCard review={review} onOpen={onOpen} />
              </div>
            ))}
          </div>
        </div>

        {/* Edge fades: cards dissolve into the white page instead of being cut
            off at the viewport, which reads as a soft scroll hint. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-linear-to-r from-white dark:from-stone-900 via-white/60 dark:via-stone-900/60 to-transparent sm:w-14"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-linear-to-l from-white dark:from-stone-900 via-white/60 dark:via-stone-900/60 to-transparent sm:w-14"
        />
      </div>
    </div>
  );
}

function ReviewCard({
  review,
  onOpen,
}: {
  review: PublicSpotlightReview;
  onOpen: (review: PublicSpotlightReview) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(review)}
      className="flex h-full w-full cursor-pointer flex-col rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-5 text-left backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl"
    >
      <Stars value={review.rating} size={14} />

      {review.title && (
        <p className="mt-3 line-clamp-2 wrap-break-word text-sm font-semibold leading-snug text-stone-900 dark:text-stone-100">
          {review.title}
        </p>
      )}

      {/* Long reviews are clamped to three lines with a trailing ellipsis; the
          full words, and the piece they are about, are one click away. */}
      {review.comment && (
        <p
          className={`${
            review.title ? "mt-1.5" : "mt-3"
          } line-clamp-3 wrap-break-word whitespace-pre-line text-sm leading-relaxed text-stone-600 dark:text-stone-300`}
        >
          {review.comment}
        </p>
      )}

      <div className="mt-auto flex items-center gap-3 pt-4">
        <UserAvatar
          name={review.reviewerName}
          image={review.reviewerImage}
          size={36}
        />
        <p className="min-w-0 truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
          {review.reviewerName}
        </p>
      </div>
    </button>
  );
}

/**
 * The review, full-screen, on a white canvas.
 *
 * Rendered through a portal so fixed page chrome cannot cover it, body scroll
 * locked while open, Esc and the cross both close it. The top right carries the
 * product link first and the cross last, so the cross is the utmost control.
 */
function ReviewOverlay({
  review,
  onClose,
}: {
  review: PublicSpotlightReview | null;
  onClose: () => void;
}) {
  const t = useTranslations("home.testimonials");

  useEffect(() => {
    if (!review) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [review, onClose]);

  if (!review || typeof document === "undefined") {
    return null;
  }

  const href = reviewHref(review);
  const line = productLine(review);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={review.reviewerName}
      className="fixed inset-0 z-80 overflow-y-auto bg-white dark:bg-stone-900"
    >
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 py-6 sm:px-8 sm:py-10">
        <header className="flex items-center justify-end gap-2">
          {href && (
            <Link
              href={href}
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 sm:text-sm"
            >
              {t("openProduct")}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-500 dark:text-stone-400 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="mt-8 sm:mt-12">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <UserAvatar
              name={review.reviewerName}
              image={review.reviewerImage}
              size={48}
            />

            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100 sm:text-base">
                {review.reviewerName}
              </p>
              <p className="text-[11px] text-stone-400 dark:text-stone-500">
                {formatDateTime(review.createdAt, { format: "date-long" })}
              </p>
            </div>

            <div className="ml-auto">
              <Stars value={review.rating} size={18} />
            </div>
          </div>

          {review.title && (
            <h2 className="mt-6 text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
              {review.title}
            </h2>
          )}

          {review.comment && (
            <p className="mt-3 wrap-break-word whitespace-pre-line text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:text-base">
              {review.comment}
            </p>
          )}

          {line && <p className="mt-8 text-xs text-stone-500 dark:text-stone-400">{line}</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

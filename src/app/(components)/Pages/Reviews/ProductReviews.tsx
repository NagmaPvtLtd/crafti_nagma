"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import axios from "axios";
import { Loader2, Star } from "lucide-react";

import UserAvatar from "../../utils/UserAvatar";
import PhotoViewer from "../../utils/PhotoViewer";
import ReviewForm from "./ReviewForm";
import type {
  PublicReview,
  PublicReviewsResponse,
} from "../../../../types/Review/review.types";
import { formatRating } from "../../../../utils/Review/formatRating.util";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import { Link } from "../../../../i18n/routing";
import { publicReviewsResponseSchema } from "../../../../utils/zod/review.schemas.zod";

const PAGE_SIZE = 5;

type Props = {
  /** The version whose reviews are on screen; `null` while none is picked. */
  variantId: string | null;
  variantName: string | null;
  /** Skips the network read entirely when nothing can be reviewed (sold out). */
  canReview?: boolean;
  /** Where the login page sends the shopper back after signing in. */
  loginCallbackUrl: string;
};

function StaticStars({ value, size = 14 }: { value: number; size?: number }) {
  const rounded = Math.round(value);
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden>
      {[1, 2, 3, 4, 5].map((step) => (
        <Star
          key={step}
          style={{ width: size, height: size }}
          className={
            step <= rounded ? "fill-amber-400 text-amber-400" : "text-stone-300 dark:text-stone-500"
          }
        />
      ))}
    </span>
  );
}

/**
 * The review section under one version of a product.
 *
 * Everything here is variant-scoped: switching the colour or the pack swaps
 * the summary, the cards and the composer together, because a shopper is
 * reading about — and reviewing — the piece on screen.
 *
 * Approved reviews only. A submission is stored hidden and answered with a
 * fixed acknowledgement, so the list below never pretends a pending review
 * is already live.
 */
export default function ProductReviews({
  variantId,
  variantName,
  canReview = true,
  loginCallbackUrl,
}: Props) {
  const t = useTranslations("product");

  const [data, setData] = useState<PublicReviewsResponse | null>(null);
  const [extra, setExtra] = useState<PublicReview[]>([]);
  const [loading, setLoading] = useState(Boolean(variantId));
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextPage, setNextPage] = useState(1);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [justReviewed, setJustReviewed] = useState(false);
  const [viewerPhoto, setViewerPhoto] = useState<number | null>(null);

  /* Switching version starts a clean slate: old reviews are not this piece. */
  useEffect(() => {
    if (!variantId) return;

    let cancelled = false;
    const load = async () => {
      await axios
        .get<PublicReviewsResponse>("/api/public/reviews", {
          params: { variantId, page: 1, limit: PAGE_SIZE },
        })
        .then((response) => {
          if (cancelled) return;
          const parsed = publicReviewsResponseSchema.safeParse(response.data);
          if (!parsed.success) {
            setError(true);
            return;
          }
          setData(parsed.data);
          setNextPage(parsed.data.pagination.page + 1);
        })
        .catch(() => {
          if (!cancelled) setError(true);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [variantId]);

  const reviews = useMemo(
    () => [...(data?.reviews ?? []), ...extra],
    [data, extra],
  );

  const summary = data?.summary ?? null;
  const hasReview = Boolean(data?.viewer.hasReview) || justReviewed;
  /* A just-submitted review is always pending; an older one only while hidden. */
  const reviewPending = justReviewed || Boolean(data?.viewer.reviewPending);
  const signedIn = Boolean(data?.viewer.signedIn);

  const photos = useMemo(
    () =>
      reviews
        .filter((review) => review.photo)
        .map((review) => ({
          id: review.photo!.id,
          url: review.photo!.url,
          altText: review.photo!.altText,
        })),
    [reviews],
  );

  /** Loads the next page and appends it, keeping the summary untouched. */
  async function loadMore() {
    if (!variantId || loadingMore) return;
    setLoadingMore(true);

    try {
      const response = await axios.get<PublicReviewsResponse>(
        "/api/public/reviews",
        { params: { variantId, page: nextPage, limit: PAGE_SIZE } },
      );
      const parsed = publicReviewsResponseSchema.safeParse(response.data);
      if (!parsed.success) {
        return;
      }
      setExtra((current) => [...current, ...parsed.data.reviews]);
      setNextPage(parsed.data.pagination.page + 1);
    } catch {
      /* Leave the button in place: a lost page can simply be asked for again. */
    } finally {
      setLoadingMore(false);
    }
  }

  /** Re-reads page one after a submission — hidden reviews never show, so the
   *  only change is the viewer state ("already reviewed"). */
  function handleSubmitted(message: string) {
    setNotice(message);
    setJustReviewed(true);
  }

  const signInHref = `/login?callbackUrl=${encodeURIComponent(loginCallbackUrl)}`;

  return (
    <section
      id="reviews"
      className="rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white/80 dark:bg-stone-900/80 p-5 backdrop-blur-sm sm:rounded-3xl"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold tracking-widest text-rose-500/80 dark:text-rose-400/80 uppercase">
            {t("reviewsEyebrow")}
          </p>
          <h2 className="mt-1 text-lg font-semibold text-stone-900 dark:text-stone-100">
            {t("reviewsHeading")}
          </h2>
          {variantName && (
            <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">{variantName}</p>
          )}
        </div>
      </div>

      {loading && !data && (
        <div className="mt-6 flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {t("reviews.loading")}
        </div>
      )}

      {error && !data && (
        <p className="mt-6 text-sm text-rose-600 dark:text-rose-400">{t("reviews.loadFailed")}</p>
      )}

      {!variantId && !loading && (
        <p className="mt-6 text-sm text-stone-500 dark:text-stone-400">
          {t("reviews.pickVariant")}
        </p>
      )}

      {data && summary && (
        <>
          {/* ---------------- summary ---------------- */}
          <div className="mt-4 grid gap-4 rounded-2xl bg-stone-50/80 dark:bg-stone-800/80 p-4 sm:grid-cols-[auto_1fr] sm:items-center">
            <div className="text-center sm:text-left">
              <p className="text-3xl font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                {summary.count > 0 ? formatRating(summary.average) : "—"}
              </p>
              <div className="mt-1 flex justify-center sm:justify-start">
                <StaticStars value={summary.average} size={16} />
              </div>
              <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">
                {summary.count === 0
                  ? t("reviews.noneYet")
                  : summary.count === 1
                    ? t("reviews.oneReview")
                    : t("reviews.manyReviews", { count: summary.count })}
              </p>
            </div>

            <div className="space-y-1">
              {summary.breakdown.map((bucket) => {
                const pct =
                  summary.count > 0
                    ? Math.round((bucket.count / summary.count) * 100)
                    : 0;
                return (
                  <div
                    key={bucket.rating}
                    className="flex items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400"
                  >
                    <span className="w-8 shrink-0 tabular-nums">
                      {t("reviews.starShort", { rating: bucket.rating })}
                    </span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700">
                      <span
                        className="block h-full rounded-full bg-amber-400"
                        style={{ width: `${pct}%` }}
                      />
                    </span>
                    <span className="w-6 shrink-0 text-right tabular-nums">
                      {bucket.count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* ---------------- the reviews ---------------- */}
          <ul className="mt-5 space-y-4">
            {reviews.length === 0 && (
              <li className="rounded-2xl border border-dashed border-stone-200 dark:border-stone-700 p-5 text-center text-sm text-stone-500 dark:text-stone-400">
                {t("reviews.emptyBody")}
              </li>
            )}

            {reviews.map((review) => (
              <li
                key={review.id}
                className="rounded-2xl border border-stone-100 dark:border-stone-800 bg-white dark:bg-stone-900 p-4"
              >
                <div className="flex items-start gap-3">
                  <UserAvatar
                    name={review.reviewerName}
                    image={review.reviewerImage}
                    size={36}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-sm font-semibold text-stone-800 dark:text-stone-100">
                        {review.reviewerName}
                      </span>
                      <StaticStars value={review.rating} size={13} />
                    </div>

                    {review.title && (
                      <p className="mt-1.5 text-sm font-semibold text-stone-800 dark:text-stone-100">
                        {review.title}
                      </p>
                    )}

                    {review.comment && (
                      <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                        {review.comment}
                      </p>
                    )}

                    {review.photo && (
                      <button
                        type="button"
                        onClick={() => {
                          const index = photos.findIndex(
                            (photo) => photo.id === review.photo!.id,
                          );
                          setViewerPhoto(index >= 0 ? index : 0);
                        }}
                        className="mt-2 cursor-pointer overflow-hidden rounded-xl border border-stone-200 dark:border-stone-700 transition-opacity hover:opacity-90"
                        aria-label={t("reviews.openPhoto")}
                      >
                        <Image
                          src={review.photo.url}
                          alt={review.photo.altText ?? t("reviews.photoAlt")}
                          width={96}
                          height={96}
                          className="h-24 w-24 object-cover"
                        />
                      </button>
                    )}

                    <p className="mt-2 text-[11px] text-stone-400 dark:text-stone-500">
                      {formatDateTime(review.createdAt, {
                        format: "date-long",
                      })}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {data.pagination.page < data.pagination.totalPages && (
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="mt-4 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-semibold text-stone-700 dark:text-stone-200 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50/50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:text-stone-400 dark:disabled:text-stone-500"
            >
              {loadingMore && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              )}
              {t("reviews.loadMore")}
            </button>
          )}

          {/* ---------------- write one ---------------- */}
          <div className="mt-6 border-t border-stone-100 dark:border-stone-800 pt-5">
            <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              {t("reviews.writeHeading")}
            </h3>

            {notice && (
              <div
                role="status"
                className="mt-3 flex items-start gap-2 rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 p-4 text-sm leading-relaxed text-emerald-900 dark:text-emerald-200"
              >
                <span>{notice}</span>
              </div>
            )}

            {!notice && !canReview && (
              <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
                {t("reviews.soldOutLocked")}
              </p>
            )}

            {!notice && canReview && (
              <div className="mt-3">
                {!signedIn ? (
                  <div className="rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-800/70 p-4">
                    <p className="text-sm text-stone-600 dark:text-stone-300">
                      {t("reviews.signInToReview")}
                    </p>
                    <Link
                      href={signInHref}
                      className="mt-3 inline-flex items-center justify-center rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-700"
                    >
                      {t("reviews.signIn")}
                    </Link>
                  </div>
                ) : hasReview ? (
                  reviewPending ? (
                    <p className="rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-4 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
                      {t("reviews.alreadyReviewed")}
                    </p>
                  ) : (
                    <p className="rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 p-4 text-sm leading-relaxed text-emerald-900 dark:text-emerald-200">
                      {t("reviews.alreadyReviewedVisible")}
                    </p>
                  )
                ) : (
                  <ReviewForm
                    variantId={variantId ?? ""}
                    onSubmitted={handleSubmitted}
                    onRequireSignIn={() => setNotice(null)}
                  />
                )}
              </div>
            )}
          </div>
        </>
      )}

      <PhotoViewer
        open={viewerPhoto !== null}
        onClose={() => setViewerPhoto(null)}
        images={photos}
        index={viewerPhoto ?? 0}
        onIndexChange={(index) => setViewerPhoto(index)}
        title={t("reviews.photoViewerTitle")}
      />
    </section>
  );
}

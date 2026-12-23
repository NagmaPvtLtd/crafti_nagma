"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import axios from "axios";
import {
  AlertCircle,
  BadgeCheck,
  BadgeX,
  Check,
  Flower2,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import toast from "react-hot-toast";

import CustomLoader from "../../CustomLoader";
import ConfirmDialog from "../../utils/ConfirmDialog";
import PhotoViewer from "../../utils/PhotoViewer";
import PageWrapper from "../../utils/PageWrapper";
import UserAvatar from "../../utils/UserAvatar";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import { CountBadge, Stars } from "../../utils/ReviewBits";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import { formatRating } from "../../../../utils/Review/formatRating.util";
import { adminReviewVariantResponseSchema } from "../../../../utils/zod/review.schemas.zod";
import type {
  AdminReview,
  AdminReviewVariantResponse,
} from "../../../../types/Review/review.types";

const BASE = "/api/admin/reviews";

/**
 * One version's reviews, on its own page at `/admin/reviews/[variantId]`.
 *
 * The eyebrow goes back to the review manager. The body is every review —
 * hidden ones included, because this is the queue they wait in. The tick
 * publishes (`isHidden = false`); the cross deletes the review and its photo
 * after one confirmation. Both re-read the version so the counts on screen
 * always describe the rows below them.
 */
export default function AdminReviewDetailClient({
  variantId,
}: {
  variantId: string;
}) {
  const t = useTranslations("menu.adminReviews");
  const common = useTranslations("common");

  const [detail, setDetail] = useState<AdminReviewVariantResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busyReviewId, setBusyReviewId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AdminReview | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [viewerPhoto, setViewerPhoto] = useState<number | null>(null);

  /* Every review photo in reading order, so the full-screen viewer can swipe
     from one review's photo to the next. */
  const photos = useMemo(
    () =>
      (detail?.reviews ?? [])
        .filter((review) => review.photo)
        .map((review) => ({
          id: review.photo!.id,
          url: review.photo!.url,
          altText: review.photo!.altText,
        })),
    [detail],
  );

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(false);

    try {
      const response = await axios.get<AdminReviewVariantResponse>(
        `${BASE}/${encodeURIComponent(variantId)}`,
      );
      const parsed = adminReviewVariantResponseSchema.safeParse(response.data);
      if (!parsed.success) {
        setError(true);
        return;
      }
      setDetail(parsed.data);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [variantId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDetail();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loadDetail]);

  async function toggleVisibility(review: AdminReview, approve: boolean) {
    if (!detail || busyReviewId) return;

    setBusyReviewId(review.id);

    try {
      await axios.patch(
        `${BASE}/${encodeURIComponent(detail.variant.id)}/${encodeURIComponent(review.id)}`,
        { isHidden: !approve },
      );

      await loadDetail();

      toast.success(approve ? t("approvedToast") : t("hiddenToast"));
    } catch {
      toast.error(t("actionFailed"));
    } finally {
      setBusyReviewId(null);
    }
  }

  async function deleteReview(review: AdminReview) {
    if (!detail || deleting) return;

    setDeleting(true);

    try {
      await axios.delete(
        `${BASE}/${encodeURIComponent(detail.variant.id)}/${encodeURIComponent(review.id)}`,
      );

      setPendingDelete(null);
      await loadDetail();

      toast.success(t("deletedToast"));
    } catch {
      toast.error(t("actionFailed"));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <PageWrapper variant="form" className="min-h-dvh">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <SectionEyebrow href="/admin/reviews">{t("title")}</SectionEyebrow>

        <header className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl">
                {detail
                  ? detail.variant.name?.trim() || detail.variant.sku
                  : t("title")}
              </h1>
              {detail && (
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    detail.variant.status === "active"
                      ? "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "border-stone-200/70 dark:border-stone-700/70 bg-stone-50 dark:bg-stone-800/60 text-stone-500 dark:text-stone-400"
                  }`}
                >
                  {detail.variant.status === "active"
                    ? t("statusActive")
                    : t("statusInactive")}
                </span>
              )}
            </div>
            {detail && (
              <p className="mt-1.5 text-sm text-stone-600 dark:text-stone-300">
                {t("product")}: {detail.variant.productName} ·{" "}
                {detail.variant.productCode}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => void loadDetail()}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden
            />
            {t("refresh")}
          </button>
        </header>

        <SectionDivider className="my-6" size={11} />

        {loading && !detail && (
          <CustomLoader fullScreen={false} label={t("detailLoading")} />
        )}

        {error && !detail && (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 p-6 text-center">
            <AlertCircle className="h-5 w-5 text-rose-500 dark:text-rose-400" aria-hidden />
            <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">
              {t("detailLoadFailed")}
            </p>
            <button
              type="button"
              onClick={() => void loadDetail()}
              className="mt-1 cursor-pointer rounded-xl border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
            >
              {t("refresh")}
            </button>
          </div>
        )}

        {detail && (
          <>
            <section className="py-5">
              <div className="flex flex-wrap items-start gap-4">
                <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60">
                  {detail.variant.imageUrl ? (
                    <Image
                      src={detail.variant.imageUrl}
                      alt={detail.variant.name ?? detail.variant.sku}
                      fill
                      sizes="96px"
                      className="object-cover"
                    />
                  ) : (
                    <Flower2
                      className="absolute inset-0 m-auto h-7 w-7 text-stone-300 dark:text-stone-500"
                      aria-hidden
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-[11px] text-stone-400 dark:text-stone-500">
                    {t("variantId")}:{" "}
                    <span className="font-mono">{detail.variant.id}</span>
                    {" · "}SKU:{" "}
                    <span className="font-mono">{detail.variant.sku}</span>
                  </p>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <CountBadge tone="emerald">
                      {t("visibleCount", {
                        count: detail.variant.visibleCount,
                      })}
                    </CountBadge>
                    <CountBadge tone="amber">
                      {t("pendingCount", {
                        count: detail.variant.pendingCount,
                      })}
                    </CountBadge>
                    <CountBadge tone="stone">
                      {t("reviewsCount", { count: detail.variant.reviewCount })}
                    </CountBadge>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <p className="text-3xl font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                    {detail.variant.averageRating === null
                      ? "—"
                      : formatRating(detail.variant.averageRating)}
                  </p>
                  <div className="mt-1 flex justify-end">
                    <Stars
                      value={detail.variant.averageRating ?? 0}
                      size={20}
                      muted={detail.variant.averageRating === null}
                    />
                  </div>
                  <p className="mt-2 text-[11px] text-stone-400 dark:text-stone-500">
                    {t("average")}
                  </p>
                </div>
              </div>
            </section>

            {detail.variant.pendingCount > 0 && (
              <p className="mt-3 flex items-start gap-1.5 rounded-xl border border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                {t("pendingHint")}
              </p>
            )}

            <div className="mt-5 flex items-center justify-between gap-2 px-1">
              <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                {t("reviewsCount", { count: detail.reviews.length })}
              </h2>
            </div>

            {detail.reviews.length === 0 ? (
              <p className="mt-2 rounded-2xl border border-dashed border-stone-200 dark:border-stone-700 bg-white/70 dark:bg-stone-900/70 px-4 py-8 text-center text-xs text-stone-500 dark:text-stone-400">
                {t("emptyReviews")}
              </p>
            ) : (
              <ul className="mt-2 space-y-3">
                {detail.reviews.map((review) => (
                  <li
                    key={review.id}
                    className="rounded-2xl border border-white/70 dark:border-stone-700/70 bg-white/90 dark:bg-stone-900/90 p-4 shadow-sm shadow-stone-900/5 sm:rounded-3xl"
                  >
                    <div className="flex items-start gap-3">
                      <UserAvatar
                        name={review.reviewerName}
                        image={review.reviewerImage}
                        size={36}
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                            {review.reviewerName}
                          </p>
                          <Stars value={review.rating} size={13} />
                          <span
                            className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                              review.isHidden === false
                                ? "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : "border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            {review.isHidden === false
                              ? t("approvedLabel")
                              : t("pendingLabel")}
                          </span>
                          {/* The purchase signal: recorded when the review was
                              posted, shown so a moderator sees at a glance
                              whether this shopper ever bought the version. */}
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${
                              review.verifiedPurchase
                                ? "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : "border-stone-200/70 dark:border-stone-700/70 bg-stone-50 dark:bg-stone-800/60 text-stone-500 dark:text-stone-400"
                            }`}
                          >
                            {review.verifiedPurchase ? (
                              <BadgeCheck className="h-3 w-3" aria-hidden />
                            ) : (
                              <BadgeX className="h-3 w-3" aria-hidden />
                            )}
                            {review.verifiedPurchase
                              ? t("verifiedPurchase")
                              : t("unverifiedPurchase")}
                          </span>
                          <span className="ml-auto text-[10px] text-stone-400 dark:text-stone-500">
                            {formatDateTime(review.createdAt, {
                              format: "date-long",
                            })}
                          </span>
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
                          <div className="mt-3">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-400">
                              {t("photoAttached")}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                const index = photos.findIndex(
                                  (photo) => photo.id === review.photo!.id,
                                );
                                setViewerPhoto(index >= 0 ? index : 0);
                              }}
                              aria-label={t("openPhoto")}
                              className="mt-1.5 block aspect-square h-28 w-28 cursor-pointer overflow-hidden rounded-xl border border-stone-200 dark:border-stone-700 transition-opacity hover:opacity-90"
                            >
                              <Image
                                src={review.photo.url}
                                alt={
                                  review.photo.altText ??
                                  t("photoAlt", {
                                    name: review.reviewerName,
                                  })
                                }
                                width={112}
                                height={112}
                                className="h-full w-full object-cover"
                              />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {/* The tick only exists while the review waits: an
                            approved one just keeps the trash, in case it has
                            to be removed later. */}
                        {review.isHidden !== false && (
                          <button
                            type="button"
                            onClick={() => void toggleVisibility(review, true)}
                            disabled={busyReviewId !== null}
                            aria-label={t("approve")}
                            title={t("approve")}
                            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-500 dark:text-stone-400 transition-colors hover:border-emerald-300 dark:hover:border-emerald-500/40 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 hover:text-emerald-700 dark:hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {busyReviewId === review.id ? (
                              <Loader2
                                className="h-4 w-4 animate-spin"
                                aria-hidden
                              />
                            ) : (
                              <Check className="h-4 w-4" aria-hidden />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setPendingDelete(review)}
                          disabled={busyReviewId !== null}
                          aria-label={t("delete")}
                          title={t("delete")}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-500 dark:text-stone-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={t("delete")}
        description={t("confirmDelete")}
        confirmLabel={t("delete")}
        cancelLabel={common("cancel")}
        loading={deleting}
        onConfirm={() => pendingDelete && void deleteReview(pendingDelete)}
        onClose={() => setPendingDelete(null)}
      />

      <PhotoViewer
        open={viewerPhoto !== null}
        onClose={() => setViewerPhoto(null)}
        images={photos}
        index={viewerPhoto ?? 0}
        onIndexChange={(index) => setViewerPhoto(index)}
        title={detail?.variant.name?.trim() || detail?.variant.sku}
      />
    </PageWrapper>
  );
}

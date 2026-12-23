"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import axios from "axios";
import { Camera, Loader2, Star, X } from "lucide-react";

import TextInput from "../../utils/Form/TextInput";
import Textarea from "../../utils/Form/Textarea";

import type { SubmitReviewResponse } from "../../../../types/Review/review.types";
import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import {
  IMAGEKIT_MAX_FILE_BYTES,
  IMAGEKIT_MAX_FILE_LABEL,
} from "../../../../utils/Imagekit/imagekit.util";
import {
  REVIEW_COMMENT_MAX,
  REVIEW_TITLE_MAX,
} from "../../../../utils/Review/reviewLimit.util";
import {
  reviewFormSchema,
  reviewPhotoSchema,
} from "../../../../utils/zod/review.schemas.zod";

type Props = {
  variantId: string;
  onSubmitted: (message: string) => void;
  onRequireSignIn: () => void;
};

/**
 * The review composer under one version.
 *
 * Stars are the only required field and start at five. The title, the comment
 * and a single photo are each optional, in any combination: a shopper can rate
 * in one tap and never touch the keyboard.
 *
 * The photo is validated before it leaves the browser (image type, 15 MB), so
 * a 12-megapixel camera roll shot fails instantly instead of after an upload.
 * The endpoint still re-validates everything it receives.
 */
export default function ReviewForm({
  variantId,
  onSubmitted,
  onRequireSignIn,
}: Props) {
  const t = useTranslations("product");
  const titleId = useId();
  const commentId = useId();
  const photoId = useId();

  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  /* Object URLs are memory; release the previous one whenever it changes. */
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function handleFile(file: File | null) {
    setError(null);

    if (!file) {
      setPhoto(null);
      return;
    }

    /* The same schema the endpoint runs, checked before the file leaves the
       browser. The two UI messages stay distinct, so the reason still reads. */
    if (!reviewPhotoSchema.safeParse(file).success) {
      setError(
        file.size > IMAGEKIT_MAX_FILE_BYTES
          ? t("reviews.photoTooLarge", { limit: IMAGEKIT_MAX_FILE_LABEL })
          : t("reviews.photoInvalidType"),
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setPhoto(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  function clearPhoto() {
    setPhoto(null);
    setPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!variantId) {
      setError(t("reviews.submitFailed"));
      return;
    }

    const parsed = reviewFormSchema.safeParse({ rating, title, comment });
    if (!parsed.success) {
      setError(t("reviews.invalidForm"));
      return;
    }

    setSubmitting(true);

    try {
      const form = new FormData();
      form.append("variantId", variantId);
      form.append("rating", String(parsed.data.rating));
      if (parsed.data.title) form.append("title", parsed.data.title);
      if (parsed.data.comment) form.append("comment", parsed.data.comment);
      if (photo) form.append("photo", photo);

      const response = await axios.post<SubmitReviewResponse>(
        "/api/user/review-submit",
        form,
      );

      onSubmitted(response.data.message);
    } catch (err) {
      const status = axios.isAxiosError(err) ? (err.response?.status ?? 0) : 0;
      const errorCode = axios.isAxiosError(err)
        ? (err.response?.data?.code as string | undefined)
        : undefined;

      if (status === 401) {
        onRequireSignIn();
        setError(t("reviews.sessionExpired"));
      } else if (status === 409 && errorCode !== "VARIANT_UNAVAILABLE") {
        setAlreadyReviewed(true);
      } else if (status === 429) {
        setError(t("reviews.rateLimited"));
      } else {
        /* The endpoint writes a plain sentence for a reason the shopper can
 act on ("Only customer accounts can submit a review…"); show it
 rather than a generic retry prompt. */
        setError(getApiErrorMessage(err, t("reviews.submitFailed")));
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (alreadyReviewed) {
    return (
      <div className="rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-4 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
        {t("reviews.alreadyReviewed")}
      </div>
    );
  }

  const shownRating = hoverRating || rating;

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <div>
        <p className="text-xs font-semibold tracking-wide text-stone-700 dark:text-stone-200">
          {t("reviews.ratingLabel")}
        </p>
        <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
          {t("reviews.ratingHint")}
        </p>

        <div
          role="radiogroup"
          aria-label={t("reviews.ratingLabel")}
          className="mt-2 inline-flex items-center gap-1"
          onMouseLeave={() => setHoverRating(0)}
        >
          {[1, 2, 3, 4, 5].map((step) => {
            const active = step <= shownRating;
            return (
              <button
                key={step}
                type="button"
                role="radio"
                aria-checked={rating === step}
                aria-label={t("reviews.starAria", { rating: step })}
                onClick={() => setRating(step)}
                onMouseEnter={() => setHoverRating(step)}
                onFocus={() => setHoverRating(step)}
                onBlur={() => setHoverRating(0)}
                className="cursor-pointer rounded-md p-0.5 transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 dark:focus-visible:ring-rose-500/40"
              >
                <Star
                  className={`h-8 w-8 ${
                    active ? "fill-amber-400 text-amber-400" : "text-stone-300 dark:text-stone-500"
                  }`}
                  aria-hidden
                />
              </button>
            );
          })}
          <span className="ml-1 text-xs font-semibold tabular-nums text-stone-600 dark:text-stone-300">
            {rating} / 5
          </span>
        </div>
      </div>

      <div>
        <label
          htmlFor={titleId}
          className="text-xs font-semibold tracking-wide text-stone-700 dark:text-stone-200"
        >
          {t("reviews.titleLabel")}
        </label>
        <TextInput
          id={titleId}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={REVIEW_TITLE_MAX}
          placeholder={t("reviews.titlePlaceholder")}
          className="mt-1.5"
        />
        <p
          className={`mt-1 text-right text-[10px] tabular-nums ${
            title.length >= REVIEW_TITLE_MAX
              ? "font-semibold text-rose-500 dark:text-rose-400"
              : "text-stone-400 dark:text-stone-500"
          }`}
        >
          {title.length} / {REVIEW_TITLE_MAX}
        </p>
      </div>

      <div>
        <label
          htmlFor={commentId}
          className="text-xs font-semibold tracking-wide text-stone-700 dark:text-stone-200"
        >
          {t("reviews.commentLabel")}
        </label>
        <Textarea
          id={commentId}
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          maxLength={REVIEW_COMMENT_MAX}
          rows={4}
          placeholder={t("reviews.commentPlaceholder")}
          className="mt-1.5"
        />
        <p
          className={`mt-1 text-right text-[10px] tabular-nums ${
            comment.length >= REVIEW_COMMENT_MAX
              ? "font-semibold text-rose-500 dark:text-rose-400"
              : "text-stone-400 dark:text-stone-500"
          }`}
        >
          {comment.length} / {REVIEW_COMMENT_MAX}
        </p>
      </div>

      <div>
        <p className="text-xs font-semibold tracking-wide text-stone-700 dark:text-stone-200">
          {t("reviews.photoLabel")}
        </p>

        {previewUrl ? (
          <div className="mt-1.5 flex items-center gap-3 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-800/70 p-2">
            {/* A local object URL — Next cannot optimise it, and must not. */}
            <Image
              src={previewUrl}
              alt={t("reviews.photoPreviewAlt")}
              width={64}
              height={64}
              unoptimized
              className="h-16 w-16 rounded-lg object-cover"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-stone-700 dark:text-stone-200">
                {photo?.name}
              </p>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                {t("reviews.photoReady")}
              </p>
            </div>
            <button
              type="button"
              onClick={clearPhoto}
              aria-label={t("reviews.removePhoto")}
              className="cursor-pointer rounded-full p-1.5 text-stone-500 dark:text-stone-400 transition-colors hover:bg-stone-200 dark:hover:bg-stone-700 hover:text-stone-800 dark:hover:text-stone-100"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ) : (
          <label
            htmlFor={photoId}
            className="mt-1.5 flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-stone-300 dark:border-stone-600 bg-stone-50/60 dark:bg-stone-800/60 px-3 py-3 text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50/40 dark:hover:bg-rose-500/10"
          >
            <Camera className="h-5 w-5 shrink-0 text-rose-500 dark:text-rose-400" aria-hidden />
            <span className="text-xs leading-relaxed">
              {t("reviews.photoHint", { limit: IMAGEKIT_MAX_FILE_LABEL })}
            </span>
          </label>
        )}

        <input
          ref={fileInputRef}
          id={photoId}
          type="file"
          accept="image/*"
          onChange={(event) => handleFile(event.target.files?.[0] ?? null)}
          className="sr-only"
        />
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-rose-300 dark:disabled:bg-rose-500/30"
      >
        {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
        {submitting ? t("reviews.submitting") : t("reviews.submit")}
      </button>

      <p className="text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
        {t("reviews.moderationNote")}
      </p>
    </form>
  );
}

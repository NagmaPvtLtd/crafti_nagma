"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Heart,
  Image as ImageIcon,
  Loader2,
  Package,
  ShoppingCart,
  Star,
  Trash2,
} from "lucide-react";

import type { DeletionImpact } from "../../../../utils/zod/product/manager.productDeletion.zod";
import StudioModal from "./StudioModal";

type Props = {
  open: boolean;
  impact: DeletionImpact | null;
  loading?: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
};

function Metric({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | string;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-800/70 p-3">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
        {icon}
        {label}
      </div>
      <p className="mt-1 text-lg font-semibold text-stone-900 dark:text-stone-100">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">{hint}</p>}
    </div>
  );
}

/**
 * Step-by-step impact review for destructive product actions.
 *
 * The first step lists every row that will be removed (variants, photos,
 * cart/wishlist entries, reviews, catalog links) and the order history that
 * will be kept. Only after that does the second step expose the irreversible
 * confirm, guarded by an explicit acknowledgement. A blocked impact never
 * reaches step two.
 */
export default function DeletionImpactDialog({
  open,
  impact,
  loading = false,
  title,
  description,
  confirmLabel,
  busy = false,
  error = null,
  onConfirm,
  onClose,
}: Props) {
  const t = useTranslations("manager.deletion");

  /* The review is bound to the exact impact object on screen. A fresh preview
     (or a stale-save 409) arrives as a new object, so the derived step falls
     back to one and the acknowledgement clears without an effect. */
  type ReviewState = {
    impact: DeletionImpact;
    step: 1 | 2;
    acknowledged: boolean;
  };
  const [review, setReview] = useState<ReviewState | null>(null);
  const active = review && impact && review.impact === impact ? review : null;
  const step = active?.step ?? 1;
  const acknowledged = active?.acknowledged ?? false;

  const setStep = (next: 1 | 2) => {
    if (!impact) return;
    setReview({
      impact,
      step: next,
      acknowledged: active?.acknowledged ?? false,
    });
  };

  const setAcknowledged = (value: boolean) => {
    if (!impact) return;
    setReview({ impact, step: active?.step ?? 1, acknowledged: value });
  };

  if (!impact) {
    if (!open) return null;
    return (
      <StudioModal
        open={open}
        onClose={onClose}
        title={title}
        subtitle={description}
        footer={
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60"
          >
            {t("cancel")}
          </button>
        }
      >
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          {error ? (
            <>
              <AlertTriangle className="h-5 w-5 text-rose-500 dark:text-rose-400" />
              <p className="max-w-sm text-xs leading-relaxed text-rose-700 dark:text-rose-300">
                {error}
              </p>
            </>
          ) : (
            <>
              <Loader2 className="h-5 w-5 animate-spin text-stone-400 dark:text-stone-500" />
              <p className="text-xs text-stone-500 dark:text-stone-400">
                {loading ? t("loading") : t("loadFailed")}
              </p>
            </>
          )}
        </div>
      </StudioModal>
    );
  }

  const { totals } = impact;
  const blocked = impact.blocked;
  /* A product delete removes its reviews; retiring a variant or an option
     keeps them and only clears their variant link. */
  const unlinksReviews = impact.scope !== "product";
  const hasVariants = impact.variants.length > 0;
  const hasChoices = impact.removedChoices.length > 0;

  const close = () => {
    if (busy) return;
    setReview(null);
    onClose();
  };

  const footer =
    step === 1 ? (
      <>
        <button
          type="button"
          onClick={close}
          disabled={busy}
          className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t("cancel")}
        </button>
        <button
          type="button"
          onClick={() => setStep(2)}
          disabled={blocked || busy || loading}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-stone-900 dark:bg-stone-700 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-stone-800 dark:hover:bg-stone-600 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t("continue")}
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </>
    ) : (
      <>
        <button
          type="button"
          onClick={() => setStep(1)}
          disabled={busy}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          {t("back")}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy || !acknowledged || blocked}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Trash2 className="h-3.5 w-3.5" />
          )}
          {busy ? t("working") : confirmLabel}
        </button>
      </>
    );

  return (
    <StudioModal
      open={open}
      onClose={close}
      title={title}
      subtitle={description}
      wide
      footer={footer}
    >
      <div className="space-y-4">
        {error && step === 1 && (
          <p className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </p>
        )}

        {blocked && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                {t("blockedTitle")}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
                {impact.blockedReason ?? t("blockedBody")}
              </p>
            </div>
          </div>
        )}

        {step === 1 ? (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Metric
                icon={<Package className="h-3.5 w-3.5" />}
                label={t("variants")}
                value={totals.variantsDeleted + totals.variantsDisabled}
                hint={t("variantsHint", {
                  deleted: totals.variantsDeleted,
                  disabled: totals.variantsDisabled,
                })}
              />
              <Metric
                icon={<ImageIcon className="h-3.5 w-3.5" />}
                label={t("images")}
                value={totals.imagesDeleted}
                hint={t("linksHint", { count: totals.linkedImages })}
              />
              <Metric
                icon={<ShoppingCart className="h-3.5 w-3.5" />}
                label={t("cart")}
                value={totals.cartItems}
                hint={t("unitsHint", { count: totals.cartUnits })}
              />
              <Metric
                icon={<Heart className="h-3.5 w-3.5" />}
                label={t("wishlist")}
                value={totals.wishlistSaves}
              />
              <Metric
                icon={<Star className="h-3.5 w-3.5" />}
                label={unlinksReviews ? t("reviewsUnlinked") : t("reviews")}
                value={totals.reviews}
                hint={
                  unlinksReviews
                    ? t("reviewsUnlinkedHint")
                    : t("reviewPhotosHint", { count: totals.reviewPhotos })
                }
              />
              <Metric
                icon={<Package className="h-3.5 w-3.5" />}
                label={t("ordersKept")}
                value={totals.orderItemsKept}
                hint={t("ordersKeptHint")}
              />
              <Metric
                icon={<AlertTriangle className="h-3.5 w-3.5" />}
                label={t("autoDisabled")}
                value={impact.autoDisableVariantIds.length}
              />
              <Metric
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label={t("activeOrders")}
                value={totals.activeOrderItems}
                hint={t("activeOrdersHint")}
              />
            </div>

            {hasChoices && (
              <section>
                <h3 className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                  {t("removedChoices")}
                </h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {impact.removedChoices.map((choice) => (
                    <span
                      key={`${choice.option}:${choice.value}`}
                      className="rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2.5 py-1 text-[11px] text-stone-600 dark:text-stone-300"
                    >
                      {choice.option}: {choice.value}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {hasVariants && (
              <section>
                <h3 className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                  {t("affectedVariants")}
                </h3>
                <ul className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {impact.variants.map((variant) => (
                    <li
                      key={variant.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-stone-200 dark:border-stone-700 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-stone-800 dark:text-stone-100">
                          {variant.name || variant.sku}
                        </p>
                        <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                          {t("variantMeta", {
                            images: variant.ownImages,
                            cart: variant.cartItems,
                            wishlist: variant.wishlistSaves,
                            orders: variant.orderItems,
                          })}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          variant.action === "delete"
                            ? "bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400"
                            : "bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        {variant.action === "delete"
                          ? t("actionDelete")
                          : t("actionDisable")}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {impact.catalog && (
              <section>
                <h3 className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                  {t("catalog")}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
                  {t("catalogBody", {
                    categories: impact.catalog.categories,
                    tags: impact.catalog.tags,
                    features: impact.catalog.features,
                    care: impact.catalog.careInstructions,
                    gifts: impact.catalog.gifts,
                  })}
                </p>
              </section>
            )}

            {impact.autoDisableVariantIds.length > 0 && (
              <p className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                {t("autoDisableNote", {
                  count: impact.autoDisableVariantIds.length,
                })}
              </p>
            )}
          </>
        ) : (
          <>
            <div className="rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
                <div>
                  <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">
                    {t("step2Title")}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-rose-800 dark:text-rose-300">
                    {t("step2Body", {
                      variants: totals.variantsDeleted,
                      images: totals.imagesDeleted,
                      orders: totals.orderItemsKept,
                    })}
                    {totals.variantsDisabled > 0 && (
                      <>
                        {" "}
                        {t("step2Disabled", { count: totals.variantsDisabled })}
                      </>
                    )}
                  </p>
                </div>
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-stone-200 dark:border-stone-700 p-3 text-xs leading-relaxed text-stone-600 dark:text-stone-300">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(event) => setAcknowledged(event.target.checked)}
                disabled={busy}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-stone-300 dark:border-stone-600 accent-rose-500"
              />
              <span>{t("acknowledge")}</span>
            </label>

            {error && (
              <p className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </StudioModal>
  );
}

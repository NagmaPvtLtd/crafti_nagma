"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AlertCircle, Link2 } from "lucide-react";

import { availableUnits } from "../../../../utils/Cart/stockAvailability.util";
import type { VariantStockSyncChoice } from "../../../../utils/zod/product/manager.productDetail.zod";
import StudioModal from "./StudioModal";

type Props = {
  open: boolean;
  onClose: () => void;
  /** The count kept on the variant, used again when sync is turned off. */
  ownStock: number;
  /** Another variant draws its stock from this one. */
  usedAsSource: boolean;
  variants: VariantStockSyncChoice[];
  sourceIds: string[];
  onApply: (sourceIds: string[]) => void;
  onStop: () => void;
};

/** "Red" / "Red · Large" / the SKU when the variant has neither. */
function labelOf(variant: VariantStockSyncChoice): string {
  if (variant.name.trim()) return variant.name.trim();
  const values = variant.optionValues.map((value) => value.value).join(" · ");
  return values || variant.sku;
}

/**
 * Picks the variants a variant draws its stock from.
 *
 * The selection is staged, not saved: Apply writes it into the variant form and
 * the existing Save button persists it with the rest of the edit. A variant
 * that already syncs its own stock is shown but cannot be ticked, so a chain
 * (and a cycle) can never be built.
 */
export default function StockSyncModal({
  open,
  onClose,
  ownStock,
  usedAsSource,
  variants,
  sourceIds,
  onApply,
  onStop,
}: Props) {
  const t = useTranslations("manager.variant");
  /* The page mounts this dialog only while it is open, so the draft always
     starts from the saved selection and an abandoned draft is dropped. */
  const [selected, setSelected] = useState<string[]>(sourceIds);

  const byId = new Map(variants.map((variant) => [variant.id, variant]));
  const total = selected.reduce((sum, id) => {
    const variant = byId.get(id);
    if (!variant) return sum;
    return (
      sum +
      availableUnits({
        stock: variant.stock,
        hideStock: variant.hideStock,
        status: variant.status,
      })
    );
  }, 0);

  const toggle = (id: string) =>
    setSelected((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );

  const footer = usedAsSource ? (
    <button
      type="button"
      onClick={onClose}
      className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:border-stone-300 dark:hover:border-stone-600 hover:bg-stone-50 dark:hover:bg-stone-800/60"
    >
      {t("stockSyncCancel")}
    </button>
  ) : (
    <>
      {sourceIds.length > 0 && (
        <button
          type="button"
          onClick={() => {
            onStop();
            onClose();
          }}
          className="mr-auto cursor-pointer rounded-full border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
        >
          {t("stockSyncStop")}
        </button>
      )}
      <button
        type="button"
        onClick={onClose}
        className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:border-stone-300 dark:hover:border-stone-600 hover:bg-stone-50 dark:hover:bg-stone-800/60"
      >
        {t("stockSyncCancel")}
      </button>
      <button
        type="button"
        disabled={selected.length === 0}
        onClick={() => {
          onApply(selected);
          onClose();
        }}
        className="cursor-pointer rounded-full bg-rose-500 px-4 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {t("stockSyncApply")}
      </button>
    </>
  );

  return (
    <StudioModal
      open={open}
      onClose={onClose}
      title={t("stockSyncTitle")}
      subtitle={t("stockSyncSubtitle")}
      footer={footer}
    >
      {usedAsSource ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2.5 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t("stockSyncUsedAsSource")}</span>
        </div>
      ) : variants.length === 0 ? (
        <p className="rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 px-3 py-3 text-xs text-stone-500 dark:text-stone-400">
          {t("stockSyncEmpty")}
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
            {t("stockSyncBody", { stock: ownStock })}
          </p>

          <div className="space-y-1.5">
            {variants.map((variant) => {
              const checked = selected.includes(variant.id);
              const units = availableUnits({
                stock: variant.stock,
                hideStock: variant.hideStock,
                status: variant.status,
              });

              return (
                <label
                  key={variant.id}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2 transition-colors ${
                    variant.stockSynced
                      ? "cursor-not-allowed border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/60"
                      : checked
                        ? "border-rose-200 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10"
                        : "border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 hover:border-rose-100 dark:hover:border-rose-500/20"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={variant.stockSynced}
                    onChange={() => toggle(variant.id)}
                    className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-rose-500 disabled:cursor-not-allowed"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1">
                      <span className="text-xs font-semibold wrap-break-word text-stone-900 dark:text-stone-100">
                        {labelOf(variant)}
                      </span>
                      {variant.stockSynced && (
                        <span className="rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-1.5 py-0.5 text-[9px] font-semibold text-stone-500 dark:text-stone-400">
                          {t("stockSyncAlreadySynced")}
                        </span>
                      )}
                      {variant.status === "inactive" && (
                        <span className="rounded-full border border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300">
                          {t("stockSyncInactive")}
                        </span>
                      )}
                      {variant.hideStock && (
                        <span className="rounded-full border border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300">
                          {t("stockSyncHidden")}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block font-mono text-[10px] break-all text-stone-400 dark:text-stone-500">
                      {variant.sku}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-xs font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                      {units}
                    </span>
                    <span className="block text-[9px] text-stone-400 dark:text-stone-500">
                      {t("stockSyncUnits")}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>

          <div className="flex items-center justify-between rounded-xl border border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              <Link2 className="h-3.5 w-3.5" />
              {t("stockSyncSelected", { count: selected.length })}
            </span>
            <span className="text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
              {t("stockSyncTotal", { total })}
            </span>
          </div>
        </div>
      )}
    </StudioModal>
  );
}

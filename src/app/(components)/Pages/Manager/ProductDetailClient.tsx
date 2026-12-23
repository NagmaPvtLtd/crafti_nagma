"use client";

import Image from "next/image";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useRouter } from "../../../../i18n/routing";
import toast from "react-hot-toast";
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  Check,
  CheckCircle2,
  ChevronRight,
  FolderTree,
  IndianRupee,
  Heart,
  Layers,
  Loader2,
  Package,
  Pencil,
  RefreshCw,
  Star,
  Trash2,
  TrendingUp,
  Wand2,
} from "lucide-react";

import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import PageWrapper from "../../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import CustomLoader from "../../CustomLoader";
import Field from "../../utils/Form/Field";
import UserAvatar from "../../utils/UserAvatar";
import PhotoViewer from "../../utils/PhotoViewer";
import TextInput from "../../utils/Form/TextInput";
import StudioModal from "./StudioModal";
import PricingQuizButton from "./PricingQuizModal";
import DeletionImpactDialog from "./DeletionImpactDialog";
import { suggestPrice } from "../../../../utils/Pricing/pricing.util";
import { formatCurrency } from "../../../../utils/Formator/formatCurrency.util";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import { formatRating } from "../../../../utils/Review/formatRating.util";
import type {
  ProductDetailResponse,
  ProductVariantSummary,
} from "../../../../utils/zod/product/manager.productDetail.zod";
import type { DeletionImpact } from "../../../../utils/zod/product/manager.productDeletion.zod";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function ProductDetailClient({
  productId,
}: {
  productId: string;
}) {
  const t = useTranslations("manager.product");
  const [data, setData] = useState<ProductDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [generateOpen, setGenerateOpen] = useState(false);

  const router = useRouter();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteImpact, setDeleteImpact] = useState<DeletionImpact | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const openDelete = useCallback(async () => {
    setDeleteOpen(true);
    setDeleteImpact(null);
    setDeleteError(null);
    setDeleteLoading(true);
    try {
      const res = await axios.get<{ impact: DeletionImpact }>(
        `/api/manager/product-studio/${productId}/delete-preview`,
        { withCredentials: true },
      );
      setDeleteImpact(res.data.impact);
    } catch (err) {
      setDeleteError(getAxiosErrorMessage(err, t("deletePreviewFailed")));
    } finally {
      setDeleteLoading(false);
    }
  }, [productId, t]);

  const confirmDelete = useCallback(async () => {
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await axios.delete(`/api/manager/product-studio/${productId}`, {
        withCredentials: true,
      });
      toast.success(t("deleteSuccess"));
      setDeleteOpen(false);
      router.push("/manager/product-studio/products");
      router.refresh();
    } catch (err) {
      const impact = (
        err as { response?: { data?: { impact?: DeletionImpact } } }
      )?.response?.data?.impact;
      if (impact) setDeleteImpact(impact);
      setDeleteError(getAxiosErrorMessage(err, t("deleteFailed")));
    } finally {
      setDeleteBusy(false);
    }
  }, [productId, router, t]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get<ProductDetailResponse>(
        `/api/manager/product-studio/${productId}`,
        { withCredentials: true },
      );
      setData(res.data);
    } catch (err) {
      setError(getAxiosErrorMessage(err, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [productId, t]);

  useEffect(() => {
    const ahem = () => {
      void load();
    };
    ahem();
  }, [load]);

  const comboCount = useMemo(() => {
    if (!data || data.options.length === 0) return 0;
    return data.options.reduce(
      (total, option) => total * Math.max(option.values.length, 1),
      1,
    );
  }, [data]);

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        {data ? (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <SectionEyebrow href="/manager/product-studio/products">
                {t("eyebrow")}
              </SectionEyebrow>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
                  {data.product.name}
                </h1>
              </div>
              <p className="mt-1 font-mono text-[11px] text-stone-400 dark:text-stone-500">
                {data.product.code} · /{data.product.slug}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void load()}
                disabled={loading}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                <span className="hidden sm:inline">{t("refresh")}</span>
              </button>
              <Link
                href={`/manager/product-studio/products/${data.product.code || data.product.id}/edit`}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-stone-700 dark:text-stone-200 transition-colors hover:border-stone-300 dark:hover:border-stone-600 hover:bg-stone-50 dark:hover:bg-stone-800/60"
              >
                <Pencil className="h-3.5 w-3.5" />
                {t("editProduct")}
              </Link>
              <button
                onClick={() => setGenerateOpen(true)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600"
              >
                <Wand2 className="h-3.5 w-3.5" />
                {t("generateVariants")}
              </button>
              <button
                onClick={() => void openDelete()}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("deleteProduct")}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-2 h-9 w-64 animate-pulse rounded-full bg-stone-200/70 dark:bg-stone-700/70" />
        )}

        <SectionDivider className="my-6" size={11} />

        {loading && !data && (
          <CustomLoader fullScreen={false} label={t("loadingProduct")} />
        )}

        {error && !loading && (
          <div className="flex items-start gap-3 rounded-2xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-4 py-3.5 sm:rounded-3xl sm:px-5 sm:py-4">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-rose-800 dark:text-rose-300">
                {t("errorTitle")}
              </p>
              <p className="mt-0.5 text-xs text-rose-700 dark:text-rose-300">{error}</p>
            </div>
            <button
              onClick={() => void load()}
              className="shrink-0 cursor-pointer rounded-full border border-rose-300 dark:border-rose-500/40 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 transition-colors hover:bg-rose-100 dark:hover:bg-rose-500/15"
            >
              {t("retry")}
            </button>
          </div>
        )}

        {data && !error && (
          <div className="space-y-5 sm:space-y-6">
            <StatsStrip stats={data.stats} />

            <BaseDetails data={data} />

            <VariantsSection
              variants={data.variants}
              productRef={data.product.code || data.product.id}
              onGenerate={() => setGenerateOpen(true)}
            />

            <ReviewsSection
              reviews={data.reviews}
              averageRating={data.stats.averageRating}
              reviewCount={data.stats.reviewCount}
            />
          </div>
        )}

        {data && (
          <>
            {generateOpen && (
              <GenerateVariantsModal
                open
                onClose={() => setGenerateOpen(false)}
                product={data}
                comboCount={comboCount}
                onGenerated={() => {
                  setGenerateOpen(false);
                  void load();
                }}
              />
            )}
            <DeletionImpactDialog
              open={deleteOpen}
              impact={deleteImpact}
              loading={deleteLoading}
              title={t("deleteDialogTitle")}
              description={t("deleteDialogBody", { name: data.product.name })}
              confirmLabel={t("deleteConfirm")}
              busy={deleteBusy}
              error={deleteError}
              onConfirm={() => void confirmDelete()}
              onClose={() => setDeleteOpen(false)}
            />
          </>
        )}
      </div>
    </PageWrapper>
  );
}

/* ================================================================== */
/*  Stats strip                                                       */
/* ================================================================== */

function StatsStrip({ stats }: { stats: ProductDetailResponse["stats"] }) {
  const t = useTranslations("manager.product");
  const priceLabel =
    stats.minPrice === null
      ? "—"
      : stats.maxPrice !== null && stats.maxPrice !== stats.minPrice
        ? `${formatCurrency(stats.minPrice)} – ${formatCurrency(stats.maxPrice)}`
        : formatCurrency(stats.minPrice);

  const items = [
    {
      label: t("statVariants"),
      value: String(stats.variantCount),
      hint:
        stats.variantCount === 0
          ? t("notGenerated")
          : t("variantsHint", {
              low: stats.lowStock,
              out: stats.outOfStock,
            }),
      icon: <Layers className="h-3.5 w-3.5" />,
    },
    {
      label: t("statStock"),
      value: stats.totalStock.toLocaleString("en-IN"),
      hint: t("stockHint"),
      icon: <Boxes className="h-3.5 w-3.5" />,
    },
    {
      label: t("statPrice"),
      value: priceLabel,
      hint: t("priceHint"),
      icon: <IndianRupee className="h-3.5 w-3.5" />,
    },
    {
      label: t("statOrders"),
      value: stats.orders.toLocaleString("en-IN"),
      hint: t("ordersHint"),
      icon: <Package className="h-3.5 w-3.5" />,
    },
    {
      label: t("statUnits"),
      value: stats.unitsSold.toLocaleString("en-IN"),
      hint: t("unitsHint"),
      icon: <TrendingUp className="h-3.5 w-3.5" />,
    },
    {
      label: t("statRevenue"),
      value: formatCurrency(stats.revenue),
      hint: t("revenueHint"),
      icon: <IndianRupee className="h-3.5 w-3.5" />,
    },
    {
      label: t("statWishlisted"),
      value: stats.wishlistShoppers.toLocaleString("en-IN"),
      hint: t("wishlistedHint"),
      icon: <Heart className="h-3.5 w-3.5" />,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-3 py-3 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl sm:px-4 sm:py-3.5"
        >
          <div className="flex items-center gap-1.5">
            <span className="text-stone-900 dark:text-stone-100">{item.icon}</span>
            <p className="text-[10px] font-semibold tracking-wider wrap-break-word text-rose-500/80 dark:text-rose-400/80 uppercase">
              {item.label}
            </p>
          </div>
          <p className="mt-1.5 text-sm font-semibold wrap-break-word tabular-nums text-stone-900 dark:text-stone-100 sm:text-base">
            {item.value}
          </p>
          <p className="mt-0.5 text-[10px] wrap-break-word text-stone-400 dark:text-stone-500">
            {item.hint}
          </p>
        </div>
      ))}
    </div>
  );
}

/* ================================================================== */
/*  Base details                                                      */
/* ================================================================== */

function BaseDetails({ data }: { data: ProductDetailResponse }) {
  const t = useTranslations("manager.product");
  const { product } = data;

  /* Group the assigned categories so sub categories hang under their parent
     instead of sitting in one flat run of chips. A sub category that is
     assigned without its parent still gets rendered on its own. */
  const assignedIds = new Set(data.categories.map((category) => category.id));
  const rootCategories = data.categories.filter(
    (category) => category.parentId === null,
  );
  const orphans = data.categories.filter(
    (category) =>
      category.parentId !== null && !assignedIds.has(category.parentId),
  );
  const childrenOf = (parentId: string) =>
    data.categories.filter((category) => category.parentId === parentId);

  return (
    <div className="h-full rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
      <SectionEyebrow>{t("baseEyebrow")}</SectionEyebrow>
      <h2 className="mt-1 text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
        {t("about")}
      </h2>

      <p className="mt-3 text-sm leading-relaxed text-stone-700 dark:text-stone-200">
        {product.briefDescription || t("noShortDesc")}
      </p>

      {product.description && (
        <p className="mt-2 text-xs leading-relaxed whitespace-pre-line text-stone-500 dark:text-stone-400">
          {product.description}
        </p>
      )}

      <div className="mt-4">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-[10px] font-semibold tracking-wider text-stone-500 dark:text-stone-400 uppercase">
            {t("categories")}
          </p>
          {data.categories.length > 0 && (
            <span className="text-[10px] font-medium text-stone-400 dark:text-stone-500">
              {t("assigned", { count: data.categories.length })}
            </span>
          )}
        </div>

        {data.categories.length === 0 ? (
          <p className="mt-1 text-xs text-stone-400 dark:text-stone-500">{t("noCategories")}</p>
        ) : (
          <div className="mt-1.5 space-y-1.5">
            {rootCategories.map((root) => {
              const children = childrenOf(root.id);

              return (
                <div
                  key={root.id}
                  className="overflow-hidden rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900"
                >
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5">
                    <FolderTree className="h-3 w-3 shrink-0 text-rose-400" />
                    <span className="min-w-0 flex-1 text-[11.5px] font-semibold wrap-break-word text-stone-800 dark:text-stone-100">
                      {root.name}
                    </span>
                    {children.length > 0 && (
                      <span className="shrink-0 text-[10px] font-medium text-stone-400 dark:text-stone-500">
                        {children.length}
                      </span>
                    )}
                    <span className="shrink-0 rounded-full bg-stone-100 dark:bg-stone-800 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-stone-500 dark:text-stone-400 uppercase">
                      {t("main")}
                    </span>
                  </div>

                  {children.length > 0 && (
                    <div className="border-t border-dashed border-stone-200 dark:border-stone-700 bg-stone-50/50 dark:bg-stone-800/50 py-1 pr-2.5">
                      {children.map((sub) => (
                        <div
                          key={sub.id}
                          className="relative flex items-center pl-6"
                        >
                          <span
                            aria-hidden
                            className="pointer-events-none absolute top-0 bottom-0 left-3 border-l border-dashed border-stone-300 dark:border-stone-600"
                          />
                          <span
                            aria-hidden
                            className="pointer-events-none absolute top-1/2 left-3 w-2 border-b border-dashed border-stone-300 dark:border-stone-600"
                          />
                          <span className="min-w-0 flex-1 py-0.5 text-[11px] wrap-break-word text-stone-600 dark:text-stone-300">
                            {sub.name}
                          </span>
                          <span className="ml-2 shrink-0 rounded-full bg-white dark:bg-stone-900 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase ring-1 ring-stone-200 dark:ring-stone-700">
                            {t("sub")}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {orphans.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-dashed border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900">
                <div className="flex items-center gap-1.5 px-2.5 py-1.5">
                  <FolderTree className="h-3 w-3 shrink-0 text-stone-300 dark:text-stone-500" />
                  <span className="min-w-0 flex-1 text-[11px] font-medium wrap-break-word text-stone-500 dark:text-stone-400">
                    {t("orphans")}
                  </span>
                </div>
                <div className="border-t border-dashed border-stone-200 dark:border-stone-700 py-1 pr-2.5">
                  {orphans.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex items-center gap-1.5 pl-6"
                    >
                      <span className="min-w-0 flex-1 py-0.5 text-[11px] wrap-break-word text-stone-600 dark:text-stone-300">
                        {sub.name}
                      </span>
                      <span className="ml-2 shrink-0 rounded-full bg-white dark:bg-stone-900 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase ring-1 ring-stone-200 dark:ring-stone-700">
                        Sub
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-4">
        <p className="text-[10px] font-semibold tracking-wider text-stone-500 dark:text-stone-400 uppercase">
          Options
        </p>
        {data.options.length === 0 ? (
          <p className="mt-1 text-xs text-stone-400 dark:text-stone-500">{t("noOptions")}</p>
        ) : (
          <div className="mt-1.5 space-y-2">
            {data.options.map((option) => (
              <div
                key={option.id}
                className="flex flex-wrap items-center gap-1.5"
              >
                <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-200">
                  {option.name}
                </span>
                <span className="text-stone-300 dark:text-stone-500">·</span>
                {option.values.map((value) => (
                  <span
                    key={value.id}
                    className="rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2 py-0.5 text-[10px] text-stone-600 dark:text-stone-300"
                  >
                    {value.value}
                  </span>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-4">
        <p className="text-[10px] font-semibold tracking-wider text-stone-500 dark:text-stone-400 uppercase">
          {t("productTags")}
        </p>
        {data.tags.length === 0 ? (
          <p className="mt-1 text-xs text-stone-400 dark:text-stone-500">{t("noTags")}</p>
        ) : (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {data.tags.map((tag) => (
              <span
                key={tag.id}
                className="rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-600 dark:text-rose-400"
              >
                {tag.name}
              </span>
            ))}
          </div>
        )}
      </div>

      {(data.features.length > 0 || data.careInstructions.length > 0) && (
        <div className="mt-5 grid grid-cols-1 gap-5 border-t border-stone-100 dark:border-stone-800 pt-4 lg:grid-cols-2">
          {data.features.length > 0 && (
            <div>
              <h3 className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
                {t("features")}
              </h3>
              <ul className="mt-2 space-y-1.5">
                {data.features.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center gap-2 text-xs leading-snug text-stone-600 dark:text-stone-300"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
                    {item.value}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.careInstructions.length > 0 && (
            <div>
              <h3 className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
                {t("care")}
              </h3>
              <ul className="mt-2 space-y-1.5">
                {data.careInstructions.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center gap-2 text-xs leading-snug text-stone-600 dark:text-stone-300"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
                    {item.value}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="mt-5 border-t border-stone-100 dark:border-stone-800 pt-4">
        <h3 className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
          {t("specs")}
        </h3>
      </div>

      <div className="mt-2.5 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        <dl className="space-y-2 text-xs">
          <DetailRow
            label={t("delivery")}
            value={formatCurrency(product.deliveryCharges)}
          />
          <DetailRow
            label={t("processing")}
            value={product.processingTime || "—"}
          />
          <DetailRow
            label={t("dimensions")}
            value={formatDimensions(product.dimensions)}
          />
        </dl>

        <dl className="space-y-2 text-xs">
          <DetailRow label={t("status")} value={product.status} capitalize />
          <DetailRow
            label={t("featured")}
            value={product.isFeatured ? t("yes") : t("no")}
          />
          <DetailRow
            label={t("showcase")}
            value={product.mainShowcase ? t("yes") : t("no")}
          />
          <DetailRow
            label={t("created")}
            value={formatDateTime(product.createdAt, { format: "date-long" })}
          />
          <DetailRow
            label={t("updated")}
            value={formatDateTime(product.updatedAt, { format: "date-long" })}
          />
        </dl>
      </div>

      {(product.metaTitle || product.metaDescription) && (
        <div className="mt-5 border-t border-stone-100 dark:border-stone-800 pt-4">
          <h3 className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
            {t("seo")}
          </h3>
          {product.metaTitle && (
            <p className="mt-2 text-sm font-medium text-stone-800 dark:text-stone-100">
              {product.metaTitle}
            </p>
          )}
          {product.metaDescription && (
            <p className="mt-1 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
              {product.metaDescription}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function formatDimensions(dimensions: {
  length: number | null;
  width: number | null;
  height: number | null;
  dimensionUnit: "cm" | "in" | null;
}): string {
  const parts: string[] = [];
  if (dimensions.length !== null) parts.push(`L ${dimensions.length}`);
  if (dimensions.width !== null) parts.push(`W ${dimensions.width}`);
  if (dimensions.height !== null) parts.push(`H ${dimensions.height}`);
  if (parts.length === 0) return "—";
  return `${parts.join(" × ")} ${dimensions.dimensionUnit ?? ""}`.trim();
}

function DetailRow({
  label,
  value,
  capitalize = false,
}: {
  label: string;
  value: string;
  capitalize?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="shrink-0 text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
        {label}
      </dt>
      <dd
        className={`min-w-0 text-right text-[11px] font-medium wrap-break-word text-stone-700 dark:text-stone-200 ${
          capitalize ? "capitalize" : ""
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

/* ================================================================== */
/*  Variants                                                          */
/* ================================================================== */

function VariantsSection({
  variants,
  productRef,
  onGenerate,
}: {
  variants: ProductVariantSummary[];
  /** Product code — variant pages live under the code, not the raw id. */
  productRef: string;
  onGenerate: () => void;
}) {
  const t = useTranslations("manager.product");
  const outdated = variants.filter((variant) => variant.isOutdated);
  const active = variants.filter(
    (variant) => !variant.isOutdated && variant.status === "active",
  );
  const disabled = variants.filter(
    (variant) => !variant.isOutdated && variant.status !== "active",
  );

  return (
    <section className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <SectionEyebrow>{t("variantsEyebrow")}</SectionEyebrow>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
            {t("variantsTitle")}{" "}
            <span className="font-normal text-stone-400 dark:text-stone-500">
              ({variants.length})
            </span>
          </h2>
          <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
            {t("variantsHint")}
          </p>
        </div>
        <button
          onClick={onGenerate}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600"
        >
          <Wand2 className="h-3 w-3" />
          {variants.length === 0 ? t("generateVariants") : t("regenerate")}
        </button>
      </div>

      {variants.length === 0 ? (
        <div className="mt-3 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-rose-200/70 dark:border-rose-500/30 bg-rose-50/30 dark:bg-rose-500/10 py-9 text-center">
          <Layers className="h-5 w-5 text-rose-400" />
          <p className="text-sm font-semibold text-stone-800 dark:text-stone-100">
            {t("noVariants")}
          </p>
          <p className="max-w-sm text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
            {t("noVariantsBody")}
          </p>
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          {outdated.length > 0 && (
            <VariantGroup
              title={t("outdatedTitle")}
              hint={t("outdatedHint")}
              tone="outdated"
              variants={outdated}
              productRef={productRef}
              empty={t("outdatedEmpty")}
            />
          )}
          <VariantGroup
            title={t("activeTitle")}
            hint={t("activeHint")}
            tone="active"
            variants={active}
            productRef={productRef}
            empty={t("activeEmpty")}
          />
          <VariantGroup
            title={t("disabledTitle")}
            hint={t("disabledHint")}
            tone="disabled"
            variants={disabled}
            productRef={productRef}
            empty={t("disabledEmpty")}
          />
        </div>
      )}
    </section>
  );
}

function VariantGroup({
  title,
  hint,
  tone,
  variants,
  productRef,
  empty,
}: {
  title: string;
  hint: string;
  tone: "active" | "disabled" | "outdated";
  variants: ProductVariantSummary[];
  productRef: string;
  empty: string;
}) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-1.5">
        <h3 className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-stone-500 dark:text-stone-400 uppercase">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              tone === "active"
                ? "bg-emerald-500"
                : tone === "outdated"
                  ? "bg-amber-500"
                  : "bg-stone-400 dark:bg-stone-600"
            }`}
          />
          {title}
          <span className="font-normal text-stone-400 dark:text-stone-500">
            ({variants.length})
          </span>
        </h3>
        <p className="text-[10px] text-stone-400 dark:text-stone-500">{hint}</p>
      </div>

      {variants.length === 0 ? (
        <p className="mt-1.5 rounded-xl border border-dashed border-stone-200 dark:border-stone-700 px-3 py-3 text-[11px] leading-relaxed text-stone-400 dark:text-stone-500">
          {empty}
        </p>
      ) : (
        <ul className="mt-2 space-y-2.5">
          {variants.map((variant) => (
            <VariantRow
              key={variant.id}
              variant={variant}
              productRef={productRef}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function VariantRow({
  variant,
  productRef,
}: {
  variant: ProductVariantSummary;
  productRef: string;
}) {
  const t = useTranslations("manager.product");
  return (
    <li>
      <Link
        href={`/manager/product-studio/products/${productRef}/variants/${variant.sku || variant.id}`}
        className="group flex items-start gap-3 rounded-2xl border border-stone-200/70 dark:border-stone-700/70 bg-white/85 dark:bg-stone-900/85 p-3 backdrop-blur-sm transition-all hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:items-center sm:gap-4"
      >
        <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-stone-100 dark:bg-stone-800 sm:h-11 sm:w-11">
          {variant.imageUrl ? (
            <Image
              src={variant.imageUrl}
              alt={variant.name || variant.sku}
              fill
              sizes="40px"
              loading={"eager"}
              className="object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-stone-300 dark:text-stone-500">
              <Layers className="h-3.5 w-3.5" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold wrap-break-word text-stone-900 dark:text-stone-100">
            {variant.name || variant.sku}
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            {variant.optionValues.map((value) => (
              <span
                key={`${value.option}-${value.value}`}
                className="rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-1.5 py-0.5 text-[9px] text-stone-500 dark:text-stone-400"
              >
                {value.value}
              </span>
            ))}
            {variant.hideStock && (
              <span
                title={t("hiddenTitle")}
                className="rounded-full border border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300"
              >
                {t("hidden")}
              </span>
            )}
            {variant.stockSynced && (
              <span
                title={t("stockSyncedTitle")}
                className="rounded-full border border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300"
              >
                {t("stockSyncedBadge")}
              </span>
            )}
            {variant.isOutdated && (
              <span className="rounded-full border border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300">
                {t("outdatedBadge")}
              </span>
            )}
            {/* Read-only save count. Disabled versions keep the same chip in
                monochrome, so a retired version still shows the interest it
                earned without competing with a live one. */}
            {/* TODO(wishlist): open a manager-only list of the shoppers who
                saved this variant. Not built yet - counts are display only. */}
            <span
              title={t("wishlistTitle", { count: variant.wishlistCount })}
              className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold tabular-nums ${
                variant.status === "active"
                  ? "border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400"
                  : "border-stone-200/70 dark:border-stone-700/70 bg-stone-50 dark:bg-stone-800/60 text-stone-500 dark:text-stone-400"
              }`}
            >
              <Heart
                aria-hidden
                className={`h-2.5 w-2.5 ${
                  variant.status === "active"
                    ? "fill-rose-500 text-rose-500 dark:text-rose-400"
                    : "text-stone-400 dark:text-stone-500"
                }`}
              />
              {variant.wishlistCount.toLocaleString("en-IN")}
            </span>
            <span className="font-mono text-[9px] break-all text-stone-400 dark:text-stone-500">
              {variant.sku}
            </span>
          </div>

          {/* Mobile: price, stock and status sit under the name, so a long
              variant name wraps instead of being cut off. */}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 sm:hidden">
            <span className="text-[11px] font-semibold tabular-nums text-stone-900 dark:text-stone-100">
              {formatCurrency(variant.price)}
            </span>
            <span className="text-[10px] text-stone-500 dark:text-stone-400">
              · {variant.stock} {t("inStock")}
            </span>
            <span
              className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold capitalize ${
                variant.status === "active"
                  ? "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-stone-200/70 dark:border-stone-700/70 bg-stone-50 dark:bg-stone-800/60 text-stone-600 dark:text-stone-300"
              }`}
            >
              {t(`state.${variant.status}`)}
            </span>
          </div>
        </div>

        <div className="hidden shrink-0 text-right sm:block">
          <p className="text-xs font-semibold tabular-nums text-stone-900 dark:text-stone-100">
            {formatCurrency(variant.price)}
          </p>
          <p className="text-[10px] text-stone-500 dark:text-stone-400">
            {variant.stock} {t("inStock")}
          </p>
        </div>

        <span
          className={`hidden shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize sm:inline ${
            variant.status === "active"
              ? "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-stone-200/70 dark:border-stone-700/70 bg-stone-50 dark:bg-stone-800/60 text-stone-600 dark:text-stone-300"
          }`}
        >
          {t(`state.${variant.status}`)}
        </span>

        <ChevronRight className="h-4 w-4 shrink-0 text-stone-300 dark:text-stone-500 transition-transform group-hover:translate-x-0.5 group-hover:text-rose-500 dark:group-hover:text-rose-400" />
      </Link>
    </li>
  );
}

/* ================================================================== */
/*  Reviews                                                           */
/* ================================================================== */

function Stars({ rating }: { rating: number }) {
  const t = useTranslations("manager.product");
  return (
    <span
      className="inline-flex items-center gap-0.5"
      aria-label={t("starsAria", { rating })}
    >
      {Array.from({ length: 5 }).map((_, i) => (
        <Star
          key={i}
          className={`h-3 w-3 ${
            i < Math.round(rating)
              ? "fill-amber-400 text-amber-400"
              : "text-stone-200 dark:text-stone-600"
          }`}
        />
      ))}
    </span>
  );
}

function ReviewsSection({
  reviews,
  averageRating,
  reviewCount,
}: {
  reviews: ProductDetailResponse["reviews"];
  averageRating: number | null;
  reviewCount: number;
}) {
  const t = useTranslations("manager.product");
  const [viewerPhoto, setViewerPhoto] = useState<number | null>(null);

  /* One photo per review, in list order, so the full-screen viewer can swipe
     from one review's photo to the next. */
  const photos = useMemo(
    () =>
      reviews
        .filter((review) => review.photoUrl)
        .map((review) => ({
          id: review.id,
          url: review.photoUrl!,
          altText: review.title || review.reviewerName,
        })),
    [reviews],
  );

  return (
    <>
      <section className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <SectionEyebrow>{t("reviewsEyebrow")}</SectionEyebrow>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
              {t("reviewsTitle")}{" "}
              <span className="font-normal text-stone-400 dark:text-stone-500">
                ({reviewCount})
              </span>
            </h2>
          </div>
          {averageRating !== null && (
            <span className="inline-flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300">
              <Stars rating={averageRating} />
              <span className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                {formatRating(averageRating)}
              </span>
            </span>
          )}
        </div>

        {reviews.length === 0 ? (
          <div className="mt-3 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-stone-200 dark:border-stone-700 bg-stone-50/60 dark:bg-stone-800/60 py-9 text-center">
            <Star className="h-5 w-5 text-stone-300 dark:text-stone-500" />
            <p className="text-sm font-semibold text-stone-800 dark:text-stone-100">
              {t("noReviews")}
            </p>
            <p className="max-w-sm text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
              {t("noReviewsBody")}
            </p>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-stone-100 dark:divide-stone-800">
            {reviews.map((review) => (
              <li key={review.id} className="py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                    {review.reviewerName}
                  </p>
                  <UserAvatar
                    name={review.reviewerName}
                    image={review.reviewerImage}
                    size={20}
                  />
                  <Stars rating={review.rating} />
                  {!review.isApproved && (
                    <span className="rounded-full border border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300 uppercase">
                      {t("pending")}
                    </span>
                  )}
                  <span className="ml-auto text-[10px] text-stone-400 dark:text-stone-500">
                    {formatDateTime(review.createdAt, { format: "date-long" })}
                  </span>
                </div>
                {review.title && (
                  <p className="mt-1 text-xs font-medium text-stone-800 dark:text-stone-100">
                    {review.title}
                  </p>
                )}
                {review.comment && (
                  <p className="mt-0.5 text-[11px] leading-relaxed text-stone-600 dark:text-stone-300">
                    {review.comment}
                  </p>
                )}
                {review.photoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      const index = photos.findIndex(
                        (photo) => photo.id === review.id,
                      );
                      setViewerPhoto(index >= 0 ? index : 0);
                    }}
                    aria-label={t("openPhoto")}
                    className="mt-1.5 cursor-pointer overflow-hidden rounded-lg border border-stone-200 dark:border-stone-700 transition-opacity hover:opacity-90"
                  >
                    <Image
                      src={review.photoUrl}
                      alt={review.title ?? review.reviewerName}
                      width={56}
                      height={56}
                      className="h-14 w-14 object-cover"
                    />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <PhotoViewer
        open={viewerPhoto !== null}
        onClose={() => setViewerPhoto(null)}
        images={photos}
        index={viewerPhoto ?? 0}
        onIndexChange={(index) => setViewerPhoto(index)}
        title={t("reviewsTitle")}
      />
    </>
  );
}

/* ================================================================== */
/*  Generate variants                                                 */
/* ================================================================== */

type GenerateCombo = {
  key: string;
  label: string;
  valueIds: string[];
};

function buildGenerateCombos(product: ProductDetailResponse): GenerateCombo[] {
  if (product.options.length === 0) return [];

  let combos: { valueIds: string[]; labels: string[] }[] = [
    { valueIds: [], labels: [] },
  ];

  for (const option of product.options) {
    const next: { valueIds: string[]; labels: string[] }[] = [];
    for (const combo of combos) {
      for (const value of option.values) {
        next.push({
          valueIds: [...combo.valueIds, value.id],
          labels: [...combo.labels, value.value],
        });
      }
    }
    combos = next;
  }

  return combos.map((combo) => ({
    key: [...combo.valueIds].sort().join("|"),
    label: combo.labels.join(" / "),
    valueIds: combo.valueIds,
  }));
}

function GenerateVariantsModal({
  open,
  onClose,
  product,
  comboCount,
  onGenerated,
}: {
  open: boolean;
  onClose: () => void;
  product: ProductDetailResponse;
  comboCount: number;
  onGenerated: () => void;
}) {
  const t = useTranslations("manager.product");
  const combos = useMemo(() => buildGenerateCombos(product), [product]);
  /** Combinations already covered by a variant are not ticked by default. */
  const existingKeys = useMemo(
    () =>
      new Set(
        product.variants.map((variant) =>
          [...variant.optionValueIds].sort().join("|"),
        ),
      ),
    [product.variants],
  );
  const [selected, setSelected] = useState<string[]>(() =>
    combos
      .filter((combo) => !existingKeys.has(combo.key))
      .map((combo) => combo.key),
  );
  const [startingPrice, setStartingPrice] = useState(String(suggestPrice()));
  const [stock, setStock] = useState("0");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  /* A variant that no longer fills the active options means the option set
     changed (an option was added). Appending next to it would leave history
     rows for sale, so regenerating replaces the whole set instead. */
  const outdated = useMemo(
    () => product.variants.filter((variant) => variant.isOutdated),
    [product.variants],
  );
  const recreate = outdated.length > 0;

  const [recreateOpen, setRecreateOpen] = useState(false);
  const [recreateImpact, setRecreateImpact] = useState<DeletionImpact | null>(
    null,
  );
  const [recreateBusy, setRecreateBusy] = useState(false);
  const [recreateError, setRecreateError] = useState<string | null>(null);

  const allSelected = combos.length > 0 && selected.length === combos.length;

  function toggleCombo(key: string) {
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  }

  function toggleAll() {
    setSelected(allSelected ? [] : combos.map((combo) => combo.key));
  }

  const generateUrl = `/api/manager/product-studio/${product.product.id}/variants`;
  const priceAndStock = () => ({
    startingPrice: Number(startingPrice || 0),
    stock: Number(stock || 0),
  });

  async function generate() {
    if (saving) return;

    const chosen = combos.filter((combo) => selected.includes(combo.key));
    if (!recreate && chosen.length === 0) {
      setFormError(t("tickOne"));
      return;
    }

    /* Nothing suggests a price on its own: a variant created at 0 would sit on
       the storefront for free. The manager runs the quiz (or types a rate)
       first. */
    if (!Number(priceAndStock().startingPrice)) {
      setFormError(t("priceRequired"));
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const res = await axios.post<{ message: string }>(
        generateUrl,
        recreate
          ? { mode: "all", ...priceAndStock() }
          : {
              mode: "selected",
              combinations: chosen.map((combo) => combo.valueIds),
              ...priceAndStock(),
            },
        { withCredentials: true },
      );
      toast.success(res.data.message ?? t("generated"));
      onGenerated();
    } catch (err) {
      const payload = axios.isAxiosError(err)
        ? (err.response?.data as
            | { code?: string; error?: string; impact?: DeletionImpact }
            | undefined)
        : undefined;

      /* The first call always answers with the impact so the manager sees
         exactly what disappears; the blocked variant of the same code means
         a live order refuses the recreate. */
      if (
        (payload?.code === "VARIANT_RECREATE_CONFIRMATION_REQUIRED" ||
          payload?.code === "VARIANT_RECREATE_BLOCKED") &&
        payload.impact
      ) {
        setRecreateImpact(payload.impact);
        setRecreateError(payload.error ?? null);
        setRecreateOpen(true);
        return;
      }

      setFormError(getAxiosErrorMessage(err, t("generateFailed")));
    } finally {
      setSaving(false);
    }
  }

  async function confirmRecreate() {
    if (recreateBusy) return;
    setRecreateBusy(true);
    setRecreateError(null);
    try {
      const res = await axios.post<{ message: string }>(
        generateUrl,
        { mode: "all", ...priceAndStock(), confirmRecreate: true },
        { withCredentials: true },
      );
      toast.success(res.data.message ?? t("generated"));
      setRecreateOpen(false);
      setRecreateImpact(null);
      onGenerated();
    } catch (err) {
      const impact = (
        err as {
          response?: {
            data?: { code?: string; impact?: DeletionImpact };
          };
        }
      )?.response?.data?.impact;
      if (impact) setRecreateImpact(impact);
      setRecreateError(getAxiosErrorMessage(err, t("generateFailed")));
    } finally {
      setRecreateBusy(false);
    }
  }

  return (
    <>
      <StudioModal
        open={open}
        onClose={onClose}
        title={t("generateTitle")}
        subtitle={recreate ? t("recreateSubtitle") : t("generateSubtitle")}
        wide
        footer={
          <>
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60"
            >
              {t("cancel")}
            </button>
            <button
              type="button"
              onClick={() => void generate()}
              disabled={saving || (!recreate && selected.length === 0)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              {recreate
                ? t("recreateAction", { count: combos.length })
                : t("generateCount", { count: selected.length })}
            </button>
          </>
        }
      >
        {product.options.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-rose-200/70 dark:border-rose-500/30 bg-rose-50/30 dark:bg-rose-500/10 px-4 py-8 text-center">
            <p className="text-sm font-semibold text-stone-800 dark:text-stone-100">
              {t("noOptionsModal")}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
              {t("noOptionsModalBody")}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {recreate ? (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-3 text-[11px] leading-relaxed text-rose-800 dark:text-rose-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  <span className="font-semibold">
                    {t("recreateWarningStrong")}
                  </span>{" "}
                  {t("recreateWarningBody", {
                    count: outdated.length,
                    total: combos.length,
                  })}
                </span>
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-3 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  <span className="font-semibold">{t("warningStrong")}</span>{" "}
                  {t("warningBody")}
                </span>
              </div>
            )}

            <div className="rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] font-semibold tracking-wider text-stone-500 dark:text-stone-400 uppercase">
                  {t("combinations")}
                </p>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  {recreate
                    ? t("recreateAllCount", { count: combos.length })
                    : t("selectedOf", {
                        selected: selected.length,
                        total: comboCount,
                      })}
                </p>
              </div>

              {!recreate && (
                <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-800/70 px-3 py-2 text-xs font-semibold text-stone-800 dark:text-stone-100">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    className="h-3.5 w-3.5 cursor-pointer accent-rose-500"
                  />
                  {t("selectAll")}
                </label>
              )}

              {recreate ? (
                <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {combos.map((combo) => (
                    <li
                      key={combo.key}
                      className="rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-800/70 px-3 py-2 text-xs font-medium wrap-break-word text-stone-600 dark:text-stone-300"
                    >
                      {combo.label}
                    </li>
                  ))}
                </ul>
              ) : (
                <>
                  <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-1">
                    {combos.map((combo) => {
                      const checked = selected.includes(combo.key);
                      return (
                        <li key={combo.key}>
                          <label
                            className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs transition-colors ${
                              checked
                                ? "border-rose-300 dark:border-rose-500/40 bg-rose-50/60 dark:bg-rose-500/10 text-stone-900 dark:text-stone-100"
                                : "border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 hover:border-rose-200 dark:hover:border-rose-500/30"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCombo(combo.key)}
                              className="h-3.5 w-3.5 cursor-pointer accent-rose-500"
                            />
                            <span className="min-w-0 flex-1 font-medium wrap-break-word">
                              {combo.label}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>

                  <p className="mt-2 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
                    {t("skipsHint")}
                  </p>
                </>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* No suggested number: the quiz is the only source of a real
                  price, and the field refuses to generate without one. */}
              <Field
                label={t("startingPrice")}
                hint={t("startingPriceHint")}
                error={
                  formError === t("priceRequired") ? formError : undefined
                }
                action={
                  <PricingQuizButton
                    onUse={(price) => setStartingPrice(String(price))}
                  />
                }
              >
                <TextInput
                  type="number"
                  min={0}
                  value={startingPrice}
                  onChange={(e) => {
                    setStartingPrice(e.target.value);
                    if (formError === t("priceRequired")) setFormError(null);
                  }}
                  placeholder={t("startingPricePlaceholder")}
                />
              </Field>

              <Field label={t("stockPerVariant")}>
                <TextInput
                  type="number"
                  min={0}
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                />
              </Field>
            </div>

            <p className="text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
              {t("copyHint", { code: product.product.code })}
            </p>

            {formError && (
              <p className="flex items-start gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {formError}
              </p>
            )}
          </div>
        )}
      </StudioModal>

      <DeletionImpactDialog
        open={recreateOpen}
        impact={recreateImpact}
        loading={false}
        title={t("recreateDialogTitle")}
        description={t("recreateDialogBody", {
          name: product.product.name,
        })}
        confirmLabel={t("recreateDialogConfirm")}
        busy={recreateBusy}
        error={recreateError}
        onConfirm={() => void confirmRecreate()}
        onClose={() => {
          if (recreateBusy) return;
          setRecreateOpen(false);
          setRecreateImpact(null);
        }}
      />
    </>
  );
}

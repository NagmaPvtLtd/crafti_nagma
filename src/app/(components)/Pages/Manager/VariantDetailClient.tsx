"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "../../../../i18n/routing";
import toast from "react-hot-toast";
import {
  AlertCircle,
  Boxes,
  Check,
  Images,
  ImagePlus,
  IndianRupee,
  Layers,
  Loader2,
  Package,
  RefreshCw,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";

import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import { MAX_CART_QUANTITY } from "../../../../utils/Cart/cartLimit.util";
import PageWrapper from "../../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import CustomLoader from "../../CustomLoader";
import { fieldErrors } from "../../utils/Form/formErrors";
import Field from "../../utils/Form/Field";
import TextInput from "../../utils/Form/TextInput";
import Textarea from "../../utils/Form/Textarea";
import DimensionFields, {
  emptyDimensions,
  type DimensionFormValue,
} from "../../utils/Form/DimensionFields";
import PricingQuizButton from "./PricingQuizModal";
import ProductMediaManager, { MediaGallery } from "./ProductMediaManager";
import TagInput from "../../utils/TagInput";
import type { TagRef } from "../../../../utils/Tags/tag.util";
import ExistingPhotosModal from "./ExistingPhotosModal";
import ConfirmDialog from "../../utils/ConfirmDialog";
import DeletionImpactDialog from "./DeletionImpactDialog";
import {
  VARIANT_ACTIVATION_RULES,
  type VariantDetailResponse,
} from "../../../../utils/zod/product/manager.productDetail.zod";
import type { DeletionImpact } from "../../../../utils/zod/product/manager.productDeletion.zod";

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/*
 * A schema failure comes back as `{ error: "Validation failed", details:
 * { field: [message] } }`. The generic `error` names nothing, so every failed
 * rule used to read the same on screen. These are the labels the details are
 * printed under - keep them in step with `variantUpdateSchema`.
 */
const VARIANT_FIELD_KEYS: Record<string, string> = {
  name: "fieldName",
  briefDescription: "fieldBrief",
  description: "fieldDescription",
  price: "fieldPrice",
  compareAtPrice: "fieldCompareAt",
  stock: "fieldStock",
  weight: "fieldWeight",
  status: "fieldStatus",
  isFeatured: "fieldIsFeatured",
  mainShowcase: "fieldMainShowcase",
  processingTime: "fieldProcessing",
  hideStock: "fieldHideStock",
  minOrderQty: "fieldMinOrder",
  maxOrderQty: "fieldMaxOrder",
  length: "fieldLength",
  width: "fieldWidth",
  height: "fieldHeight",
  dimensionUnit: "fieldDimensionUnit",
  features: "fieldFeatures",
  careInstructions: "fieldCare",
  tagIds: "fieldTags",
  media: "fieldMedia",
};

/**
 * One line per rejected field, so the banner says which rule failed instead of
 * echoing the API's generic "Validation failed". Returns `null` when the
 * response carries no field details (a 409, a network error, ...).
 */
function describeDetails(
  details: Record<string, string[]>,
  label: (key: string) => string,
): string | null {
  const lines: string[] = [];

  for (const [field, messages] of Object.entries(details)) {
    const message = messages?.find((item) => item?.trim());
    if (!message) continue;
    const key = VARIANT_FIELD_KEYS[field];
    lines.push(`${key ? label(key) : field}: ${message}`);
  }

  return lines.length > 0 ? lines.join("\n") : null;
}

import { formatCurrency } from "../../../../utils/Formator/formatCurrency.util";

type FormState = {
  name: string;
  briefDescription: string;
  description: string;
  price: string;
  compareAtPrice: string;
  stock: string;
  weight: string;
  processingTime: string;
  /** Shown as out of stock on the storefront; the stock count stays as entered. */
  hideStock: boolean;
  minOrderQty: string;
  maxOrderQty: string;
  status: "active" | "inactive";
  isFeatured: boolean;
  mainShowcase: boolean;
};

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function VariantDetailClient({
  productId,
  variantId,
}: {
  productId: string;
  variantId: string;
}) {
  const t = useTranslations("manager.variant");
  const router = useRouter();
  const [data, setData] = useState<VariantDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<FormState | null>(null);
  const [dimensions, setDimensions] =
    useState<DimensionFormValue>(emptyDimensions);
  const [features, setFeatures] = useState<string[]>([]);
  const [careInstructions, setCareInstructions] = useState<string[]>([]);
  const [additionalTags, setAdditionalTags] = useState<TagRef[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [existingOpen, setExistingOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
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
        `/api/manager/product-studio/${productId}/variants/${variantId}/delete-preview`,
        { withCredentials: true },
      );
      setDeleteImpact(res.data.impact);
    } catch (err) {
      setDeleteError(getAxiosErrorMessage(err, t("deletePreviewFailed")));
    } finally {
      setDeleteLoading(false);
    }
  }, [productId, variantId, t]);

  const confirmDelete = useCallback(async () => {
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await axios.delete(
        `/api/manager/product-studio/${productId}/variants/${variantId}`,
        { withCredentials: true },
      );
      toast.success(t("deleteSuccess"));
      setDeleteOpen(false);
      router.push(
        `/manager/product-studio/products/${data?.variant.productCode || productId}`,
      );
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
  }, [data, productId, router, t, variantId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get<VariantDetailResponse>(
        `/api/manager/product-studio/${productId}/variants/${variantId}`,
        { withCredentials: true },
      );
      setData(res.data);
      setForm({
        name: res.data.variant.name,
        briefDescription: res.data.variant.briefDescription,
        description: res.data.variant.description,
        price: String(res.data.variant.price),
        compareAtPrice:
          res.data.variant.compareAtPrice === null
            ? ""
            : String(res.data.variant.compareAtPrice),
        stock: String(res.data.variant.stock),
        weight:
          res.data.variant.weight === null
            ? ""
            : String(res.data.variant.weight),
        processingTime: res.data.variant.processingTime,
        hideStock: res.data.variant.hideStock,
        minOrderQty:
          res.data.variant.minOrderQty === null
            ? ""
            : String(res.data.variant.minOrderQty),
        maxOrderQty:
          res.data.variant.maxOrderQty === null
            ? ""
            : String(res.data.variant.maxOrderQty),
        status: res.data.variant.status,
        isFeatured: res.data.variant.isFeatured,
        mainShowcase: res.data.variant.mainShowcase,
      });
      setDimensions({
        length:
          res.data.variant.dimensions.length === null
            ? ""
            : String(res.data.variant.dimensions.length),
        width:
          res.data.variant.dimensions.width === null
            ? ""
            : String(res.data.variant.dimensions.width),
        height:
          res.data.variant.dimensions.height === null
            ? ""
            : String(res.data.variant.dimensions.height),
        unit: res.data.variant.dimensions.dimensionUnit ?? "cm",
      });
      setFeatures(res.data.features.map((item) => item.value));
      setCareInstructions(res.data.careInstructions.map((item) => item.value));
      const inheritedTagIds = new Set(
        res.data.tags.inherited.map((tag) => tag.id),
      );
      setAdditionalTags(
        (res.data.tags.additional ?? []).filter(
          (tag) => !inheritedTagIds.has(tag.id),
        ),
      );
    } catch (err) {
      /* A failed refresh must never blank a variant that is already on screen —
         the photos and edits stay visible while the banner explains the miss. */
      setError(getAxiosErrorMessage(err, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [productId, variantId, t]);

  useEffect(() => {
    const ahem = () => {
      void load();
    };
    ahem();
  }, [load]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));

  async function persist(status: "active" | "inactive") {
    if (!form || saving) return;

    const minOrderQty =
      form.minOrderQty.trim() === "" ? null : Number(form.minOrderQty);
    const maxOrderQty =
      form.maxOrderQty.trim() === "" ? null : Number(form.maxOrderQty);

    /* Mirrors the server's zod refine, so the manager sees it before the round trip. */
    if (
      minOrderQty !== null &&
      maxOrderQty !== null &&
      maxOrderQty < minOrderQty
    ) {
      setFormError(t("maxMinError"));
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await axios.put(
        `/api/manager/product-studio/${productId}/variants/${variantId}`,
        {
          name: form.name,
          briefDescription: form.briefDescription,
          description: form.description,
          price: Number(form.price || 0),
          compareAtPrice:
            form.compareAtPrice.trim() === ""
              ? null
              : Number(form.compareAtPrice),
          stock: Number(form.stock || 0),
          hideStock: form.hideStock,
          processingTime: form.processingTime.trim(),
          minOrderQty,
          maxOrderQty,
          weight: form.weight.trim() === "" ? null : Number(form.weight),
          length: dimensions.length,
          width: dimensions.width,
          height: dimensions.height,
          dimensionUnit: dimensions.unit,
          features: features.map((item) => item.trim()).filter(Boolean),
          careInstructions: careInstructions
            .map((item) => item.trim())
            .filter(Boolean),
          tagIds: additionalTags.map((tag) => tag.id),
          status,
          isFeatured: form.isFeatured,
          mainShowcase: form.mainShowcase,
        },
        { withCredentials: true },
      );
      toast.success(
        status === "inactive" ? t("toastDisabled") : t("toastUpdated"),
      );
      setDisableOpen(false);
      void load();
    } catch (err) {
      setDisableOpen(false);
      /* Field details win: they say which rule failed, the generic `error`
         string only says that something did. */
      setFormError(
        describeDetails(fieldErrors(err), (key) => t(key as never)) ??
          getAxiosErrorMessage(err, t("saveFailed")),
      );
    } finally {
      setSaving(false);
    }
  }

  /** Disabling frees this variant's photos, so it asks before doing it. */
  async function save() {
    if (!form || saving) return;

    if (form.status === "inactive" && data?.variant.status === "active") {
      setFormError(null);
      setDisableOpen(true);
      return;
    }

    await persist(form.status);
  }

  /* Split what makes up this version: a choice that keeps a count decides
     the sale, a choice that does not ("Set of 3") is only telling the
     shopper what is inside. Both are part of this exact variant. */
  const trackingChoices = data?.optionValues.filter((v) => v.tracksStock) ?? [];
  const freeChoices = data?.optionValues.filter((v) => !v.tracksStock) ?? [];
  const gateName = trackingChoices[0]?.option ?? "";

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        {data ? (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <SectionEyebrow
                href={`/manager/product-studio/products/${data?.variant.productCode || productId}`}
              >
                {t("eyebrow")}
              </SectionEyebrow>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl md:text-4xl">
                  {data.variant.name || data.variant.sku}
                </h1>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                    data.variant.status === "active"
                      ? "border-emerald-200/70 bg-emerald-50 text-emerald-700"
                      : "border-stone-200/70 bg-stone-50 text-stone-600"
                  }`}
                >
                  {data.variant.status === "active"
                    ? t("statusActive")
                    : t("statusInactive")}
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-stone-400">
                {data.variant.sku}
              </p>

              {data.optionValues.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {data.optionValues.map((value) => (
                    <span
                      key={`${value.option}-${value.value}`}
                      className="rounded-full border border-rose-200/70 bg-rose-50/60 px-2 py-0.5 text-[10px] font-medium text-rose-600"
                    >
                      {value.option}: {value.value}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void load()}
                disabled={loading}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200/70 bg-white/70 px-3 py-1.5 text-xs font-semibold text-rose-600 backdrop-blur-sm transition-colors hover:border-rose-300 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                <span className="hidden sm:inline">{t("refresh")}</span>
              </button>
              <button
                onClick={() => setExistingOpen(true)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200/70 bg-white/70 px-3 py-1.5 text-xs font-semibold text-rose-600 backdrop-blur-sm transition-colors hover:border-rose-300 hover:bg-rose-50"
              >
                <Images className="h-3.5 w-3.5" />
                {t("chooseExisting")}
              </button>
              <button
                onClick={() => setMediaOpen(true)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                {t("manageImages")}
              </button>
              <button
                onClick={() => void openDelete()}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("deleteVariant")}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 h-9 w-64 animate-pulse rounded-full bg-stone-200/70" />
        )}

        <SectionDivider className="my-6" size={11} />

        {loading && !data && (
          <CustomLoader fullScreen={false} label={t("loadingVariant")} />
        )}

        {error && !loading && (
          <div className="flex items-start gap-3 rounded-2xl border border-rose-200/70 bg-rose-50 px-4 py-3.5 sm:rounded-3xl sm:px-5 sm:py-4">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-rose-800">
                {t("errorTitle")}
              </p>
              <p className="mt-0.5 text-xs text-rose-700">{error}</p>
            </div>
            <button
              onClick={() => void load()}
              className="shrink-0 cursor-pointer rounded-full border border-rose-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100"
            >
              {t("retry")}
            </button>
          </div>
        )}

        {data && form && (
          <div className="space-y-5 sm:space-y-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <StatCard
                label={t("statPrice")}
                value={formatCurrency(data.variant.price)}
                hint={
                  data.variant.compareAtPrice
                    ? t("was", {
                        price: formatCurrency(data.variant.compareAtPrice),
                      })
                    : t("sellingPrice")
                }
                icon={<IndianRupee className="h-3.5 w-3.5" />}
              />
              <StatCard
                label={t("statStock")}
                value={data.variant.stock.toLocaleString("en-IN")}
                hint={t("stockHint")}
                icon={<Boxes className="h-3.5 w-3.5" />}
              />
              <StatCard
                label={t("statOrders")}
                value={data.variant.orderStats.orders.toLocaleString("en-IN")}
                hint={t("ordersHint")}
                icon={<Package className="h-3.5 w-3.5" />}
              />
              <StatCard
                label={t("statUnits")}
                value={data.variant.orderStats.unitsSold.toLocaleString(
                  "en-IN",
                )}
                hint={t("unitsHint")}
                icon={<TrendingUp className="h-3.5 w-3.5" />}
              />
              <StatCard
                label={t("statRevenue")}
                value={formatCurrency(data.variant.orderStats.revenue)}
                hint={t("revenueHint")}
                icon={<IndianRupee className="h-3.5 w-3.5" />}
              />
            </div>

            {/* What makes up this exact version. A choice that keeps a count
              decides the sale; a pack size only tells the shopper what is in
              the box, so it is shown apart and never reads as "sold out". */}
            {data.optionValues.length > 0 && (
              <section className="rounded-2xl border border-white/60 bg-white/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
                <SectionEyebrow>{t("partsEyebrow")}</SectionEyebrow>
                <h2 className="mt-1 text-sm font-semibold text-stone-900">
                  {t("partsTitle")}
                </h2>
                <p className="mt-0.5 text-[11px] text-stone-500">
                  {data.variant.status === "active"
                    ? t("partsHint")
                    : t("partsInactive")}
                </p>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {trackingChoices.length > 0 && (
                    <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/50 p-3">
                      <div className="flex items-center gap-2">
                        <Boxes className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                        <p className="text-[11px] font-semibold text-emerald-800">
                          {t("partsTrackingTitle")}
                        </p>
                      </div>
                      <p className="mt-1 text-[10px] leading-relaxed text-emerald-700/80">
                        {t("partsTrackingHint")}
                      </p>
                      <ul className="mt-2 space-y-1.5">
                        {trackingChoices.map((choice) => (
                          <li
                            key={choice.option}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 px-2 py-1.5"
                          >
                            <span className="text-[11px] text-stone-700">
                              <span className="font-semibold">
                                {choice.option}:
                              </span>{" "}
                              {choice.value}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                choice.hideStock
                                  ? "border-rose-200 bg-white text-rose-700"
                                  : choice.stock === null
                                    ? "border-stone-200 bg-white text-stone-500"
                                    : "border-emerald-200 bg-white text-emerald-700"
                              }`}
                            >
                              {choice.hideStock
                                ? t("partsHidden")
                                : choice.stock === null
                                  ? t("partsCounted")
                                  : t("partsLeft", { count: choice.stock })}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {/* Never entered is not the same as zero: a value with no
                        count of its own leaves the sale to the version's own
                        stock, exactly what the storefront and cart do. */}
                      {trackingChoices.some(
                        (choice) => choice.stock === null,
                      ) && (
                        <p className="mt-2 text-[10px] leading-relaxed text-emerald-700/80">
                          {t("partsNoCountHint", {
                            count: data.variant.stock,
                          })}
                        </p>
                      )}
                    </div>
                  )}

                  {freeChoices.length > 0 && (
                    <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3">
                      <div className="flex items-center gap-2">
                        <Layers className="h-3.5 w-3.5 shrink-0 text-stone-500" />
                        <p className="text-[11px] font-semibold text-stone-700">
                          {t("partsFreeTitle")}
                        </p>
                      </div>
                      <p className="mt-1 text-[10px] leading-relaxed text-stone-500">
                        {t("partsFreeHint")}
                      </p>
                      <ul className="mt-2 flex flex-wrap gap-1.5">
                        {freeChoices.map((choice) => (
                          <li
                            key={choice.option}
                            className="rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[10px] text-stone-600"
                          >
                            <span className="font-semibold">
                              {choice.option}:
                            </span>{" "}
                            {choice.value}
                            <span className="ml-1 text-stone-400">
                              ·{" "}
                              {choice.stock === null
                                ? t("partsUncounted")
                                : t("partsLeft", { count: choice.stock })}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {gateName && (
                        <p className="mt-2 text-[10px] leading-relaxed text-stone-400">
                          {t("partsFreeNote", { option: gateName })}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </section>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <section className="lg:col-span-5">
                <div className="h-full rounded-2xl border border-white/60 bg-white/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
                  <div className="mb-3">
                    <SectionEyebrow>{t("mediaEyebrow")}</SectionEyebrow>
                    <h2 className="mt-1 text-sm font-semibold text-stone-900">
                      {t("photosTitle")}
                    </h2>
                    <p className="mt-0.5 text-[11px] text-stone-500">
                      {t("photoCount", { count: data.media.length })}
                      {data.media.some((image) => image.isLinked)
                        ? t("linked", {
                            count: data.media.filter((image) => image.isLinked)
                              .length,
                          })
                        : ""}
                    </p>
                  </div>

                  <MediaGallery
                    images={data.media}
                    alt={data.variant.name || data.variant.sku}
                    emptyLabel={t("noPhotos")}
                  />
                </div>
              </section>

              <section className="lg:col-span-7">
                <div className="h-full rounded-2xl border border-white/60 bg-white/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
                  <SectionEyebrow>{t("editEyebrow")}</SectionEyebrow>
                  <h2 className="mt-1 text-sm font-semibold text-stone-900">
                    {t("editTitle")}
                  </h2>
                  <p className="mt-0.5 text-[11px] text-stone-500">
                    {t("editHint")}
                  </p>

                  <div className="mt-3 space-y-3">
                    <Field
                      label={t("nameLabel")}
                      action={
                        <SyncButton
                          title={t("syncName")}
                          disabled={!data.baseProduct.name.trim()}
                          onClick={() =>
                            setField("name", data.baseProduct.name)
                          }
                        />
                      }
                    >
                      <TextInput
                        value={form.name}
                        onChange={(e) => setField("name", e.target.value)}
                        maxLength={255}
                        placeholder={t("namePlaceholder")}
                      />
                    </Field>

                    <Field
                      label={t("shortLabel")}
                      action={
                        <SyncButton
                          title={t("syncShort")}
                          disabled={!data.baseProduct.briefDescription.trim()}
                          onClick={() =>
                            setField(
                              "briefDescription",
                              data.baseProduct.briefDescription,
                            )
                          }
                        />
                      }
                    >
                      <Textarea
                        value={form.briefDescription}
                        onChange={(e) =>
                          setField("briefDescription", e.target.value)
                        }
                        rows={2}
                        maxLength={500}
                        className="min-h-16"
                      />
                    </Field>

                    <Field
                      label={t("descLabel")}
                      action={
                        <SyncButton
                          title={t("syncDesc")}
                          disabled={!data.baseProduct.description.trim()}
                          onClick={() =>
                            setField(
                              "description",
                              data.baseProduct.description,
                            )
                          }
                        />
                      }
                    >
                      <Textarea
                        value={form.description}
                        onChange={(e) =>
                          setField("description", e.target.value)
                        }
                        rows={3}
                      />
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                      <Field
                        label={t("priceLabel")}
                        action={
                          <PricingQuizButton
                            onUse={(price) => setField("price", String(price))}
                          />
                        }
                      >
                        <TextInput
                          type="number"
                          min={0}
                          value={form.price}
                          onChange={(e) => setField("price", e.target.value)}
                        />
                      </Field>

                      <Field label={t("compareLabel")}>
                        <TextInput
                          type="number"
                          min={0}
                          value={form.compareAtPrice}
                          onChange={(e) =>
                            setField("compareAtPrice", e.target.value)
                          }
                          placeholder={t("optional")}
                        />
                      </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <Field label={t("stockLabel")}>
                        <TextInput
                          type="number"
                          min={0}
                          value={form.stock}
                          onChange={(e) => setField("stock", e.target.value)}
                        />
                      </Field>

                      <Field label={t("weightLabel")}>
                        <TextInput
                          type="number"
                          min={0}
                          value={form.weight}
                          onChange={(e) => setField("weight", e.target.value)}
                          placeholder={t("optional")}
                        />
                      </Field>
                    </div>

                    <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-700">
                      <input
                        type="checkbox"
                        checked={form.hideStock}
                        onChange={(e) =>
                          setField("hideStock", e.target.checked)
                        }
                        className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-rose-500"
                      />
                      <span className="min-w-0">
                        <span className="font-semibold">
                          {t("hideStockTitle")}
                        </span>
                        <span className="mt-0.5 block text-[10px] leading-relaxed text-stone-400">
                          {t("hideStockHint")}
                        </span>
                      </span>
                    </label>

                    <Field
                      label={t("processingLabel")}
                      action={
                        <SyncButton
                          title={t("syncProcessing")}
                          disabled={!data.baseProduct.processingTime.trim()}
                          onClick={() =>
                            setField(
                              "processingTime",
                              data.baseProduct.processingTime,
                            )
                          }
                        />
                      }
                      hint={t("processingHint")}
                    >
                      <TextInput
                        value={form.processingTime}
                        onChange={(e) =>
                          setField("processingTime", e.target.value)
                        }
                        placeholder={t("processingPlaceholder")}
                        maxLength={100}
                      />
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                      <Field
                        label={t("minLabel")}
                        hint={t("minHint", { max: MAX_CART_QUANTITY })}
                      >
                        <TextInput
                          type="number"
                          min={1}
                          max={MAX_CART_QUANTITY}
                          value={form.minOrderQty}
                          onChange={(e) =>
                            setField("minOrderQty", e.target.value)
                          }
                          placeholder="1"
                        />
                      </Field>
                      <Field
                        label={t("maxLabel")}
                        hint={t("maxHint", { max: MAX_CART_QUANTITY })}
                      >
                        <TextInput
                          type="number"
                          min={1}
                          max={MAX_CART_QUANTITY}
                          value={form.maxOrderQty}
                          onChange={(e) =>
                            setField("maxOrderQty", e.target.value)
                          }
                          placeholder={t("noLimit")}
                        />
                      </Field>
                    </div>

                    <div className="rounded-xl border border-stone-200 bg-white p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
                          {t("dimensions")}
                        </p>
                        <SyncButton
                          title={t("syncDimensions")}
                          disabled={
                            data.baseProduct.dimensions.length === null &&
                            data.baseProduct.dimensions.width === null &&
                            data.baseProduct.dimensions.height === null
                          }
                          onClick={() =>
                            setDimensions({
                              length:
                                data.baseProduct.dimensions.length === null
                                  ? ""
                                  : String(data.baseProduct.dimensions.length),
                              width:
                                data.baseProduct.dimensions.width === null
                                  ? ""
                                  : String(data.baseProduct.dimensions.width),
                              height:
                                data.baseProduct.dimensions.height === null
                                  ? ""
                                  : String(data.baseProduct.dimensions.height),
                              unit:
                                data.baseProduct.dimensions.dimensionUnit ??
                                "cm",
                            })
                          }
                        />
                      </div>
                      <DimensionFields
                        value={dimensions}
                        onChange={setDimensions}
                      />
                    </div>

                    <div className="rounded-xl border border-stone-200 bg-white p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
                            {t("features")}
                          </p>
                          <p className="mt-0.5 text-[10px] text-stone-400">
                            {t("featuresHint")}
                          </p>
                        </div>
                        <SyncButton
                          title={t("syncFeatures")}
                          disabled={false}
                          onClick={() =>
                            setFeatures([...data.baseProduct.features])
                          }
                        />
                      </div>
                      <LineListEditor
                        items={features}
                        onChange={setFeatures}
                        placeholder={t("featuresPlaceholder")}
                        addLabel={t("featuresAdd")}
                        emptyLabel={t("featuresEmpty")}
                      />
                    </div>

                    <div className="rounded-xl border border-stone-200 bg-white p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
                            {t("care")}
                          </p>
                          <p className="mt-0.5 text-[10px] text-stone-400">
                            {t("careHint")}
                          </p>
                        </div>
                        <SyncButton
                          title={t("syncCare")}
                          disabled={false}
                          onClick={() =>
                            setCareInstructions([
                              ...data.baseProduct.careInstructions,
                            ])
                          }
                        />
                      </div>
                      <LineListEditor
                        items={careInstructions}
                        onChange={setCareInstructions}
                        placeholder={t("carePlaceholder")}
                        addLabel={t("careAdd")}
                        emptyLabel={t("careEmpty")}
                      />
                    </div>

                    <div className="rounded-xl border border-stone-200 bg-white p-3">
                      <p className="text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
                        {t("tags")}
                      </p>

                      <div className="mt-2 rounded-lg border border-stone-200/80 bg-stone-50/70 p-2.5">
                        <p className="text-[10px] font-semibold tracking-wide text-stone-400 uppercase">
                          {t("takenFrom", { name: data.variant.productName })}
                        </p>

                        {data.tags.inherited.length === 0 ? (
                          <p className="mt-1 text-[11px] text-stone-400">
                            {t("noInherited")}
                          </p>
                        ) : (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {data.tags.inherited.map((tag) => (
                              <span
                                key={tag.id}
                                className="inline-flex items-center rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[10px] font-medium text-stone-600"
                              >
                                {tag.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="mt-3 border-t border-dashed border-stone-100 pt-3">
                        <p className="text-[10px] font-medium tracking-wide text-stone-400 uppercase">
                          {t("additionalTags")}
                        </p>
                        <div className="mt-1.5">
                          <TagInput
                            value={additionalTags}
                            onChange={setAdditionalTags}
                            excludedTagIds={data.tags.inherited.map(
                              (tag) => tag.id,
                            )}
                            placeholder={t("tagPlaceholder")}
                          />
                        </div>
                      </div>
                    </div>

                    <Field label={t("statusLabel")}>
                      <select
                        value={form.status}
                        onChange={(e) =>
                          setField(
                            "status",
                            e.target.value as "active" | "inactive",
                          )
                        }
                        className="w-full cursor-pointer rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm text-stone-900 transition-colors focus:border-rose-300 focus:ring-2 focus:ring-rose-100 focus:outline-none"
                      >
                        <option value="active">{t("statusActive")}</option>
                        <option value="inactive">{t("statusInactive")}</option>
                      </select>
                    </Field>

                    <p className="rounded-xl border border-dashed border-stone-200 bg-stone-50/60 px-3 py-2 text-[11px] leading-relaxed text-stone-500">
                      {form.status === "inactive" ? (
                        <>
                          {t("activateHint", {
                            name: VARIANT_ACTIVATION_RULES.name,
                            brief: VARIANT_ACTIVATION_RULES.briefDescription,
                            desc: VARIANT_ACTIVATION_RULES.description,
                          })}
                        </>
                      ) : (
                        <>{t("disableHint")}</>
                      )}
                    </p>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-700">
                        <input
                          type="checkbox"
                          checked={form.isFeatured}
                          onChange={(e) =>
                            setField("isFeatured", e.target.checked)
                          }
                          className="h-3.5 w-3.5 cursor-pointer accent-rose-500"
                        />
                        {t("featured")}
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-700">
                        <input
                          type="checkbox"
                          checked={form.mainShowcase}
                          onChange={(e) =>
                            setField("mainShowcase", e.target.checked)
                          }
                          className="h-3.5 w-3.5 cursor-pointer accent-rose-500"
                        />
                        {t("mainShowcase")}
                      </label>
                    </div>

                    {formError && (
                      <p className="flex items-start gap-1.5 text-xs whitespace-pre-line text-rose-600">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{formError}</span>
                      </p>
                    )}

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => void save()}
                        disabled={saving}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {saving ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        {t("save")}
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            <div className="rounded-2xl border border-white/60 bg-white/85 p-4 text-[11px] leading-relaxed text-stone-500 backdrop-blur-sm sm:rounded-3xl">
              <p className="flex items-start gap-1.5">
                <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
                {t("createdAt", {
                  date: new Date(data.variant.createdAt).toLocaleString(
                    "en-IN",
                  ),
                })}
                {data.variant.updatedAt
                  ? t("lastUpdated", {
                      date: new Date(data.variant.updatedAt).toLocaleString(
                        "en-IN",
                      ),
                    })
                  : ""}
              </p>
            </div>
          </div>
        )}

        {data && (
          <ProductMediaManager
            open={mediaOpen}
            onClose={() => setMediaOpen(false)}
            productId={productId}
            variantId={variantId}
            images={data.media}
            onChange={() => void load()}
            title={t("variantImagesTitle")}
          />
        )}

        {data && (
          <ExistingPhotosModal
            open={existingOpen}
            onClose={() => setExistingOpen(false)}
            productId={data.variant.productId}
            variantId={data.variant.id}
            onLinked={() => void load()}
          />
        )}
        <ConfirmDialog
          open={disableOpen}
          title={t("disableTitle")}
          description={
            <>
              <span className="font-mono">
                {data?.variant.sku || data?.variant.name}
              </span>{" "}
              {t("disableBody")}
            </>
          }
          confirmLabel={t("disableConfirm")}
          loading={saving}
          onConfirm={() => void persist("inactive")}
          onClose={() => setDisableOpen(false)}
        />
        <DeletionImpactDialog
          open={deleteOpen}
          impact={deleteImpact}
          loading={deleteLoading}
          title={t("deleteDialogTitle")}
          description={t("deleteDialogBody", {
            name: data?.variant.name || data?.variant.sku || "",
          })}
          confirmLabel={t("deleteConfirm")}
          busy={deleteBusy}
          error={deleteError}
          onConfirm={() => void confirmDelete()}
          onClose={() => setDeleteOpen(false)}
        />
      </div>
    </PageWrapper>
  );
}

/* ------------------------------------------------------------------ */
/*  Sync button — pulls one field from the base product                */
/* ------------------------------------------------------------------ */

function SyncButton({
  title,
  disabled,
  onClick,
}: {
  title: string;
  disabled: boolean;
  onClick: () => void;
}) {
  const t = useTranslations("manager.variant");
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-200/70 bg-rose-50/60 px-2.5 py-0.5 text-[10px] font-semibold text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
    >
      <RefreshCw className="h-2.5 w-2.5" />
      {t("sync")}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Line list editor — features / care instructions                    */
/* ------------------------------------------------------------------ */

function LineListEditor({
  items,
  onChange,
  placeholder,
  addLabel,
  emptyLabel,
}: {
  items: string[];
  onChange: (items: string[]) => void;
  placeholder: string;
  addLabel: string;
  emptyLabel: string;
}) {
  const t = useTranslations("manager.variant");
  const canAdd =
    items.length === 0 || (items[items.length - 1] ?? "").trim().length > 0;

  return (
    <div className="space-y-2">
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-stone-200 px-3 py-2.5 text-[11px] leading-relaxed text-stone-500">
          {emptyLabel}
        </p>
      ) : (
        items.map((value, index) => (
          <div key={index} className="flex items-start gap-2">
            <span className="mt-2.5 w-4 shrink-0 text-right text-[11px] font-semibold tabular-nums text-stone-400">
              {index + 1}
            </span>
            <TextInput
              value={value}
              onChange={(e) =>
                onChange(
                  items.map((item, i) => (i === index ? e.target.value : item)),
                )
              }
              placeholder={placeholder}
              maxLength={255}
            />
            <button
              type="button"
              onClick={() => onChange(items.filter((_, i) => i !== index))}
              aria-label={t("removeLine")}
              className="mt-1.5 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-stone-200 bg-white text-stone-400 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))
      )}

      <button
        type="button"
        onClick={() => onChange([...items, ""])}
        disabled={!canAdd}
        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-500 transition-colors hover:border-rose-200 hover:bg-rose-50/50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
      >
        + {addLabel}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Stat card                                                         */
/* ------------------------------------------------------------------ */

function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-white/60 bg-white/85 px-3 py-3 backdrop-blur-sm sm:rounded-3xl sm:px-4 sm:py-3.5">
      <div className="flex items-center gap-1.5">
        <span className="text-stone-900">{icon}</span>
        <p className="truncate text-[10px] font-semibold tracking-wider text-rose-500/80 uppercase">
          {label}
        </p>
      </div>
      <p className="mt-1.5 truncate text-sm font-semibold tabular-nums text-stone-900 sm:text-base">
        {value}
      </p>
      <p className="mt-0.5 truncate text-[10px] text-stone-400">{hint}</p>
    </div>
  );
}

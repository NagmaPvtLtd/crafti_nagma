"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "../../../../i18n/routing";
import { useRouter } from "../../../../i18n/routing";
import toast from "react-hot-toast";
import {
  AlertCircle,
  Check,
  FolderTree,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";

import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import PageWrapper from "../../utils/PageWrapper";
import ErrorState from "../../utils/ErrorState";
import { topLevelErrors } from "../../utils/Form/formErrors";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import Field from "../../utils/Form/Field";
import TextInput from "../../utils/Form/TextInput";
import Textarea from "../../utils/Form/Textarea";
import { inputClass } from "../../utils/Form/fieldStyles";
import DimensionFields, {
  emptyDimensions,
  type DimensionFormValue,
} from "../../utils/Form/DimensionFields";
import CustomLoader from "../../CustomLoader";
import ConfirmDialog from "../../utils/ConfirmDialog";
import DeletionImpactDialog from "./DeletionImpactDialog";
import { productBaseUpdateSchema } from "../../../../utils/zod/product/manager.productDetail.zod";
import TagInput from "../../utils/TagInput";
import type { TagRef } from "../../../../utils/Tags/tag.util";
import type { DeletionImpact } from "../../../../utils/zod/product/manager.productDeletion.zod";
import type {
  ProductBaseUpdateInput,
  ProductDetailResponse,
} from "../../../../utils/zod/product/manager.productDetail.zod";
import type {
  GlobalCategoriesResponse,
  GlobalCategory,
} from "../../../../utils/zod/product/manager.category.zod";
import type {
  GlobalOption,
  GlobalOptionsResponse,
} from "../../../../utils/zod/product/manager.option.zod";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

const CATEGORIES_URL = "/api/manager/product-studio/categories";
const OPTIONS_URL = "/api/manager/product-studio/options";

type FormState = {
  name: string;
  code: string;
  briefDescription: string;
  description: string;
  metaTitle: string;
  metaDescription: string;
  deliveryCharges: string;
  processingTime: string;
  status: "active" | "inactive";
  isFeatured: boolean;
  mainShowcase: boolean;
};

/**
 * Reads a typed stock box. Blank means "no count here", anything else is
 * floored at zero so a pasted "5 pcs" can never reach the database.
 */
function parseCount(raw: string | undefined): number | null {
  const text = (raw ?? "").trim();
  if (text === "") return null;
  const value = Math.trunc(Number(text));
  if (!Number.isFinite(value)) return null;
  return value > 0 ? value : 0;
}

const EMPTY_FORM: FormState = {
  name: "",
  code: "",
  briefDescription: "",
  description: "",
  metaTitle: "",
  metaDescription: "",
  deliveryCharges: "0",
  processingTime: "",
  status: "active",
  isFeatured: false,
  mainShowcase: false,
};

/** First issue per top-level field, e.g. `options.0.valueIds` → `options`. */

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function EditProductClient({
  productId,
}: {
  productId: string;
}) {
  const t = useTranslations("manager.editProduct");
  const router = useRouter();

  const [product, setProduct] = useState<ProductDetailResponse | null>(null);
  const [categories, setCategories] = useState<GlobalCategory[] | null>(null);
  const [options, setOptions] = useState<GlobalOption[] | null>(null);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  /** global option id → selected global value ids */
  const [selectedValues, setSelectedValues] = useState<
    Record<string, string[]>
  >({});
  /**
   * global option id → does this choice decide whether a piece can be sold?
   * A missing entry means true, which is how every product worked before.
   */
  const [tracksStock, setTracksStock] = useState<Record<string, boolean>>({});
  /** global value id → units left for that choice, as typed. */
  const [valueStock, setValueStock] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [dimensions, setDimensions] =
    useState<DimensionFormValue>(emptyDimensions);
  const [features, setFeatures] = useState<string[]>([]);
  const [careInstructions, setCareInstructions] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<TagRef[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removeImpact, setRemoveImpact] = useState<DeletionImpact | null>(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactError, setImpactError] = useState<string | null>(null);
  const [pendingSave, setPendingSave] = useState<ProductBaseUpdateInput | null>(
    null,
  );

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [productRes, categoryRes, optionRes] = await Promise.all([
        axios.get<ProductDetailResponse>(
          `/api/manager/product-studio/${productId}`,
          { withCredentials: true },
        ),
        axios.get<GlobalCategoriesResponse>(CATEGORIES_URL, {
          withCredentials: true,
        }),
        axios.get<GlobalOptionsResponse>(OPTIONS_URL, {
          withCredentials: true,
        }),
      ]);

      const data = productRes.data;
      setProduct(data);
      setCategories(categoryRes.data.categories);
      setOptions(optionRes.data.options);
      setSelectedCategoryIds(data.categories.map((c) => c.id));

      const preselected: Record<string, string[]> = {};
      for (const option of data.options) {
        preselected[option.globalOptionId] = option.values.map(
          (value) => value.globalOptionValueId,
        );
      }
      /* What each choice keeps today: which ones decide stock, and how many
     pieces are left per value. An empty box is a real answer on an option
     that keeps no count; on a counting option it means "none entered".
     Both are written as-is, so reopening the form shows what is stored. */
      const tracking: Record<string, boolean> = {};
      const stocks: Record<string, string> = {};
      for (const option of data.options) {
        tracking[option.globalOptionId] = option.tracksStock;
        for (const value of option.values) {
          stocks[value.globalOptionValueId] =
            value.stock === null ? "" : String(value.stock);
        }
      }
      setTracksStock(tracking);
      setValueStock(stocks);

      setSelectedValues(preselected);

      setDimensions({
        length:
          data.product.dimensions.length === null
            ? ""
            : String(data.product.dimensions.length),
        width:
          data.product.dimensions.width === null
            ? ""
            : String(data.product.dimensions.width),
        height:
          data.product.dimensions.height === null
            ? ""
            : String(data.product.dimensions.height),
        unit: data.product.dimensions.dimensionUnit ?? "cm",
      });
      setForm({
        name: data.product.name,
        code: data.product.code,
        briefDescription: data.product.briefDescription,
        description: data.product.description,
        metaTitle: data.product.metaTitle,
        metaDescription: data.product.metaDescription,
        deliveryCharges: String(data.product.deliveryCharges),
        processingTime: data.product.processingTime,
        status: data.product.status,
        isFeatured: data.product.isFeatured,
        mainShowcase: data.product.mainShowcase,
      });
      setFeatures(data.features.map((item) => item.value));
      setCareInstructions(data.careInstructions.map((item) => item.value));
      setSelectedTags(data.tags ?? []);
    } catch (err) {
      setLoadError(getAxiosErrorMessage(err, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [productId, t]);

  useEffect(() => {
    const run = () => {
      void load();
    };
    run();
  }, [load]);

  const reloadPools = useCallback(async () => {
    setRefreshing(true);
    try {
      const [categoryRes, optionRes] = await Promise.all([
        axios.get<GlobalCategoriesResponse>(CATEGORIES_URL, {
          withCredentials: true,
        }),
        axios.get<GlobalOptionsResponse>(OPTIONS_URL, {
          withCredentials: true,
        }),
      ]);
      setCategories(categoryRes.data.categories);
      setOptions(optionRes.data.options);
    } catch (err) {
      toast.error(getAxiosErrorMessage(err, t("refreshPoolsFailed")));
    } finally {
      setRefreshing(false);
    }
  }, [t]);

  const toggleOption = (option: GlobalOption) => {
    setSelectedValues((prev) => {
      if (option.id in prev) {
        const next = { ...prev };
        delete next[option.id];
        return next;
      }
      return {
        ...prev,
        [option.id]: option.values[0] ? [option.values[0].id] : [],
      };
    });
  };

  const toggleValue = (optionId: string, valueId: string) => {
    setSelectedValues((prev) => {
      const current = prev[optionId] ?? [];
      return {
        ...prev,
        [optionId]: current.includes(valueId)
          ? current.filter((value) => value !== valueId)
          : [...current, valueId],
      };
    });
  };

  /** Choices that exist on the product today but are no longer ticked. */
  const removedChoices = useMemo(() => {
    if (!product) return [] as string[];
    const list: string[] = [];
    for (const option of product.options) {
      const next = selectedValues[option.globalOptionId] ?? [];
      for (const value of option.values) {
        if (!next.includes(value.globalOptionValueId)) {
          list.push(`${option.name}: ${value.value}`);
        }
      }
    }
    return list;
  }, [product, selectedValues]);

  /** A save that changes the option set must preview the variants it retires. */
  const optionsChanged = useMemo(() => {
    if (!product) return false;
    const saved: [string, string[]][] = product.options
      .map((option): [string, string[]] => [
        option.globalOptionId,
        option.values.map((value) => value.globalOptionValueId).sort(),
      ])
      .sort(([a], [b]) => a.localeCompare(b));
    const next: [string, string[]][] = Object.entries(selectedValues)
      .map(([optionId, valueIds]): [string, string[]] => [
        optionId,
        [...valueIds].sort(),
      ])
      .sort(([a], [b]) => a.localeCompare(b));
    return JSON.stringify(saved) !== JSON.stringify(next);
  }, [product, selectedValues]);

  /* ---- derived ---- */

  /** Readable code is the public reference; the id stays a working fallback. */
  const productKey = product?.product.code || productId;

  const includedOptions = (options ?? []).filter(
    (option) => option.id in selectedValues,
  );

  /**
   * Same gate as the add form: a real name, at least one category and at
   * least one option that still carries a value. The schemas own the rest.
   */
  const canSubmit =
    !saving &&
    !impactLoading &&
    !loading &&
    form.name.trim().length >= 2 &&
    selectedCategoryIds.length > 0 &&
    includedOptions.length > 0 &&
    includedOptions.every(
      (option) => (selectedValues[option.id] ?? []).length > 0,
    );

  const roots = useMemo(
    () => (categories ?? []).filter((c) => c.parentId === null),
    [categories],
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, GlobalCategory[]>();
    for (const category of categories ?? []) {
      if (!category.parentId) continue;
      const list = map.get(category.parentId) ?? [];
      list.push(category);
      map.set(category.parentId, list);
    }
    return map;
  }, [categories]);

  /* ---- handlers ---- */

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key as string]) return prev;
      const next = { ...prev };
      delete next[key as string];
      return next;
    });
  };

  const toggleCategory = (id: string) => {
    /* Picking a sub category also picks its parent main category. */
    const parentId =
      (categories ?? []).find((c) => c.id === id)?.parentId ?? null;

    setSelectedCategoryIds((prev) => {
      if (prev.includes(id)) return prev.filter((c) => c !== id);

      const next = [...prev];
      if (parentId && !next.includes(parentId)) next.push(parentId);
      if (!next.includes(id)) next.push(id);
      return next;
    });
    setErrors((prev) => {
      if (!prev.categoryIds) return prev;
      const next = { ...prev };
      delete next.categoryIds;
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const payload = {
      name: form.name.trim(),
      code: form.code.trim(),
      briefDescription: form.briefDescription.trim(),
      description: form.description.trim(),
      metaTitle: form.metaTitle.trim(),
      metaDescription: form.metaDescription.trim(),
      deliveryCharges: Number(form.deliveryCharges || 0),
      processingTime: form.processingTime.trim(),
      isFeatured: form.isFeatured,
      mainShowcase: form.mainShowcase,
      status: form.status,
      categoryIds: selectedCategoryIds,
      tagIds: selectedTags.map((tag) => tag.id),
      length: dimensions.length,
      width: dimensions.width,
      height: dimensions.height,
      dimensionUnit: dimensions.unit,
      options: Object.entries(selectedValues).map(([optionId, valueIds]) => {
        /* A choice that does not decide stock carries no counts: the
           storefront never reads them and the API refuses them. */
        const tracks = tracksStock[optionId] ?? true;
        return {
          optionId,
          valueIds,
          tracksStock: tracks,
          values: valueIds.map((valueId) => ({
            valueId,
            stock: tracks ? parseCount(valueStock[valueId]) : null,
          })),
        };
      }),
      features: features.map((item) => item.trim()).filter(Boolean),
      careInstructions: careInstructions
        .map((item) => item.trim())
        .filter(Boolean),
    };

    const parsed = productBaseUpdateSchema.safeParse(payload);
    if (!parsed.success) {
      const mapped = topLevelErrors(parsed.error.issues);
      setErrors(mapped);
      const first = Object.values(mapped)[0] ?? t("checkForm");
      setFormError(first);
      toast.error(first);
      return;
    }

    /* Disabling a live product is destructive — ask before hiding it and
       removing the photos of all of its variants. */
    if (form.status === "inactive" && product?.product.status === "active") {
      setPendingSave(parsed.data);
      setDisableOpen(true);
      return;
    }

    setPendingSave(parsed.data);
    await reviewOptions(parsed.data);
  };

  /**
   * Asks the API which variants the removed choices delete before writing
   * anything. Additions come back empty — they leave the current rows alone
   * and are repaired later from the product page's Regenerate button.
   */
  const reviewOptions = async (payload: ProductBaseUpdateInput) => {
    if (!optionsChanged) {
      await submit(payload);
      return;
    }

    setRemoveOpen(true);
    setRemoveImpact(null);
    setImpactError(null);
    setImpactLoading(true);
    try {
      const res = await axios.post<{ impact: DeletionImpact }>(
        `/api/manager/product-studio/${productId}/option-impact`,
        { options: payload.options },
        { withCredentials: true },
      );
      const impact = res.data.impact;
      if (impact.variants.length === 0 && impact.removedChoices.length === 0) {
        setRemoveOpen(false);
        await submit(payload);
        return;
      }
      setRemoveImpact(impact);
    } catch (err) {
      const message = getAxiosErrorMessage(err, t("optionImpactFailed"));
      setImpactError(message);
      setFormError(message);
      toast.error(message);
    } finally {
      setImpactLoading(false);
    }
  };

  const submit = async (payload: ProductBaseUpdateInput) => {
    setSaving(true);
    setErrors({});

    try {
      const res = await axios.put<{
        ok: true;
        product: { id: string; code: string };
      }>(`/api/manager/product-studio/${productId}`, payload, {
        withCredentials: true,
      });

      const saved = res.data.product;
      toast.success(t("updated"));
      setDisableOpen(false);
      setRemoveOpen(false);
      setRemoveImpact(null);
      setPendingSave(null);
      router.push(
        `/manager/product-studio/products/${saved?.code || saved?.id || productKey}`,
      );
    } catch (err) {
      const response = axios.isAxiosError(err)
        ? (err.response?.data as
            | {
                code?: string;
                error?: string;
                impact?: DeletionImpact;
                details?: Record<string, string[]>;
              }
            | undefined)
        : undefined;

      /* The preview was stale: another save changed the combinations between
         preview and write. Show the fresh impact instead of a dead-end toast.
         A live order refuses the save outright, so the same panel opens in its
         blocked state. */
      if (
        (response?.code === "VARIANT_REMOVAL_CONFIRMATION_REQUIRED" ||
          response?.code === "OPTION_CHANGE_BLOCKED_BY_ORDERS") &&
        response.impact
      ) {
        setPendingSave(payload);
        setRemoveImpact(response.impact);
        setRemoveOpen(true);
        setImpactError(
          response.code === "OPTION_CHANGE_BLOCKED_BY_ORDERS"
            ? null
            : (response.error ?? null),
        );
        return;
      }

      const mapped = response?.details
        ? Object.fromEntries(
            Object.entries(response.details).map(([key, messages]) => [
              key,
              messages?.[0] ?? "Invalid value",
            ]),
          )
        : {};

      setErrors(mapped);
      const message = getAxiosErrorMessage(err, t("updateFailed"));
      setFormError(message);
      setImpactError(message);
      setDisableOpen(false);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  /* ---- render ---- */

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <SectionEyebrow href={`/manager/product-studio/products/${productKey}`}>
          {t("eyebrow")}
        </SectionEyebrow>

        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl md:text-4xl">
          {t("title")}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 sm:text-base">
          {t("subtitle")}
        </p>

        <SectionDivider className="my-6" size={11} />

        {loading && !product && (
          <CustomLoader
            fullScreen={false}
            label={t("loading")}
            hint={t("loadingHint")}
          />
        )}

        {loadError && !loading && (
          <ErrorState
            title={t("loadFailedTitle")}
            message={loadError}
            onRetry={() => void load()}
          />
        )}

        {!loading && !loadError && product && (
          <form onSubmit={handleSubmit} noValidate className="space-y-3">
            <SectionCard
              step="1"
              eyebrow={t("basicsEyebrow")}
              title={t("basicsTitle")}
              hint={t("basicsHint")}
            >
              <div className="space-y-4">
                <Field
                  label={t("nameLabel")}
                  required
                  error={errors.name}
                  hint={t("nameHint")}
                >
                  <TextInput
                    value={form.name}
                    onChange={(e) => setField("name", e.target.value)}
                    placeholder={t("namePlaceholder")}
                    maxLength={255}
                  />
                </Field>

                <Field
                  label={t("codeLabel")}
                  error={errors.code}
                  hint={t("codeHint")}
                >
                  <TextInput
                    value={form.code}
                    onChange={(e) =>
                      setField("code", e.target.value.toUpperCase())
                    }
                    placeholder={t("codePlaceholder")}
                    maxLength={50}
                    className="font-mono"
                  />
                </Field>

                <Field
                  label={t("briefLabel")}
                  error={errors.briefDescription}
                  hint={t("briefHint")}
                >
                  <Textarea
                    value={form.briefDescription}
                    onChange={(e) =>
                      setField("briefDescription", e.target.value)
                    }
                    placeholder={t("briefPlaceholder")}
                    maxLength={500}
                    rows={2}
                  />
                </Field>

                <Field
                  label={t("descLabel")}
                  error={errors.description}
                  hint={t("descHint")}
                >
                  <Textarea
                    value={form.description}
                    onChange={(e) => setField("description", e.target.value)}
                    placeholder={t("descPlaceholder")}
                    rows={5}
                  />
                </Field>
              </div>
            </SectionCard>

            <SectionCard
              step="2"
              eyebrow={t("metaEyebrow")}
              title={t("metaTitle2")}
              hint={t("metaHint")}
            >
              <div className="space-y-4">
                <Field
                  label={t("metaTitle")}
                  error={errors.metaTitle}
                  action={
                    <CopyButton
                      label={t("keepName")}
                      disabled={!form.name.trim()}
                      onClick={() => setField("metaTitle", form.name)}
                    />
                  }
                  hint={t("metaTitleHint")}
                >
                  <TextInput
                    value={form.metaTitle}
                    onChange={(e) => setField("metaTitle", e.target.value)}
                    placeholder={t("metaTitlePlaceholder")}
                    maxLength={255}
                  />
                </Field>

                <Field
                  label={t("metaDesc")}
                  error={errors.metaDescription}
                  action={
                    <CopyButton
                      label={t("keepBrief")}
                      disabled={
                        !(
                          form.briefDescription.trim() ||
                          form.description.trim()
                        )
                      }
                      onClick={() =>
                        setField(
                          "metaDescription",
                          form.briefDescription.trim() ||
                            form.description.trim(),
                        )
                      }
                    />
                  }
                  hint={t("metaDescHint")}
                >
                  <Textarea
                    value={form.metaDescription}
                    onChange={(e) =>
                      setField("metaDescription", e.target.value)
                    }
                    placeholder={t("briefPlaceholder")}
                    maxLength={500}
                    rows={2}
                  />
                </Field>
              </div>
            </SectionCard>

            <SectionCard
              step="3"
              eyebrow={t("catEyebrow")}
              title={t("catTitle")}
              hint={t("catHint")}
              error={errors.categoryIds}
              action={
                <RefreshButton
                  onClick={() => void reloadPools()}
                  busy={refreshing}
                  disabled={refreshing}
                />
              }
            >
              {roots.length === 0 ? (
                <PoolHint
                  href="/manager/product-studio/categories"
                  label={t("createFirstCategory")}
                  text={t("noCategories")}
                />
              ) : (
                <div className="space-y-2">
                  {roots.map((root) => {
                    const subcategories = childrenByParent.get(root.id) ?? [];

                    return (
                      <div
                        key={root.id}
                        className={`overflow-hidden rounded-xl border bg-white transition-colors ${
                          selectedCategoryIds.includes(root.id)
                            ? "border-rose-200"
                            : "border-stone-200"
                        }`}
                      >
                        <CategoryRow
                          kind="main"
                          name={root.name}
                          childCount={subcategories.length}
                          checked={selectedCategoryIds.includes(root.id)}
                          onToggle={() => toggleCategory(root.id)}
                        />

                        {subcategories.length > 0 && (
                          <div className="border-t border-dashed border-stone-200 bg-stone-50/50 py-1 pr-2">
                            {subcategories.map((sub) => (
                              <CategoryRow
                                key={sub.id}
                                kind="sub"
                                name={sub.name}
                                checked={selectedCategoryIds.includes(sub.id)}
                                onToggle={() => toggleCategory(sub.id)}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <p className="pt-1 text-[11px] text-stone-500">
                    {selectedCategoryIds.length === 0
                      ? t("nothingSelected")
                      : t("categoriesSelected", {
                          count: selectedCategoryIds.length,
                        })}
                  </p>
                </div>
              )}
            </SectionCard>

            <SectionCard
              step="4"
              eyebrow={t("tagsEyebrow")}
              title={t("tagsTitle")}
              hint={t("tagsHint")}
              error={errors.tagIds}
            >
              <TagInput value={selectedTags} onChange={setSelectedTags} />
              <p className="mt-2 text-[11px] text-stone-500">{t("tagsNote")}</p>
            </SectionCard>

            <SectionCard
              step="5"
              eyebrow={t("choicesEyebrow")}
              title={t("choicesTitle")}
              hint={t("choicesHint")}
              error={errors.options}
              action={
                <RefreshButton
                  onClick={() => void reloadPools()}
                  busy={refreshing}
                  disabled={refreshing}
                />
              }
            >
              {(options ?? []).length === 0 ? (
                <PoolHint
                  href="/manager/product-studio/options"
                  label={t("createOption")}
                  text={t("noOptions")}
                />
              ) : (
                <div className="space-y-2">
                  {(options ?? []).map((option) => {
                    const chosen = selectedValues[option.id];
                    const included = chosen !== undefined;

                    return (
                      <div
                        key={option.id}
                        className="rounded-xl border border-stone-200 bg-white p-3"
                      >
                        <label className="flex cursor-pointer items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={included}
                            onChange={() => toggleOption(option)}
                            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-rose-500"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-stone-800">
                              {option.name}
                              <span className="text-[10px] font-normal text-stone-400">
                                {t("valueCount", {
                                  count: option.valueCount,
                                })}
                              </span>
                            </span>
                            <span className="mt-0.5 block text-[11px] text-stone-500">
                              {option.description || t("noDescription")}
                            </span>
                          </span>
                          {included && (
                            <span className="shrink-0 rounded-full border border-rose-200/70 bg-rose-50/60 px-2 py-0.5 text-[10px] font-medium text-rose-600">
                              {t("picked", { count: chosen.length })}
                            </span>
                          )}
                        </label>

                        {included && (
                          <div className="mt-2 flex flex-wrap gap-1.5 border-t border-dashed border-stone-100 pt-2">
                            {option.values.length === 0 ? (
                              <p className="text-[11px] text-amber-700">
                                {t("optionNoValues")}
                              </p>
                            ) : (
                              option.values.map((value) => {
                                const active = chosen.includes(value.id);
                                return (
                                  <button
                                    key={value.id}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() =>
                                      toggleValue(option.id, value.id)
                                    }
                                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                      active
                                        ? "border-rose-300 bg-rose-50 text-rose-700"
                                        : "border-stone-200 bg-white text-stone-600 hover:border-rose-200 hover:text-stone-900"
                                    }`}
                                  >
                                    {active && <Check className="h-3 w-3" />}
                                    {value.value}
                                  </button>
                                );
                              })
                            )}
                          </div>
                        )}
                        {included && (
                          <div className="mt-2 space-y-2 border-t border-dashed border-stone-100 pt-2">
                            <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-stone-50/70 px-2.5 py-2">
                              <input
                                type="checkbox"
                                checked={tracksStock[option.id] ?? true}
                                onChange={(e) =>
                                  setTracksStock((prev) => ({
                                    ...prev,
                                    [option.id]: e.target.checked,
                                  }))
                                }
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-rose-500"
                              />
                              <span className="min-w-0">
                                <span className="text-[11px] font-semibold text-stone-700">
                                  {t("tracksStockTitle")}
                                </span>
                                <span className="mt-0.5 block text-[10px] leading-relaxed text-stone-500">
                                  {t("tracksStockHint")}
                                </span>
                              </span>
                            </label>

                            {tracksStock[option.id] === false ? (
                              <p className="rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-[10px] leading-relaxed text-stone-500">
                                {t("tracksStockOff")}
                              </p>
                            ) : (
                              chosen.length > 0 && (
                                <div className="rounded-lg border border-stone-200 bg-white p-2.5">
                                  <p className="text-[10px] leading-relaxed text-stone-500">
                                    {t("stockPerValueHint")}
                                  </p>
                                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                                    {chosen.map((valueId) => {
                                      const value = option.values.find(
                                        (item) => item.id === valueId,
                                      );
                                      if (!value) return null;
                                      return (
                                        <label
                                          key={valueId}
                                          className="block min-w-0"
                                        >
                                          <span className="block truncate text-[10px] font-medium text-stone-500">
                                            {value.value}
                                          </span>
                                          <TextInput
                                            type="number"
                                            min={0}
                                            value={valueStock[valueId] ?? ""}
                                            onChange={(e) =>
                                              setValueStock((prev) => ({
                                                ...prev,
                                                [valueId]: e.target.value,
                                              }))
                                            }
                                            placeholder={t("stockNone")}
                                            className="mt-1"
                                          />
                                        </label>
                                      );
                                    })}
                                  </div>
                                </div>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {removedChoices.length > 0 && (
                    <p className="pt-1 text-[11px] font-medium text-rose-600">
                      {t("removedWarning", {
                        count: removedChoices.length,
                        list: removedChoices.join(", "),
                      })}
                    </p>
                  )}
                </div>
              )}
            </SectionCard>

            <SectionCard
              step="6"
              eyebrow={t("moneyEyebrow")}
              title={t("moneyTitle")}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  label={t("deliveryLabel")}
                  error={errors.deliveryCharges}
                  hint={t("deliveryHint")}
                >
                  <TextInput
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.deliveryCharges}
                    onChange={(e) =>
                      setField("deliveryCharges", e.target.value)
                    }
                    className="tabular-nums"
                  />
                </Field>

                <Field
                  label={t("processingLabel")}
                  error={errors.processingTime}
                  hint={t("processingHint")}
                >
                  <TextInput
                    value={form.processingTime}
                    onChange={(e) => setField("processingTime", e.target.value)}
                    placeholder={t("processingPlaceholder")}
                    maxLength={100}
                  />
                </Field>

                <div className="sm:col-span-2">
                  <div className="mb-1 flex items-center gap-1.5">
                    <label
                      htmlFor="product-status"
                      className="text-xs font-semibold tracking-wider text-stone-700 uppercase"
                    >
                      {t("statusLabel")}
                    </label>
                    <Hint text={t("statusHint")} />
                  </div>
                  <select
                    id="product-status"
                    value={form.status}
                    onChange={(e) =>
                      setField("status", e.target.value as FormState["status"])
                    }
                    className={`${inputClass(Boolean(errors.status))} cursor-pointer`}
                  >
                    <option value="active">{t("statusActive")}</option>
                    <option value="inactive">{t("statusInactive")}</option>
                  </select>
                </div>
              </div>
            </SectionCard>

            <SectionCard
              step="7"
              eyebrow={t("dimEyebrow")}
              title={t("dimTitle")}
              hint={t("dimHint")}
              error={errors.dimensionUnit}
            >
              <DimensionFields value={dimensions} onChange={setDimensions} />
            </SectionCard>

            <SectionCard
              step="8"
              eyebrow={t("readEyebrow")}
              title={t("readTitle")}
              hint={t("readHint")}
            >
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <p className="mb-1.5 text-xs font-semibold tracking-wider text-stone-700 uppercase">
                    {t("features")}
                  </p>
                  <ListEditor
                    items={features}
                    onChange={setFeatures}
                    placeholder={t("featuresPlaceholder")}
                    addLabel={t("featuresAdd")}
                    emptyLabel={t("featuresEmpty")}
                  />
                </div>

                <div>
                  <p className="mb-1.5 text-xs font-semibold tracking-wider text-stone-700 uppercase">
                    {t("care")}
                  </p>
                  <ListEditor
                    items={careInstructions}
                    onChange={setCareInstructions}
                    placeholder={t("carePlaceholder")}
                    addLabel={t("careAdd")}
                    emptyLabel={t("careEmpty")}
                  />
                </div>
              </div>
            </SectionCard>

            <SectionCard
              step="9"
              eyebrow={t("showEyebrow")}
              title={t("showTitle")}
              hint={t("showHint")}
            >
              <div className="space-y-2">
                <CheckboxRow
                  checked={form.isFeatured}
                  onChange={(checked) => setField("isFeatured", checked)}
                  label={t("featuredLabel")}
                  hint={t("featuredHint")}
                  description={t("featuredDesc")}
                />
                <CheckboxRow
                  checked={form.mainShowcase}
                  onChange={(checked) => setField("mainShowcase", checked)}
                  label={t("showcaseLabel")}
                  hint={t("showcaseHint")}
                  description={t("showcaseDesc")}
                />
              </div>
            </SectionCard>

            {formError && (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-200/70 bg-rose-50 px-4 py-3 text-xs text-rose-700 sm:rounded-3xl">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="sticky bottom-4 z-20 rounded-2xl border border-white/70 bg-white/95 px-3 py-3 shadow-lg shadow-rose-100/60 sm:rounded-3xl sm:px-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-stone-500">
                  {t("summaryCategories", {
                    count: selectedCategoryIds.length,
                  })}{" "}
                  ·{" "}
                  {form.status === "active"
                    ? t("statusActive")
                    : t("statusInactive")}
                </p>

                <div className="flex items-center gap-2">
                  <Link
                    href={`/manager/product-studio/products/${productKey}`}
                    className="cursor-pointer rounded-full border border-stone-200 bg-white px-4 py-1.5 text-xs font-semibold text-stone-600 transition-colors hover:bg-stone-50"
                  >
                    {t("cancel")}
                  </Link>
                  <button
                    type="submit"
                    disabled={!canSubmit}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-stone-900 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50"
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
          </form>
        )}
      </div>

      <DeletionImpactDialog
        open={removeOpen}
        impact={removeImpact}
        loading={impactLoading}
        title={t("removeTitle")}
        description={t("removeStepBody", {
          name: product?.product.name ?? "",
        })}
        confirmLabel={t("removeConfirm")}
        busy={saving}
        error={impactError}
        onConfirm={() => {
          if (pendingSave) {
            void submit({ ...pendingSave, confirmVariantRemoval: true });
          }
        }}
        onClose={() => {
          setRemoveOpen(false);
          setRemoveImpact(null);
          setPendingSave(null);
          setImpactError(null);
        }}
      />

      <ConfirmDialog
        open={disableOpen}
        title={t("disableTitle")}
        description={
          <>
            <span className="font-semibold">{product?.product.name}</span>{" "}
            {t("disableBody")}
          </>
        }
        confirmLabel={t("disableConfirm")}
        loading={saving}
        onConfirm={() => {
          setDisableOpen(false);
          if (pendingSave) void reviewOptions(pendingSave);
        }}
        onClose={() => {
          setDisableOpen(false);
          setPendingSave(null);
        }}
      />
    </PageWrapper>
  );
}

/* ================================================================== */
/*  Building blocks                                                   */
/* ================================================================== */

function CopyButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="cursor-pointer rounded-full border border-rose-200/70 bg-rose-50/60 px-2.5 py-0.5 text-[10px] font-semibold text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {label}
    </button>
  );
}

function SectionCard({
  step,
  eyebrow,
  title,
  hint,
  error,
  action,
  children,
}: {
  step: string;
  eyebrow: string;
  title: string;
  hint?: string;
  error?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-white/60 bg-white/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-stone-200 bg-white text-[11px] font-semibold text-stone-500">
            {step}
          </span>
          <div className="min-w-0">
            <SectionEyebrow>{eyebrow}</SectionEyebrow>
            <h2 className="mt-1 flex flex-wrap items-center gap-1.5 text-base font-semibold text-stone-900">
              {title}
              {hint && <Hint text={hint} />}
            </h2>
          </div>
        </div>
        {action && <div className="mt-3 shrink-0">{action}</div>}
      </header>

      {children}

      {error && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-rose-600">
          <AlertCircle className="h-3.5 w-3.5" />
          {error}
        </p>
      )}
    </section>
  );
}

function ListEditor({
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
  const t = useTranslations("manager.editProduct");
  /* Matches the VARCHAR(255) columns behind features and care instructions. */
  const maxLength = 255;

  const replaceAt = (index: number, value: string) =>
    onChange(items.map((item, i) => (i === index ? value : item)));

  // A new line may only be added once the last one actually says something —
  // otherwise repeated clicks pile up empty inputs.
  const lastItem = items[items.length - 1] ?? "";
  const canAdd = items.length === 0 || lastItem.trim().length > 0;

  return (
    <div className="space-y-2">
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-stone-200 px-3 py-3 text-[11px] leading-relaxed text-stone-500">
          {emptyLabel}
        </p>
      ) : (
        items.map((value, index) => (
          <div key={index} className="flex items-start gap-2">
            <span className="mt-2.5 w-4 shrink-0 text-right text-[11px] font-semibold tabular-nums text-stone-400">
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <TextInput
                value={value}
                onChange={(e) => replaceAt(index, e.target.value)}
                placeholder={placeholder}
                maxLength={maxLength}
              />
              <p
                className={`mt-0.5 text-right text-[10px] tabular-nums ${
                  value.length >= maxLength
                    ? "font-semibold text-rose-500"
                    : "text-stone-400"
                }`}
              >
                {value.length}/{maxLength}
              </p>
            </div>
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
        title={canAdd ? addLabel : t("fillLast")}
        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-500 transition-colors hover:border-rose-200 hover:bg-rose-50/50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-stone-200 disabled:hover:bg-white disabled:hover:text-stone-500"
      >
        <Plus className="h-3 w-3" />
        {addLabel}
      </button>
    </div>
  );
}

function Hint({ text }: { text: string }) {
  const t = useTranslations("manager.editProduct");
  return (
    <span className="group relative inline-flex align-middle">
      <button
        type="button"
        aria-label={t("hintAria")}
        onClick={(e) => e.preventDefault()}
        className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full text-stone-400 transition-colors hover:text-rose-500 focus-visible:text-rose-500 focus-visible:outline-none"
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 w-60 max-w-[80vw] -translate-x-1/2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-[11px] leading-relaxed font-normal text-stone-600 opacity-0 shadow-xl shadow-stone-900/10 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}

function RefreshButton({
  onClick,
  busy,
  disabled,
}: {
  onClick: () => void;
  busy: boolean;
  disabled: boolean;
}) {
  const t = useTranslations("manager.editProduct");
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={t("refreshTitle")}
      aria-label={t("refreshTitle")}
      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium whitespace-nowrap text-stone-500 transition-colors hover:border-rose-200 hover:bg-rose-50/50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {busy ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : (
        <RefreshCw className="h-3 w-3" />
      )}
      {t("refresh")}
    </button>
  );
}

function PoolHint({
  href,
  label,
  text,
}: {
  href: string;
  label: string;
  text: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-stone-200 px-3 py-3 text-[11px] text-stone-500">
      <span>{text}</span>
      <Link
        href={href}
        className="rounded-full border border-rose-200/70 bg-rose-50/60 px-3 py-1 font-semibold text-rose-600 transition-colors hover:border-rose-300"
      >
        {label}
      </Link>
    </div>
  );
}

function CategoryRow({
  kind,
  name,
  childCount = 0,
  checked,
  onToggle,
}: {
  kind: "main" | "sub";
  name: string;
  childCount?: number;
  checked: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("manager.editProduct");
  const isMain = kind === "main";

  return (
    <div className={isMain ? "relative" : "relative pl-6"}>
      {!isMain && (
        <>
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 bottom-0 left-2 border-l border-dashed border-stone-300"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 left-2 h-1/2 w-3 rounded-bl-md border-b border-dashed border-stone-300"
          />
        </>
      )}

      <label
        className={`flex cursor-pointer items-center gap-2 py-1.5 pr-2.5 transition-colors hover:bg-rose-50/50 ${
          isMain ? "pl-2.5" : "pl-2"
        }`}
      >
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-rose-500"
        />

        {isMain && (
          <FolderTree className="h-3.5 w-3.5 shrink-0 text-rose-400" />
        )}

        <span
          className={`min-w-0 flex-1 truncate ${
            isMain
              ? "text-sm font-semibold text-stone-800"
              : "text-[12.5px] font-medium text-stone-600"
          }`}
        >
          {name}
        </span>

        {isMain && childCount > 0 && (
          <span className="shrink-0 text-[10px] font-medium text-stone-400">
            {childCount}
          </span>
        )}

        <span
          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-wider uppercase ${
            isMain
              ? "bg-stone-100 text-stone-500"
              : "bg-white text-stone-400 ring-1 ring-stone-200"
          }`}
        >
          {isMain ? t("main") : t("sub")}
        </span>
      </label>
    </div>
  );
}

function CheckboxRow({
  checked,
  onChange,
  label,
  hint,
  description,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint: string;
  description: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-stone-200 bg-white px-3 py-2.5 transition-colors hover:border-rose-200">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-rose-500"
      />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-sm font-medium text-stone-800">
          {label}
          <Hint text={hint} />
        </span>
        <span className="mt-0.5 block text-[11px] leading-relaxed text-stone-500">
          {description}
        </span>
      </span>
    </label>
  );
}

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
  RefreshCw,
  RotateCcw,
  Sparkles,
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
import TagInput from "../../utils/TagInput";
import type { TagRef } from "../../../../utils/Tags/tag.util";
import { baseProductCreateSchema } from "../../../../utils/zod/product/manager.product.zod";
import {
  clearAddProductDraft,
  isAddProductDraftEmpty,
  pruneCategoryIds,
  pruneSelectedValues,
  readAddProductDraft,
  writeAddProductDraft,
} from "../../../../utils/Product/ProductStudio/productDraft.util";
import type {
  GlobalCategoriesResponse,
  GlobalCategory,
} from "../../../../utils/zod/product/manager.category.zod";
import type {
  GlobalOption,
  GlobalOptionsResponse,
} from "../../../../utils/zod/product/manager.option.zod";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const CATEGORIES_URL = "/api/manager/product-studio/categories";
const OPTIONS_URL = "/api/manager/product-studio/options";
const CREATE_URL = "/api/manager/product-studio";

type FormState = {
  name: string;
  briefDescription: string;
  description: string;
  metaTitle: string;
  metaDescription: string;
  deliveryCharges: string;
  isFeatured: boolean;
  mainShowcase: boolean;
  status: "active" | "inactive";
};

type CreateProductResponse = {
  ok: true;
  message: string;
  product: {
    id: string;
    code: string;
    slug: string;
    name: string;
    status: "active" | "inactive";
    categoryCount: number;
    optionCount: number;
  };
};

const EMPTY_FORM: FormState = {
  name: "",
  briefDescription: "",
  description: "",
  metaTitle: "",
  metaDescription: "",
  deliveryCharges: "0",
  isFeatured: false,
  mainShowcase: false,
  status: "active",
};

/** First issue per top-level field, e.g. `options.0.valueIds` → `options`. */

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function AddProductClient() {
  const t = useTranslations("manager.addProduct");
  const router = useRouter();

  const [categories, setCategories] = useState<GlobalCategory[] | null>(null);
  const [options, setOptions] = useState<GlobalOption[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [dimensions, setDimensions] =
    useState<DimensionFormValue>(emptyDimensions);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<TagRef[]>([]);
  /** optionId → selected value ids */
  const [selectedValues, setSelectedValues] = useState<
    Record<string, string[]>
  >({});

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** `true` once the saved draft has been applied, so it is never overwritten early. */
  const [draftReady, setDraftReady] = useState(false);

  const fetchPools = useCallback(async () => {
    const [categoryRes, optionRes] = await Promise.all([
      axios.get<GlobalCategoriesResponse>(CATEGORIES_URL, {
        withCredentials: true,
      }),
      axios.get<GlobalOptionsResponse>(OPTIONS_URL, { withCredentials: true }),
    ]);

    return {
      categories: categoryRes.data.categories,
      options: optionRes.data.options,
    };
  }, []);

  const reloadPools = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await fetchPools();
      setCategories(data.categories);
      setOptions(data.options);
      /* Saved ids that no longer exist are dropped instead of staying selected. */
      setSelectedCategoryIds((prev) =>
        pruneCategoryIds(prev, data.categories),
      );
      setSelectedValues((prev) => pruneSelectedValues(prev, data.options));
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(
        getAxiosErrorMessage(err, t("refreshFailed")),
      );
    } finally {
      setRefreshing(false);
    }
  }, [fetchPools, t]);

  useEffect(() => {
    let active = true;

    fetchPools()
      .then((data) => {
        if (!active) return;
        setCategories(data.categories);
        setOptions(data.options);
        /* Saved ids that no longer exist are dropped instead of staying selected. */
        setSelectedCategoryIds((prev) =>
          pruneCategoryIds(prev, data.categories),
        );
        setSelectedValues((prev) => pruneSelectedValues(prev, data.options));
      })
      .catch((err: unknown) => {
        if (active) {
          setLoadError(
            getAxiosErrorMessage(err, t("loadError")),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchPools, t]);

  /*
   * Restoring happens one microtask after mount, so the first client render
   * still matches the server HTML. A missing or unreadable draft leaves the
   * form untouched, and saved ids are matched against the pools as they load.
   */
  useEffect(() => {
    let active = true;

    Promise.resolve().then(() => {
      if (!active) return;

      const draft = readAddProductDraft();
      if (draft) {
        setForm(draft.form);
        setDimensions(draft.dimensions);
        setSelectedCategoryIds(draft.categoryIds);
        setSelectedTags(draft.tags);
        setSelectedValues(draft.values);
      }
      setDraftReady(true);
    });

    return () => {
      active = false;
    };
  }, []);

  /* Every edit lands in localStorage, so closing the page loses nothing. */
  useEffect(() => {
    if (!draftReady) return;

    const draft = {
      form,
      dimensions,
      categoryIds: selectedCategoryIds,
      tags: selectedTags,
      values: selectedValues,
    };

    /* A blank form is not worth a stored key at all. */
    if (isAddProductDraftEmpty(draft)) clearAddProductDraft();
    else writeAddProductDraft(draft);
  }, [
    draftReady,
    form,
    dimensions,
    selectedCategoryIds,
    selectedTags,
    selectedValues,
  ]);

  /* ---- derived ---- */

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

  const availableOptions = options ?? [];
  const includedOptions = availableOptions.filter(
    (option) => option.id in selectedValues,
  );

  /**
   * One gate for both product forms: a real name, at least one category and
   * at least one option that still carries a value. The zod schemas stay the
   * source of truth for every other rule - this only stops a click that could
   * never save.
   */
  const canSubmit =
    !saving &&
    !loading &&
    form.name.trim().length >= 2 &&
    selectedCategoryIds.length > 0 &&
    includedOptions.length > 0 &&
    includedOptions.every(
      (option) => (selectedValues[option.id] ?? []).length > 0,
    );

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

  const toggleOption = (option: GlobalOption) => {
    setSelectedValues((prev) => {
      if (option.id in prev) {
        const next = { ...prev };
        delete next[option.id];
        return next;
      }
      // Fallback: the first value of the pool is the default selection.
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
          ? current.filter((v) => v !== valueId)
          : [...current, valueId],
      };
    });
  };

  /** Wipes every field and the saved draft, so the page starts over. */
  const resetForm = () => {
    setForm(EMPTY_FORM);
    setDimensions(emptyDimensions);
    setSelectedCategoryIds([]);
    setSelectedTags([]);
    setSelectedValues({});
    setErrors({});
    setFormError(null);
    clearAddProductDraft();
    toast.success(t("cleared"));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const payload = {
      name: form.name.trim(),
      briefDescription: form.briefDescription.trim(),
      description: form.description.trim(),
      metaTitle: form.metaTitle.trim(),
      metaDescription: form.metaDescription.trim(),
      deliveryCharges: Number(form.deliveryCharges || 0),
      isFeatured: form.isFeatured,
      mainShowcase: form.mainShowcase,
      status: form.status,
      categoryIds: selectedCategoryIds,
      tagIds: selectedTags.map((tag) => tag.id),
      length: dimensions.length,
      width: dimensions.width,
      height: dimensions.height,
      dimensionUnit: dimensions.unit,
      options: Object.entries(selectedValues).map(([optionId, valueIds]) => ({
        optionId,
        valueIds,
      })),
    };

    const parsed = baseProductCreateSchema.safeParse(payload);
    if (!parsed.success) {
      const mapped = topLevelErrors(parsed.error.issues);
      setErrors(mapped);
      const first = Object.values(mapped)[0] ?? t("checkForm");
      setFormError(first);
      toast.error(first);
      return;
    }

    setSaving(true);
    setErrors({});

    try {
      const res = await axios.post<CreateProductResponse>(
        CREATE_URL,
        parsed.data,
        { withCredentials: true },
      );
      const created = res.data.product;
      /* The draft's job ends here — the next Add a product starts blank. */
      clearAddProductDraft();
      toast.success(t("created"));
      router.push(
        created?.code || created?.id
          ? `/manager/product-studio/products/${created.code || created.id}`
          : "/manager/product-studio/products",
      );
    } catch (err) {
      const details = axios.isAxiosError(err)
        ? (err.response?.data?.details as Record<string, string[]> | undefined)
        : undefined;

      const mapped = details
        ? Object.fromEntries(
            Object.entries(details).map(([key, messages]) => [
              key,
              messages?.[0] ?? t("invalidValue"),
            ]),
          )
        : {};

      setErrors(mapped);
      const message = getAxiosErrorMessage(err, t("createFailed"));
      setFormError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  /* ---- render ---- */

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <SectionEyebrow href="/manager/product-studio">
          {t("eyebrow")}
        </SectionEyebrow>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
            {t("title")}
          </h1>
          <button
            type="button"
            onClick={resetForm}
            disabled={saving}
            className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-stone-200 dark:border-stone-700 bg-white/70 dark:bg-stone-900/70 px-3 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 backdrop-blur-sm transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t("reset")}
          </button>
        </div>
        <SectionDivider className="my-6" size={11} />

        {loading && !categories && (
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
            onRetry={() => window.location.reload()}
          />
        )}

        {!loading && !loadError && (
          <form onSubmit={handleSubmit} noValidate className="space-y-3">
            <BaseNotice />

            <PoolWarnings
              categories={categories ?? []}
              options={availableOptions}
            />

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
                  onClick={reloadPools}
                  busy={refreshing}
                  disabled={loading || refreshing}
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
                        className={`overflow-hidden rounded-xl border bg-white dark:bg-stone-900 transition-colors ${
                          selectedCategoryIds.includes(root.id)
                            ? "border-rose-200 dark:border-rose-500/30"
                            : "border-stone-200 dark:border-stone-700"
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
                          <div className="border-t border-dashed border-stone-200 dark:border-stone-700 bg-stone-50/50 dark:bg-stone-800/50 py-1 pr-2">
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

                  <p className="pt-1 text-[11px] text-stone-500 dark:text-stone-400">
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
              <p className="mt-2 text-[11px] text-stone-500 dark:text-stone-400">
                {t("tagsNote")}
              </p>
            </SectionCard>

            <SectionCard
              step="5"
              eyebrow={t("choicesEyebrow")}
              title={t("choicesTitle")}
              hint={t("choicesHint")}
              error={errors.options}
              action={
                <RefreshButton
                  onClick={reloadPools}
                  busy={refreshing}
                  disabled={loading || refreshing}
                />
              }
            >
              {availableOptions.length === 0 ? (
                <PoolHint
                  href="/manager/product-studio/options"
                  label={t("createOption")}
                  text={t("noOptions")}
                />
              ) : (
                <div className="space-y-2">
                  {availableOptions.map((option) => {
                    const chosen = selectedValues[option.id];
                    const included = chosen !== undefined;

                    return (
                      <div
                        key={option.id}
                        className="rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-3"
                      >
                        <label className="flex cursor-pointer items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={included}
                            onChange={() => toggleOption(option)}
                            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-rose-500"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-stone-800 dark:text-stone-100">
                              {option.name}
                              <span className="text-[10px] font-normal text-stone-400 dark:text-stone-500">
                                {t("valueCount", {
                                  count: option.valueCount,
                                })}
                              </span>
                            </span>
                            <span className="mt-0.5 block text-[11px] text-stone-500 dark:text-stone-400">
                              {option.description || t("noDescription")}
                            </span>
                          </span>
                          {included && (
                            <span className="shrink-0 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-600 dark:text-rose-400">
                              {t("picked", { count: chosen.length })}
                            </span>
                          )}
                        </label>

                        {included && (
                          <div className="mt-2 flex flex-wrap gap-1.5 border-t border-dashed border-stone-100 dark:border-stone-800 pt-2">
                            {option.values.length === 0 ? (
                              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                                {t("optionNoValues")}
                              </p>
                            ) : (
                              option.values.map((value) => (
                                <SelectChip
                                  key={value.id}
                                  selected={chosen.includes(value.id)}
                                  onClick={() =>
                                    toggleValue(option.id, value.id)
                                  }
                                >
                                  {value.value}
                                </SelectChip>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <p className="pt-1 text-[11px] text-stone-500 dark:text-stone-400">
                    {includedOptions.length === 0
                      ? t("noOptionSelected")
                      : t("optionsSelected", {
                          count: includedOptions.length,
                        })}
                  </p>
                </div>
              )}
            </SectionCard>

            <SectionCard
              step="6"
              eyebrow={t("dimEyebrow")}
              title={t("dimTitle")}
              hint={t("dimHint")}
              error={errors.dimensionUnit}
            >
              <DimensionFields
                value={dimensions}
                onChange={setDimensions}
              />
            </SectionCard>

            <SectionCard
              step="7"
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

                <div>
                  <div className="mb-1 flex items-center gap-1.5">
                    <label
                      htmlFor="product-status"
                      className="text-xs font-semibold tracking-wider text-stone-700 dark:text-stone-200 uppercase"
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
                    className={`${inputClass(false)} cursor-pointer`}
                  >
                    <option value="active">{t("statusActive")}</option>
                    <option value="inactive">{t("statusInactive")}</option>
                  </select>
                  <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                    {t("statusNote")}
                  </p>
                </div>
              </div>
            </SectionCard>

            <SectionCard
              step="8"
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
              <div className="flex items-start gap-2 rounded-2xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300 sm:rounded-3xl">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="sticky bottom-4 z-20 rounded-2xl border border-white/70 dark:border-stone-700/70 bg-white/95 dark:bg-stone-900/95 px-3 py-3 shadow-lg shadow-rose-100/60 dark:shadow-black/40 sm:rounded-3xl sm:px-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  {t("summaryCategories", {
                    count: selectedCategoryIds.length,
                  })}{" "}
                  · {t("summaryOptions", { count: includedOptions.length })} ·{" "}
                  {t("summaryTags", { count: selectedTags.length })} ·{" "}
                  {form.status === "active"
                    ? t("statusActive")
                    : t("statusInactive")}
                </p>

                <div className="flex items-center gap-2">
                  <Link
                    href="/manager/product-studio"
                    className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60"
                  >
                    {t("cancel")}
                  </Link>
                  <button
                    type="submit"
                    disabled={!canSubmit}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-stone-900 dark:bg-stone-700 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-stone-800 dark:hover:bg-stone-600 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    {t("create")}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}
      </div>
    </PageWrapper>
  );
}

/* ================================================================== */
/*  Notice / warnings                                                 */
/* ================================================================== */

function BaseNotice() {
  const t = useTranslations("manager.addProduct");
  return (
    <div className="rounded-2xl border border-amber-200/70 dark:border-amber-500/30 bg-amber-50/80 dark:bg-amber-500/10 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-amber-200 dark:border-amber-500/30 bg-white dark:bg-stone-900 text-amber-600 dark:text-amber-400">
          <Sparkles className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            {t("noticeTitle")}
          </h2>
          <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
            <li>{t("notice1")}</li>
            <li>{t("notice2")}</li>
            <li>{t("notice3")}</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

function PoolWarnings({
  categories,
  options,
}: {
  categories: GlobalCategory[];
  options: GlobalOption[];
}) {
  const t = useTranslations("manager.addProduct");
  const missing: { href: string; label: string; text: string }[] = [];

  if (categories.length === 0) {
    missing.push({
      href: "/manager/product-studio/categories",
      label: t("missingCategoryLabel"),
      text: t("missingCategoryText"),
    });
  }
  if (options.length === 0) {
    missing.push({
      href: "/manager/product-studio/options",
      label: t("missingOptionLabel"),
      text: t("missingOptionText"),
    });
  }

  if (missing.length === 0) return null;

  return (
    <div className="space-y-2">
      {missing.map((item) => (
        <div
          key={item.href}
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300 backdrop-blur-sm sm:rounded-3xl"
        >
          <span className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {item.text}
          </span>
          <Link
            href={item.href}
            className="shrink-0 rounded-full border border-rose-300 dark:border-rose-500/40 bg-white dark:bg-stone-900 px-3 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 transition-colors hover:bg-rose-100 dark:hover:bg-rose-500/15"
          >
            {item.label}
          </Link>
        </div>
      ))}
    </div>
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
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-stone-200 dark:border-stone-700 px-3 py-3 text-[11px] text-stone-500 dark:text-stone-400">
      <span>{text}</span>
      <Link
        href={href}
        className="rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-3 py-1 font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40"
      >
        {label}
      </Link>
    </div>
  );
}

/* ================================================================== */
/*  Building blocks                                                   */
/* ================================================================== */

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
    <section className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-[11px] font-semibold text-stone-500 dark:text-stone-400">
            {step}
          </span>
          <div className="min-w-0">
            <SectionEyebrow>{eyebrow}</SectionEyebrow>
            <h2 className="mt-1 flex flex-wrap items-center gap-1.5 text-base font-semibold text-stone-900 dark:text-stone-100">
              {title}
              {hint && <Hint text={hint} />}
            </h2>
          </div>
        </div>
        {action && <div className="mt-3 shrink-0">{action}</div>}
      </header>

      {children}

      {error && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
          <AlertCircle className="h-3.5 w-3.5" />
          {error}
        </p>
      )}
    </section>
  );
}

/**
 * Hover/focus tooltip with a floating chip. CSS-only so it works with
 * hover, keyboard focus and a tap on touch screens.
 */
function Hint({ text }: { text: string }) {
  const t = useTranslations("manager.addProduct");
  return (
    <span className="group relative inline-flex align-middle">
      <button
        type="button"
        aria-label={t("hintAria")}
        onClick={(e) => e.preventDefault()}
        className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full text-stone-400 dark:text-stone-500 transition-colors hover:text-rose-500 dark:hover:text-rose-400 focus-visible:text-rose-500 dark:focus-visible:text-rose-400 focus-visible:outline-none"
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 w-60 max-w-[80vw] -translate-x-1/2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2 text-[11px] leading-relaxed font-normal text-stone-600 dark:text-stone-300 opacity-0 shadow-xl shadow-stone-900/10 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}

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
      className="cursor-pointer rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {label}
    </button>
  );
}

/**
 * One row of the category tree. Main categories carry the folder icon and
 * bold text; sub categories hang off a dashed rail with an elbow connector,
 * so the two levels are obvious at a glance.
 */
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
  const t = useTranslations("manager.addProduct");
  const isMain = kind === "main";

  return (
    <div className={isMain ? "relative" : "relative pl-6"}>
      {!isMain && (
        <>
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 bottom-0 left-2 border-l border-dashed border-stone-300 dark:border-stone-600"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 left-2 h-1/2 w-3 rounded-bl-md border-b border-dashed border-stone-300 dark:border-stone-600"
          />
        </>
      )}

      <label
        className={`flex cursor-pointer items-center gap-2 py-1.5 pr-2.5 transition-colors hover:bg-rose-50/50 dark:hover:bg-rose-500/10 ${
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
              ? "text-sm font-semibold text-stone-800 dark:text-stone-100"
              : "text-[12.5px] font-medium text-stone-600 dark:text-stone-300"
          }`}
        >
          {name}
        </span>

        {isMain && childCount > 0 && (
          <span className="shrink-0 text-[10px] font-medium text-stone-400 dark:text-stone-500">
            {childCount}
          </span>
        )}

        <span
          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-wider uppercase ${
            isMain
              ? "bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400"
              : "bg-white dark:bg-stone-900 text-stone-400 dark:text-stone-500 ring-1 ring-stone-200 dark:ring-stone-700"
          }`}
        >
          {isMain ? t("main") : t("sub")}
        </span>
      </label>
    </div>
  );
}

/**
 * Small chip-style refresh control for a section header — matches the
 * muted, bordered chips used elsewhere in the studio.
 */
function RefreshButton({
  onClick,
  busy,
  disabled,
}: {
  onClick: () => void;
  busy: boolean;
  disabled: boolean;
}) {
  const t = useTranslations("manager.addProduct");
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={t("refreshTitle")}
      aria-label={t("refreshTitle")}
      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2.5 py-1 text-[11px] font-medium whitespace-nowrap text-stone-500 dark:text-stone-400 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50/50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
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

function SelectChip({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
        selected
          ? "border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
          : "border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 hover:border-rose-200 dark:hover:border-rose-500/30 hover:text-stone-900 dark:hover:text-stone-100"
      }`}
    >
      {selected && <Check className="h-3 w-3" />}
      {children}
    </button>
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
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2.5 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-rose-500"
      />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-sm font-medium text-stone-800 dark:text-stone-100">
          {label}
          <Hint text={hint} />
        </span>
        <span className="mt-0.5 block text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
          {description}
        </span>
      </span>
    </label>
  );
}

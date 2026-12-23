"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  AlertCircle,
  Check,
  FolderPlus,
  FolderTree,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";

import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import PageWrapper from "../../utils/PageWrapper";
import ErrorState from "../../utils/ErrorState";
import { fieldErrors } from "../../utils/Form/formErrors";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import Field from "../../utils/Form/Field";
import TextInput from "../../utils/Form/TextInput";
import { inputClass } from "../../utils/Form/fieldStyles";
import CustomLoader from "../../CustomLoader";
import type {
  GlobalCategoriesResponse,
  GlobalCategory,
} from "../../../../utils/zod/product/manager.category.zod";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const BASE = "/api/manager/product-studio/categories";

type ModalState =
  | { mode: "create"; parentId: string | null }
  | { mode: "edit"; category: GlobalCategory };

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/*  Main                                                               */
/* ------------------------------------------------------------------ */

export default function GlobalCategoriesClient() {
  const t = useTranslations("manager.categories");
  const [data, setData] = useState<GlobalCategoriesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modal, setModal] = useState<ModalState | null>(null);
  const [toDelete, setToDelete] = useState<GlobalCategory | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchCategories = useCallback(async () => {
    const res = await axios.get<GlobalCategoriesResponse>(BASE, {
      withCredentials: true,
    });
    return res.data;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchCategories());
    } catch (e) {
      setError(getAxiosErrorMessage(e, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [fetchCategories, t]);

  /* ---- initial load — state updates only after the request settles ---- */
  useEffect(() => {
    let active = true;

    fetchCategories()
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e: unknown) => {
        if (active)
          setError(getAxiosErrorMessage(e, t("loadFailed")));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchCategories, t]);

  const categories = useMemo(() => data?.categories ?? [], [data]);

  const roots = useMemo(
    () => categories.filter((c) => c.parentId === null),
    [categories],
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, GlobalCategory[]>();
    for (const c of categories) {
      if (!c.parentId) continue;
      const list = map.get(c.parentId) ?? [];
      list.push(c);
      map.set(c.parentId, list);
    }
    return map;
  }, [categories]);

  const orphanSubs = useMemo(
    () =>
      categories.filter(
        (c) => c.parentId !== null && !roots.some((r) => r.id === c.parentId),
      ),
    [categories, roots],
  );

  /* ---- create / update ---- */
  const submit = useCallback(
    async (values: {
      id?: string;
      name: string;
      slug: string;
      parentId: string | null;
    }): Promise<boolean> => {
      if (values.id) {
        await axios.put(
          BASE,
          {
            id: values.id,
            name: values.name,
            slug: values.slug,
            parentId: values.parentId,
          },
          { withCredentials: true },
        );
        toast.success(t("updated"));
      } else {
        await axios.post(
          BASE,
          { name: values.name, slug: values.slug, parentId: values.parentId },
          { withCredentials: true },
        );
        toast.success(values.parentId ? t("subCreated") : t("created"));
      }
      await load();
      return true;
    },
    [load, t],
  );

  /* ---- delete ---- */
  const confirmDelete = useCallback(async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await axios.delete(`${BASE}?id=${encodeURIComponent(toDelete.id)}`, {
        withCredentials: true,
      });
      toast.success(t("deleted"));
      setToDelete(null);
      await load();
    } catch (err) {
      toast.error(getAxiosErrorMessage(err, t("deleteFailed")));
    } finally {
      setDeleting(false);
    }
  }, [toDelete, load, t]);

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <SectionEyebrow href="/manager/product-studio">
          {t("eyebrow")}
        </SectionEyebrow>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
              {t("title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:text-base">
              {t("desc")}
            </p>
          </div>

          <div className="flex items-center gap-2">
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

            <button
              onClick={() => setModal({ mode: "create", parentId: null })}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-stone-900 dark:bg-stone-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-stone-800 dark:hover:bg-stone-600"
            >
              <Plus className="h-3.5 w-3.5" />
              {t("newCategory")}
            </button>
          </div>
        </div>

        <SectionDivider className="my-6" size={11} />

        {loading && !data && (
          <CustomLoader
            fullScreen={false}
            label={t("loading")}
            hint={t("loadingHint")}
          />
        )}

        {error && !loading && (
          <ErrorState
            title={t("errorTitle")}
            message={error}
            onRetry={() => void load()}
          />
        )}

        {data && !error && (
          <div className="space-y-6">
            <StatStrip counts={data.counts} />

            {roots.length === 0 && orphanSubs.length === 0 ? (
              <EmptyState
                onCreate={() => setModal({ mode: "create", parentId: null })}
              />
            ) : (
              <div className="space-y-3">
                <div className="mb-1 flex items-end justify-between gap-3">
                  <div>
                    <SectionEyebrow>{t("yourTree")}</SectionEyebrow>
                    <h2 className="mt-2 text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
                      {t("heading")}
                    </h2>
                  </div>
                  <p className="hidden text-xs text-stone-500 dark:text-stone-400 sm:block">
                    {t("entries", { count: categories.length })}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {roots.map((root) => (
                    <CategoryCard
                      key={root.id}
                      category={root}
                      subcategories={childrenByParent.get(root.id) ?? []}
                      onEdit={(c) => setModal({ mode: "edit", category: c })}
                      onDelete={(c) => setToDelete(c)}
                      onAddSub={(parentId) =>
                        setModal({ mode: "create", parentId })
                      }
                    />
                  ))}
                </div>

                {orphanSubs.length > 0 && (
                  <div className="rounded-2xl border border-amber-200/70 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300 backdrop-blur-sm sm:rounded-3xl">
                    <p className="font-semibold">
                      {t("orphanTitle", { count: orphanSubs.length })}
                    </p>
                    <ul className="mt-2 space-y-1">
                      {orphanSubs.map((c) => (
                        <li key={c.id} className="flex items-center gap-2">
                          <span className="font-mono text-[11px]">
                            {c.slug}
                          </span>
                          <button
                            onClick={() =>
                              setModal({ mode: "edit", category: c })
                            }
                            className="cursor-pointer font-semibold underline decoration-amber-400 underline-offset-2"
                          >
                            {t("fixParent")}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {modal && (
        <CategoryModal
          state={modal}
          roots={roots.filter(
            (r) =>
              !(
                modal.mode === "edit" &&
                (r.id === modal.category.id ||
                  modal.category.subcategoryCount > 0)
              ),
          )}
          onClose={() => setModal(null)}
          onSubmit={submit}
        />
      )}

      {toDelete && (
        <ConfirmDelete
          category={toDelete}
          busy={deleting}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void confirmDelete()}
        />
      )}
    </PageWrapper>
  );
}

/* ================================================================== */
/*  Stat strip                                                        */
/* ================================================================== */

function StatStrip({ counts }: { counts: GlobalCategoriesResponse["counts"] }) {
  const t = useTranslations("manager.categories");
  const items = [
    {
      label: t("statCategories"),
      value: counts.total,
      hint: t("statCategoriesHint", { main: counts.root, sub: counts.sub }),
      icon: <FolderTree className="h-3.5 w-3.5" />,
    },
    {
      label: t("statSub"),
      value: counts.sub,
      hint: t("statSubHint"),
      icon: <FolderPlus className="h-3.5 w-3.5" />,
    },
    {
      label: t("statAssigned"),
      value: counts.productsAssigned,
      hint: t("statAssignedHint"),
      icon: <Package className="h-3.5 w-3.5" />,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {items.map((it) => (
        <div
          key={it.label}
          className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-3 py-3 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl sm:px-4 sm:py-3.5"
        >
          <div className="flex items-center gap-1.5">
            <span className="text-stone-900 dark:text-stone-100">{it.icon}</span>
            <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-rose-500/80 dark:text-rose-400/80">
              {it.label}
            </p>
          </div>
          <p className="mt-1.5 truncate text-base font-semibold tabular-nums text-stone-900 dark:text-stone-100 sm:text-lg">
            {it.value.toLocaleString("en-IN")}
          </p>
          <p className="mt-0.5 truncate text-[10px] text-stone-400 dark:text-stone-500">
            {it.hint}
          </p>
        </div>
      ))}
    </div>
  );
}

/* ================================================================== */
/*  Category card (root + its sub categories)                         */
/* ================================================================== */

function CategoryCard({
  category,
  subcategories,
  onEdit,
  onDelete,
  onAddSub,
}: {
  category: GlobalCategory;
  subcategories: GlobalCategory[];
  onEdit: (c: GlobalCategory) => void;
  onDelete: (c: GlobalCategory) => void;
  onAddSub: (parentId: string) => void;
}) {
  const t = useTranslations("manager.categories");
  return (
    <div className="flex flex-col rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm transition-all hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100">
            <FolderTree className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
              {category.name}
            </h3>
            <p className="truncate font-mono text-[10px] text-stone-400 dark:text-stone-500">
              /{category.slug}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            label={t("editCategory")}
            onClick={() => onEdit(category)}
            icon={<Pencil className="h-3.5 w-3.5" />}
          />
          <IconButton
            label={t("deleteCategory")}
            onClick={() => onDelete(category)}
            icon={<Trash2 className="h-3.5 w-3.5" />}
            danger
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Chip>{t("subCount", { count: category.subcategoryCount })}</Chip>
        <Chip>{t("productCount", { count: category.productCount })}</Chip>
      </div>

      <div className="mt-4 flex-1 space-y-1.5">
        {subcategories.length === 0 ? (
          <p className="rounded-xl border border-dashed border-stone-200 dark:border-stone-700 px-3 py-2.5 text-[11px] text-stone-400 dark:text-stone-500">
            {t("noSubs")}
          </p>
        ) : (
          subcategories.map((sub) => (
            <div
              key={sub.id}
              className="group flex items-center justify-between gap-2 rounded-xl border border-stone-100 dark:border-stone-800 bg-white dark:bg-stone-900 px-3 py-2 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30"
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-stone-800 dark:text-stone-100">
                  {sub.name}
                </p>
                <p className="truncate font-mono text-[10px] text-stone-400 dark:text-stone-500">
                  /{sub.slug} · {t("productCount", { count: sub.productCount })}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1 opacity-60 transition-opacity group-hover:opacity-100">
                <IconButton
                  label={t("editSub")}
                  onClick={() => onEdit(sub)}
                  icon={<Pencil className="h-3 w-3" />}
                />
                <IconButton
                  label={t("deleteSub")}
                  onClick={() => onDelete(sub)}
                  icon={<Trash2 className="h-3 w-3" />}
                  danger
                />
              </div>
            </div>
          ))
        )}
      </div>

      <button
        onClick={() => onAddSub(category.id)}
        className="mt-3 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
      >
        <Plus className="h-3 w-3" />
        {t("addSub")}
      </button>
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-600 dark:text-rose-400">
      {children}
    </span>
  );
}

function IconButton({
  label,
  onClick,
  icon,
  danger = false,
}: {
  label: string;
  onClick: () => void;
  icon: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border bg-white dark:bg-stone-900 transition-colors ${
        danger
          ? "border-stone-200 dark:border-stone-700 text-stone-500 dark:text-stone-400 hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
          : "border-stone-200 dark:border-stone-700 text-stone-500 dark:text-stone-400 hover:border-stone-300 dark:hover:border-stone-600 hover:bg-stone-50 dark:hover:bg-stone-800/60 hover:text-stone-900 dark:hover:text-stone-100"
      }`}
    >
      {icon}
    </button>
  );
}

/* ================================================================== */
/*  Create / edit modal                                               */
/* ================================================================== */

function CategoryModal({
  state,
  roots,
  onClose,
  onSubmit,
}: {
  state: ModalState;
  roots: GlobalCategory[];
  onClose: () => void;
  onSubmit: (values: {
    id?: string;
    name: string;
    slug: string;
    parentId: string | null;
  }) => Promise<boolean>;
}) {
  const t = useTranslations("manager.categories");
  const editing = state.mode === "edit" ? state.category : null;

  const [name, setName] = useState(editing?.name ?? "");
  const [slug, setSlug] = useState(editing?.slug ?? "");
  const [parentId, setParentId] = useState<string>(
    editing?.parentId ??
      (state.mode === "create" ? (state.parentId ?? "") : ""),
  );

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  const parentLocked = Boolean(editing && editing.subcategoryCount > 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});

    try {
      const ok = await onSubmit({
        id: editing?.id,
        name: name.trim(),
        slug: slug.trim(),
        parentId: parentId || null,
      });
      if (ok) onClose();
    } catch (err) {
      const details = fieldErrors(err);
      setErrors(details);
      const first = Object.values(details).flat()[0];
      setFormError(
        first ?? getAxiosErrorMessage(err, t("saveFailed")),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Overlay onClose={saving ? undefined : onClose}>
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg overflow-hidden rounded-2xl bg-white dark:bg-stone-900 shadow-2xl shadow-stone-900/20 sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-stone-100 dark:border-stone-800 px-5 py-4">
          <div>
            <SectionEyebrow>
              {editing
                ? editing.parentId
                  ? t("eyebrowSub")
                  : t("eyebrowMain")
                : state.mode === "create" && state.parentId
                  ? t("eyebrowNewSub")
                  : t("eyebrowNew")}
            </SectionEyebrow>
            <h2 className="mt-1.5 text-lg font-semibold tracking-tight text-stone-900 dark:text-stone-100">
              {editing ? t("editTitle") : t("createTitle")}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label={t("close")}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-stone-200 dark:border-stone-700 text-stone-500 dark:text-stone-400 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60 disabled:cursor-not-allowed"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <Field
            label={t("nameLabel")}
            required
            error={errors.name?.[0]}
            hint={t("nameHint")}
          >
            <TextInput
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Crochet Bouquets"
              maxLength={100}
              autoFocus
            />
          </Field>

          <Field
            label={t("slugLabel")}
            error={errors.slug?.[0]}
            hint={t("slugHint")}
          >
            <TextInput
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="crochet-bouquets"
              maxLength={120}
              className="font-mono"
            />
          </Field>

          <div>
            <label
              htmlFor="category-parent"
              className="mb-1 block text-xs font-semibold tracking-wider text-stone-700 dark:text-stone-200 uppercase"
            >
              {t("parentLabel")}
            </label>
            <select
              id="category-parent"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              disabled={parentLocked}
              className={`${inputClass(false)} cursor-pointer disabled:cursor-not-allowed`}
            >
              <option value="">{t("parentNone")}</option>
              {roots.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
              {parentLocked ? t("parentLockedHint") : t("parentHint")}
            </p>
          </div>

          {formError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{formError}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-stone-100 dark:border-stone-800 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60 disabled:cursor-not-allowed"
          >
            {t("cancel")}
          </button>
          <button
            type="submit"
            disabled={saving || name.trim().length < 2}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-stone-900 dark:bg-stone-700 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-stone-800 dark:hover:bg-stone-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            {editing ? t("saveChanges") : t("create")}
          </button>
        </div>
      </form>
    </Overlay>
  );
}

/* ================================================================== */
/*  Delete confirmation                                               */
/* ================================================================== */

function ConfirmDelete({
  category,
  busy,
  onCancel,
  onConfirm,
}: {
  category: GlobalCategory;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  /**
   * Products using the category, or any sub category under it, block the
   * delete — the same rule the API applies. Sub categories are never deleted
   * with their parent, so the manager must move or delete them first.
   */
  const t = useTranslations("manager.categories");
  const blocked = category.productCount > 0 || category.subcategoryCount > 0;

  return (
    <Overlay onClose={busy ? undefined : onCancel}>
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white dark:bg-stone-900 shadow-2xl shadow-stone-900/20 sm:rounded-3xl">
        <div className="px-5 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400">
              <Trash2 className="h-4 w-4" />
            </div>
            <h2 className="min-w-0 text-lg font-semibold tracking-tight text-stone-900 dark:text-stone-100">
              {t("deleteTitle", { name: category.name })}
            </h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-stone-600 dark:text-stone-300">
            {t("deleteBody")}
          </p>

          {(category.subcategoryCount > 0 || blocked) && (
            <div className="mt-3 space-y-1 rounded-xl border border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              {category.subcategoryCount > 0 && (
                <p>
                  {t("deleteChildrenBlocked", {
                    count: category.subcategoryCount,
                  })}
                </p>
              )}
              {category.productCount > 0 && (
                <p>
                  {t("deleteProductsWarning", { count: category.productCount })}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-stone-100 dark:border-stone-800 px-5 py-3.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60 disabled:cursor-not-allowed"
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy || blocked}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            {t("delete")}
          </button>
        </div>
      </div>
    </Overlay>
  );
}

function Overlay({
  children,
  onClose,
}: {
  children: React.ReactNode;
  onClose?: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/80 dark:bg-stone-900/80 px-4 py-8">
      <div
        aria-hidden
        className="absolute inset-0"
        onClick={onClose}
        role="presentation"
      />
      <div className="relative flex w-full max-w-lg justify-center">
        {children}
      </div>
    </div>
  );
}

/* ================================================================== */
/*  Empty / skeleton / error                                          */
/* ================================================================== */

function EmptyState({ onCreate }: { onCreate: () => void }) {
  const t = useTranslations("manager.categories");
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-12 text-center backdrop-blur-sm sm:rounded-3xl">
      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
        <FolderTree className="h-5 w-5" />
      </div>
      <h2 className="mt-3 text-base font-semibold text-stone-900 dark:text-stone-100">
        {t("emptyTitle")}
      </h2>
      <p className="mt-1 max-w-sm text-sm text-stone-600 dark:text-stone-300">
        {t("emptyBody")}
      </p>
      <button
        onClick={onCreate}
        className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-stone-900 dark:bg-stone-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-stone-800 dark:hover:bg-stone-600"
      >
        <Plus className="h-3.5 w-3.5" />
        {t("emptyAction")}
      </button>
    </div>
  );
}

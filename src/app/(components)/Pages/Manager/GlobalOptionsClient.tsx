"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import {
  AlertCircle,
  Check,
  ListChecks,
  Loader2,
  Palette,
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
import CustomLoader from "../../CustomLoader";
import type {
  GlobalOption,
  GlobalOptionsResponse,
  GlobalOptionValue,
} from "../../../../utils/zod/product/manager.option.zod";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const BASE = "/api/manager/product-studio/options";
const VALUES = `${BASE}/values`;

/** One value may be at most 100 characters (matches `optionValueCreateSchema`). */
const VALUE_MAX = 100;

/**
 * Splits whatever was typed into the inline add-value field into separate
 * values, so "Red, Blue, Green" adds three values instead of one. Commas
 * (plain and full-width) and newlines all separate, and blank pieces are
 * dropped.
 */
function parseValueDraft(draft: string): string[] {
  return draft
    .split(/[,，\n]+/)
    .map((value) => value.trim().slice(0, VALUE_MAX))
    .filter((value) => value.length > 0);
}

type OptionModalState =
  | { mode: "create" }
  | { mode: "edit"; option: GlobalOption };

type DeleteTarget =
  | { kind: "option"; option: GlobalOption }
  | { kind: "value"; option: GlobalOption; value: GlobalOptionValue };

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/*  Main                                                               */
/* ------------------------------------------------------------------ */

export default function GlobalOptionsClient() {
  const t = useTranslations("manager.options");
  const [data, setData] = useState<GlobalOptionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [optionModal, setOptionModal] = useState<OptionModalState | null>(null);
  const [valueEdit, setValueEdit] = useState<{
    option: GlobalOption;
    value: GlobalOptionValue;
  } | null>(null);
  const [toDelete, setToDelete] = useState<DeleteTarget | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchOptions = useCallback(async () => {
    const res = await axios.get<GlobalOptionsResponse>(BASE, {
      withCredentials: true,
    });
    return res.data;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchOptions());
    } catch (e) {
      setError(getAxiosErrorMessage(e, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [fetchOptions, t]);

  /* ---- initial load — state updates only after the request settles ---- */
  useEffect(() => {
    let active = true;

    fetchOptions()
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e: unknown) => {
        if (active) setError(getAxiosErrorMessage(e, t("loadFailed")));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchOptions, t]);

  /* ---- option create / update ---- */
  const saveOption = useCallback(
    async (values: {
      id?: string;
      name: string;
      description: string;
    }): Promise<boolean> => {
      if (values.id) {
        await axios.put(BASE, values, { withCredentials: true });
        toast.success(t("optionUpdated"));
      } else {
        await axios.post(
          BASE,
          { name: values.name, description: values.description },
          { withCredentials: true },
        );
        toast.success(t("optionCreated"));
      }
      await load();
      return true;
    },
    [load, t],
  );

  /* ---- value create — one value, or the whole comma list at once ---- */
  const addValues = useCallback(
    async (
      optionId: string,
      values: string[],
    ): Promise<{ added: number; failed: string[] }> => {
      const results = await Promise.allSettled(
        values.map((value) =>
          axios.post(VALUES, { optionId, value }, { withCredentials: true }),
        ),
      );

      const failed = values.filter((_, i) => results[i].status === "rejected");
      const added = values.length - failed.length;

      if (added > 0) {
        toast.success(t("valuesAdded", { count: added }));
        await load();
      }

      return { added, failed };
    },
    [load, t],
  );

  /* ---- value rename ---- */
  const renameValue = useCallback(
    async (id: string, value: string): Promise<boolean> => {
      await axios.put(VALUES, { id, value }, { withCredentials: true });
      toast.success(t("valueUpdated"));
      await load();
      return true;
    },
    [load, t],
  );

  /* ---- delete option or value ---- */
  const confirmDelete = useCallback(async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      if (toDelete.kind === "option") {
        await axios.delete(
          `${BASE}?id=${encodeURIComponent(toDelete.option.id)}`,
          {
            withCredentials: true,
          },
        );
        toast.success(t("optionDeleted"));
      } else {
        await axios.delete(
          `${VALUES}?id=${encodeURIComponent(toDelete.value.id)}`,
          { withCredentials: true },
        );
        toast.success(t("valueDeleted"));
      }
      setToDelete(null);
      await load();
    } catch (err) {
      toast.error(getAxiosErrorMessage(err, t("deleteFailed")));
    } finally {
      setDeleting(false);
    }
  }, [toDelete, load, t]);

  const counts = data?.counts;
  const options = data?.options ?? [];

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
              onClick={() => setOptionModal({ mode: "create" })}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-stone-900 dark:bg-stone-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-stone-800 dark:hover:bg-stone-600"
            >
              <Plus className="h-3.5 w-3.5" />
              {t("newOption")}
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
            {counts && <StatStrip counts={counts} />}

            {options.length === 0 ? (
              <EmptyState onCreate={() => setOptionModal({ mode: "create" })} />
            ) : (
              <div className="space-y-3">
                <div className="mb-1 flex items-end justify-between gap-3">
                  <div>
                    <SectionEyebrow>{t("yourOptions")}</SectionEyebrow>
                    <h2 className="mt-2 text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
                      {t("heading")}
                    </h2>
                  </div>
                  <p className="hidden text-xs text-stone-500 dark:text-stone-400 sm:block">
                    {t("optionCount", { count: options.length })}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {options.map((option) => (
                    <OptionCard
                      key={option.id}
                      option={option}
                      onEdit={() => setOptionModal({ mode: "edit", option })}
                      onDelete={() => setToDelete({ kind: "option", option })}
                      onAddValues={addValues}
                      onEditValue={(value) => setValueEdit({ option, value })}
                      onDeleteValue={(value) =>
                        setToDelete({ kind: "value", option, value })
                      }
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {optionModal && (
        <OptionModal
          state={optionModal}
          onClose={() => setOptionModal(null)}
          onSubmit={saveOption}
        />
      )}

      {valueEdit && (
        <ValueModal
          optionName={valueEdit.option.name}
          value={valueEdit.value}
          onClose={() => setValueEdit(null)}
          onSubmit={renameValue}
        />
      )}

      {toDelete && (
        <ConfirmDelete
          target={toDelete}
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

function StatStrip({ counts }: { counts: GlobalOptionsResponse["counts"] }) {
  const t = useTranslations("manager.options");
  const items = [
    {
      label: t("statOptions"),
      value: counts.options,
      hint: t("statOptionsHint"),
      icon: <ListChecks className="h-3.5 w-3.5" />,
    },
    {
      label: t("statValues"),
      value: counts.values,
      hint: t("statValuesHint"),
      icon: <Palette className="h-3.5 w-3.5" />,
    },
    {
      label: t("statInUse"),
      value: counts.productsUsing,
      hint: t("statInUseHint"),
      icon: <Check className="h-3.5 w-3.5" />,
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
/*  Option card (option + its value chips + inline add)               */
/* ================================================================== */

function OptionCard({
  option,
  onEdit,
  onDelete,
  onAddValues,
  onEditValue,
  onDeleteValue,
}: {
  option: GlobalOption;
  onEdit: () => void;
  onDelete: () => void;
  onAddValues: (
    optionId: string,
    values: string[],
  ) => Promise<{ added: number; failed: string[] }>;
  onEditValue: (value: GlobalOptionValue) => void;
  onDeleteValue: (value: GlobalOptionValue) => void;
}) {
  const t = useTranslations("manager.options");
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();

    /* Everything already in the option, plus what this batch has typed so far. */
    const seen = new Set(
      option.values.map((v) => v.value.trim().toLowerCase()),
    );
    const parsed = parseValueDraft(draft);
    if (parsed.length === 0) return;

    const values = parsed.filter((value) => {
      const key = value.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    if (values.length === 0) {
      setErr(t("dupValues"));
      return;
    }

    setSaving(true);
    setErr(null);
    try {
      const { added, failed } = await onAddValues(option.id, values);

      /* Keep only the values that did not make it, so a retry is just Enter. */
      if (added > 0) setDraft(failed.join(", "));

      if (failed.length > 0) {
        setErr(
          added === 0
            ? t("addFailedAll", { names: failed.join(", ") })
            : t("addFailedPartial", { names: failed.join(", ") }),
        );
      }
    } catch (error) {
      const details = fieldErrors(error);
      setErr(
        Object.values(details).flat()[0] ??
          getAxiosErrorMessage(error, t("addValueFailed")),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm transition-all hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100">
            <ListChecks className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
              {option.name}
            </h3>
            <p className="truncate text-[11px] text-stone-500 dark:text-stone-400">
              {option.description || t("noDescription")}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            label={t("editOption")}
            onClick={onEdit}
            icon={<Pencil className="h-3.5 w-3.5" />}
          />
          <IconButton
            label={t("deleteOption")}
            onClick={onDelete}
            icon={<Trash2 className="h-3.5 w-3.5" />}
            danger
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Chip>{t("valueCount", { count: option.valueCount })}</Chip>
        <Chip>{t("productCount", { count: option.productCount })}</Chip>
      </div>

      <div className="mt-4 flex-1">
        {option.values.length === 0 ? (
          <p className="rounded-xl border border-dashed border-stone-200 dark:border-stone-700 px-3 py-2.5 text-[11px] text-stone-400 dark:text-stone-500">
            {t("noValues")}
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {option.values.map((v) => (
              <span
                key={v.id}
                className="inline-flex items-center gap-0.5 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 py-0.5 pr-0.5 pl-2 text-[11px] text-stone-700 dark:text-stone-200 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30"
              >
                <button
                  type="button"
                  onClick={() => onEditValue(v)}
                  title={t("renameValue")}
                  className="cursor-pointer font-medium hover:text-rose-600 dark:hover:text-rose-400"
                >
                  {v.value}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteValue(v)}
                  aria-label={t("deleteValueAria", { value: v.value })}
                  title={t("deleteValueTitle")}
                  className="inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-full text-stone-400 dark:text-stone-500 transition-colors hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <form onSubmit={submit} className="mt-3 flex items-center gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("addPlaceholder", { name: option.name })}
          maxLength={400}
          disabled={saving}
          className="w-full rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-1.5 text-[11px] text-stone-900 dark:text-stone-100 outline-none transition placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:border-rose-300 dark:focus:border-rose-500/40 focus:ring-2 focus:ring-rose-100 dark:focus:ring-rose-500/20 disabled:cursor-not-allowed disabled:bg-stone-50 dark:disabled:bg-stone-800/60"
        />
        <button
          type="submit"
          disabled={saving || draft.trim().length === 0}
          aria-label={t("addValueAria")}
          className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-stone-900 dark:bg-stone-700 text-white transition-colors hover:bg-stone-800 dark:hover:bg-stone-600 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
        </button>
      </form>

      {err && <p className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400">{err}</p>}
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
/*  Option create / edit modal                                        */
/* ================================================================== */

function OptionModal({
  state,
  onClose,
  onSubmit,
}: {
  state: OptionModalState;
  onClose: () => void;
  onSubmit: (values: {
    id?: string;
    name: string;
    description: string;
  }) => Promise<boolean>;
}) {
  const t = useTranslations("manager.options");
  const editing = state.mode === "edit" ? state.option : null;

  const [name, setName] = useState(editing?.name ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});

    try {
      const ok = await onSubmit({
        id: editing?.id,
        name: name.trim(),
        description: description.trim(),
      });
      if (ok) onClose();
    } catch (err) {
      const details = fieldErrors(err);
      setErrors(details);
      setFormError(
        Object.values(details).flat()[0] ??
          getAxiosErrorMessage(err, t("saveOptionFailed")),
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
            <SectionEyebrow>{t("modalEyebrow")}</SectionEyebrow>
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
              placeholder={t("namePlaceholder")}
              maxLength={100}
              autoFocus
            />
          </Field>

          <Field
            label={t("descLabel")}
            error={errors.description?.[0]}
            hint={t("descHint")}
          >
            <TextInput
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("descPlaceholder")}
              maxLength={255}
            />
          </Field>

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
/*  Value rename modal                                                */
/* ================================================================== */

function ValueModal({
  optionName,
  value,
  onClose,
  onSubmit,
}: {
  optionName: string;
  value: GlobalOptionValue;
  onClose: () => void;
  onSubmit: (id: string, value: string) => Promise<boolean>;
}) {
  const t = useTranslations("manager.options");
  const [draft, setDraft] = useState(value.value);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);

    try {
      const ok = await onSubmit(value.id, draft.trim());
      if (ok) onClose();
    } catch (err) {
      const details = fieldErrors(err);
      setFormError(
        Object.values(details).flat()[0] ??
          getAxiosErrorMessage(err, t("saveValueFailed")),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Overlay onClose={saving ? undefined : onClose}>
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white dark:bg-stone-900 shadow-2xl shadow-stone-900/20 sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-stone-100 dark:border-stone-800 px-5 py-4">
          <div>
            <SectionEyebrow>{optionName}</SectionEyebrow>
            <h2 className="mt-1.5 text-lg font-semibold tracking-tight text-stone-900 dark:text-stone-100">
              {t("renameTitle")}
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

        <div className="space-y-3 px-5 py-4">
          <Field label={t("valueLabel")} required error={formError}>
            <TextInput
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t("valuePlaceholder")}
              maxLength={100}
              autoFocus
            />
          </Field>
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
            disabled={saving || draft.trim().length === 0}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-stone-900 dark:bg-stone-700 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-stone-800 dark:hover:bg-stone-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            {t("save")}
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
  target,
  busy,
  onCancel,
  onConfirm,
}: {
  target: DeleteTarget;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations("manager.options");
  const isOption = target.kind === "option";
  const label = isOption ? target.option.name : target.value.value;

  /**
   * An option is deletable only while no product uses it. A value is deletable
   * whenever *that value* is unused — the parent option being assigned to a
   * product is irrelevant, that is what used to block this dialog by mistake.
   */
  const blocked = isOption
    ? target.option.productCount > 0
    : target.value.productCount > 0;

  const warnings: string[] = [];
  if (isOption) {
    if (target.option.valueCount > 0) {
      warnings.push(t("warnValues", { count: target.option.valueCount }));
    }
    if (blocked) {
      warnings.push(t("warnUsedOption", { count: target.option.productCount }));
    }
  } else if (blocked) {
    warnings.push(
      t("warnUsedValue", {
        value: target.value.value,
        count: target.value.productCount,
      }),
    );
  }

  return (
    <Overlay onClose={busy ? undefined : onCancel}>
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white dark:bg-stone-900 shadow-2xl shadow-stone-900/20 sm:rounded-3xl">
        <div className="px-5 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400">
              <Trash2 className="h-4 w-4" />
            </div>
            <h2 className="min-w-0 text-lg font-semibold tracking-tight text-stone-900 dark:text-stone-100">
              {t("deleteTitle", { label })}
            </h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-stone-600 dark:text-stone-300">
            {isOption
              ? t("deleteOptionBody")
              : t("deleteValueBody", { option: target.option.name })}
          </p>

          {warnings.length > 0 && (
            <div className="mt-3 space-y-1 rounded-xl border border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              {warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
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

/**
 * Popup layer — white/80 wash behind the dialog, no dark tint or blur.
 * The dialog itself keeps its drop shadow.
 */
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
/*  Empty / error                                                     */
/* ================================================================== */

function EmptyState({ onCreate }: { onCreate: () => void }) {
  const t = useTranslations("manager.options");
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-12 text-center backdrop-blur-sm sm:rounded-3xl">
      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
        <ListChecks className="h-5 w-5" />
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

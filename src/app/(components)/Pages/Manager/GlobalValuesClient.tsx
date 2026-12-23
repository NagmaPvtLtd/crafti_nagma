"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import {
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import toast from "react-hot-toast";

import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import PageWrapper from "../../utils/PageWrapper";
import ErrorState from "../../utils/ErrorState";
import CustomLoader from "../../CustomLoader";
import ConfirmDialog from "../../utils/ConfirmDialog";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import { inputClass } from "../../utils/Form/fieldStyles";
import { fieldErrors as readFieldErrors } from "../../utils/Form/formErrors";
import type {
  GlobalValueItem,
  GlobalValueListResponse,
} from "../../../../utils/GlobalValues/globalValues.zod";

const BASE = "/api/manager/global-values";

type Draft = {
  description: string;
  value: string;
  isActive: boolean;
};

export default function GlobalValuesClient() {
  const t = useTranslations("manager.globalValues");
  const [values, setValues] = useState<GlobalValueItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<GlobalValueItem | null>(null);
  const [draft, setDraft] = useState<Draft>({
    description: "",
    value: "",
    isActive: true,
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<GlobalValueItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get<GlobalValueListResponse>(BASE, {
        params: { search: search || undefined },
        withCredentials: true,
      });
      setValues(res.data.values);
    } catch (err) {
      setError(getAxiosErrorMessage(err, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [search, t]);

  useEffect(() => {
    const run = () => {
      void load();
    };
    run();
  }, [load]);

  function openEdit(item: GlobalValueItem) {
    setEditing(item);
    setDraft({
      description: item.description,
      value: item.value,
      isActive: item.isActive,
    });
    setFieldErrors({});
    setFormOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;

    setSaving(true);
    setFieldErrors({});
    try {
      if (!editing) return;

      await axios.put(`${BASE}/${editing.id}`, draft, {
        withCredentials: true,
      });
      toast.success(t("toastUpdated"));
      setFormOpen(false);
      setEditing(null);
      await load();
    } catch (err) {
      const details = readFieldErrors(err);
      if (Object.keys(details).length > 0) {
        setFieldErrors(details);
      }
      toast.error(getAxiosErrorMessage(err, t("saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  async function deleteValue() {
    if (!deleting || saving) return;
    setSaving(true);
    setDeleteError(null);
    try {
      await axios.delete(`${BASE}/${deleting.id}`, { withCredentials: true });
      toast.success(t("toastDeleted"));
      setDeleting(null);
      await load();
    } catch (err) {
      const message = getAxiosErrorMessage(err, t("deleteFailed"));
      setDeleteError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  const activeCount = (values ?? []).filter((item) => item.isActive).length;

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <SectionEyebrow href="/manager/dashboard">
          {t("eyebrow")}
        </SectionEyebrow>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
          {t("title")}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:text-base">
          {t("desc")}
        </p>

        <SectionDivider className="my-6" size={11} />

        <div className="flex flex-col gap-3 rounded-2xl border border-white/60 dark:border-stone-700/60 backdrop-blur-sm sm:flex-row sm:items-center sm:rounded-3xl">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(searchInput.trim());
            }}
            className="relative flex-1"
          >
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchAria")}
              className={`${inputClass(false)} pr-9 pl-9`}
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setSearch("");
                }}
                aria-label={t("clearSearch")}
                className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-stone-400 dark:text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-700 dark:hover:text-stone-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </form>

          <button
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-rose-200/70 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            {t("refresh")}
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-stone-500 dark:text-stone-400">
          <span>
            {t("summary", { total: (values ?? []).length, active: activeCount })}
            {search ? ` ${t("matching", { search })}` : ""}
          </span>
          <span>{t("note")}</span>
        </div>

        <div className="mt-3">
          {loading && !values ? (
            <CustomLoader fullScreen={false} label={t("loading")} />
          ) : error ? (
            <ErrorState
              title={t("errorTitle")}
              message={error}
              onRetry={() => void load()}
            />
          ) : (values ?? []).length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-12 text-center backdrop-blur-sm sm:rounded-3xl">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
                <SlidersHorizontal className="h-5 w-5" />
              </div>
              <h2 className="mt-3 text-sm font-semibold text-stone-900 dark:text-stone-100">
                {search ? t("emptySearchTitle") : t("emptyTitle")}
              </h2>
              <p className="mt-1 max-w-sm text-xs text-stone-600 dark:text-stone-300">
                {search ? t("emptySearchBody") : t("emptyBody")}
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {(values ?? []).map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-4 py-3 backdrop-blur-sm sm:rounded-3xl"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-sm font-semibold text-stone-900 dark:text-stone-100">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-[11px] wrap-break-word text-stone-500 dark:text-stone-400">
                      {item.description}
                    </p>
                  </div>

                  <span className="rounded-full border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 px-2.5 py-1 font-mono text-[11px] font-semibold text-stone-800 dark:text-stone-100">
                    {item.value}
                  </span>

                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                      item.isActive
                        ? "border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400"
                    }`}
                  >
                    {item.isActive ? t("active") : t("inactive")}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2.5 py-1 text-[10px] font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Pencil className="h-3 w-3" />
                      {t("edit")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleting(item);
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2.5 py-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3 w-3" />
                      {t("delete")}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {formOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto px-4 py-8">
            <button
              type="button"
              aria-label={t("cancel")}
              onClick={() => {
                if (!saving) setFormOpen(false);
              }}
              className="absolute inset-0 cursor-default bg-white/80 dark:bg-stone-900/80"
            />
            <form
              onSubmit={save}
              className="relative w-full max-w-lg rounded-2xl border border-white/70 dark:border-stone-700/70 bg-white dark:bg-stone-900 p-5 shadow-xl shadow-rose-100/60 dark:shadow-black/40 sm:rounded-3xl"
            >
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                {t("editTitle")}
              </h2>
              <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">{t("editBody")}</p>

              <div className="mt-4 space-y-3">
                <Field label={t("titleLabel")} hint={t("titleHint")}>
                  <p className="rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 px-3 py-2 font-mono text-xs font-semibold break-all text-stone-700 dark:text-stone-200">
                    {editing?.title}
                  </p>
                </Field>

                <Field label={t("descriptionLabel")} error={fieldErrors.description?.[0]}>
                  <input
                    value={draft.description}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, description: e.target.value }))
                    }
                    placeholder={t("descriptionPlaceholder")}
                    maxLength={255}
                    className={inputClass(Boolean(fieldErrors.description))}
                  />
                </Field>

                <Field label={t("valueLabel")} error={fieldErrors.value?.[0]}>
                  <input
                    value={draft.value}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, value: e.target.value }))
                    }
                    placeholder={t("valuePlaceholder")}
                    maxLength={255}
                    className={`${inputClass(Boolean(fieldErrors.value))} font-mono`}
                  />
                </Field>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={draft.isActive}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, isActive: e.target.checked }))
                    }
                    className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-rose-500"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-stone-900 dark:text-stone-100">
                      {t("isActiveLabel")}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-stone-500 dark:text-stone-400">
                      {t("isActiveHint")}
                    </span>
                  </span>
                </label>
              </div>

              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  disabled={saving}
                  className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t("cancel")}
                </button>
                <button
                  type="submit"
                  disabled={
                    saving ||
                    !draft.description.trim() ||
                    !draft.value.trim()
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-stone-900 dark:bg-stone-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-stone-800 dark:hover:bg-stone-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {t("save")}
                </button>
              </div>
            </form>
          </div>
        )}

        <ConfirmDialog
          open={deleting !== null}
          title={t("deleteDialogTitle", { title: deleting?.title ?? "" })}
          description={
            <span>
              {t("deleteDialogBody")}
              {deleteError && (
                <span className="mt-2 block text-rose-600 dark:text-rose-400">{deleteError}</span>
              )}
            </span>
          }
          confirmLabel={t("deleteConfirm")}
          loading={saving}
          onConfirm={() => void deleteValue()}
          onClose={() => setDeleting(null)}
        />
      </div>
    </PageWrapper>
  );
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-semibold text-stone-700 dark:text-stone-200">
        {label}
      </span>
      {children}
      {error ? (
        <span className="mt-1 block text-[11px] font-medium text-rose-600 dark:text-rose-400">
          {error}
        </span>
      ) : hint ? (
        <span className="mt-1 block text-[11px] text-stone-400 dark:text-stone-500">{hint}</span>
      ) : null}
    </label>
  );
}

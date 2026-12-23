"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Tag,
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
import { useDebouncedValue } from "../../utils/Hooks/useDebouncedValue";
import SearchCountdownButton from "../../utils/SearchCountdownButton";
import type {
  TagListItem,
  TagListResponse,
} from "../../../../utils/zod/product/manager.tag.zod";

const BASE = "/api/manager/product-studio/tags";

export default function GlobalTagsClient() {
  const t = useTranslations("manager.tags");
  const [tags, setTags] = useState<TagListItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");

  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);

  const [editing, setEditing] = useState<TagListItem | null>(null);
  const [editName, setEditName] = useState("");
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<TagListItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  /* One request per pause, not per keystroke. */
  const debouncedSearch = useDebouncedValue(searchInput);

  useEffect(() => {
    const apply = () => setSearch(debouncedSearch.trim());
    apply();
  }, [debouncedSearch]);

  /* The ring on the arrow and the debounce land together; Enter or a click
     runs the same search now instead of waiting the 1.5 s out. */
  const runSearch = () => setSearch(searchInput.trim());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get<TagListResponse>(BASE, {
        params: { search: search || undefined },
        withCredentials: true,
      });
      setTags(res.data.tags);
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

  async function createTag(e: React.FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name || creating) return;

    setCreating(true);
    try {
      await axios.post(BASE, { name }, { withCredentials: true });
      setNewName("");
      toast.success(t("toastSaved"));
      await load();
    } catch (err) {
      toast.error(getAxiosErrorMessage(err, t("createFailed")));
    } finally {
      setCreating(false);
    }
  }

  async function renameTag() {
    if (!editing || saving) return;
    const name = editName.trim();
    if (!name) return;

    setSaving(true);
    try {
      await axios.put(
        `${BASE}/${editing.id}`,
        { name },
        { withCredentials: true },
      );
      toast.success(t("toastRenamed"));
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(getAxiosErrorMessage(err, t("renameFailed")));
    } finally {
      setSaving(false);
    }
  }

  async function deleteTag() {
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

  const totalUsage = (tags ?? []).reduce(
    (sum, tag) => sum + tag.usage.totalUsage,
    0,
  );

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <SectionEyebrow href="/manager/product-studio">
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
          <form onSubmit={createTag} className="flex flex-1 gap-2">
            <div className="relative flex-1">
              <Tag className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t("createPlaceholder")}
                maxLength={100}
                className={`${inputClass(false)} pl-9`}
              />
            </div>
            <button
              type="submit"
              disabled={!newName.trim() || creating}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-stone-900 dark:bg-stone-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-stone-800 dark:hover:bg-stone-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {creating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              {t("addTag")}
            </button>
          </form>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              runSearch();
            }}
            className="relative flex-1"
          >
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchAria")}
              className={`${inputClass(false)} pr-20 pl-9`}
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                aria-label={t("clearSearch")}
                className="absolute top-1/2 right-10 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-stone-400 dark:text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-700 dark:hover:text-stone-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
            <SearchCountdownButton
              value={searchInput}
              active={
                searchInput.trim().length > 0 && searchInput.trim() !== search
              }
              onComplete={runSearch}
              label={t("searchBtn")}
              title={t("searchTitle")}
              size={14}
              className="absolute top-1/2 right-2 -translate-y-1/2"
            />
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
            {t("summary", { tags: (tags ?? []).length, uses: totalUsage })}
            {search ? ` ${t("matching", { search })}` : ""}
          </span>
          <span>{t("note")}</span>
        </div>

        <div className="mt-3">
          {loading && !tags ? (
            <CustomLoader fullScreen={false} label={t("loading")} />
          ) : error ? (
            <ErrorState
              title={t("errorTitle")}
              message={error}
              onRetry={() => void load()}
            />
          ) : (tags ?? []).length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-12 text-center backdrop-blur-sm sm:rounded-3xl">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
                <Tag className="h-5 w-5" />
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
              {(tags ?? []).map((tag) => (
                <li
                  key={tag.id}
                  className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-4 py-3 backdrop-blur-sm sm:rounded-3xl"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
                      {tag.name}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-stone-400 dark:text-stone-500">
                      {tag.slug}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="rounded-full border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 px-2 py-0.5 font-medium text-stone-600 dark:text-stone-300">
                      {t("productCount", { count: tag.usage.productCount })}
                    </span>
                    <span className="rounded-full border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 px-2 py-0.5 font-medium text-stone-600 dark:text-stone-300">
                      {t("variantCount", { count: tag.usage.variantCount })}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(tag);
                        setEditName(tag.name);
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2.5 py-1 text-[10px] font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Pencil className="h-3 w-3" />
                      {t("rename")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleting(tag);
                      }}
                      disabled={tag.usage.totalUsage > 0}
                      title={
                        tag.usage.totalUsage > 0
                          ? t("inUseTitle")
                          : t("deleteTitle")
                      }
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2.5 py-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40"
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

        {editing && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
            <button
              type="button"
              aria-label={t("cancel")}
              onClick={() => setEditing(null)}
              className="absolute inset-0 cursor-default bg-white/80 dark:bg-stone-900/80"
            />
            <div className="relative w-full max-w-md rounded-2xl border border-white/70 dark:border-stone-700/70 bg-white dark:bg-stone-900 p-5 shadow-xl shadow-rose-100/60 dark:shadow-black/40 sm:rounded-3xl">
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                {t("renameTitle")}
              </h2>
              <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">{t("renameBody")}</p>

              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                maxLength={100}
                autoFocus
                className={`${inputClass(false)} mt-3`}
              />

              <div className="mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60"
                >
                  {t("cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => void renameTag()}
                  disabled={!editName.trim() || saving}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-stone-900 dark:bg-stone-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-stone-800 dark:hover:bg-stone-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  {t("saveName")}
                </button>
              </div>
            </div>
          </div>
        )}

        <ConfirmDialog
          open={deleting !== null}
          title={t("deleteDialogTitle", { name: deleting?.name ?? "" })}
          description={
            <span>
              {t("deleteDialogBody")}
              {deleteError && (
                <span className="mt-2 flex items-start gap-1.5 text-rose-600 dark:text-rose-400">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {deleteError}
                </span>
              )}
            </span>
          }
          confirmLabel={t("deleteConfirm")}
          loading={saving}
          onConfirm={() => void deleteTag()}
          onClose={() => setDeleting(null)}
        />
      </div>
    </PageWrapper>
  );
}

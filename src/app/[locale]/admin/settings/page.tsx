"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import toast from "react-hot-toast";

import PageWrapper from "../../../(components)/utils/PageWrapper";
import ErrorState from "../../../(components)/utils/ErrorState";
import ConfirmDialog from "../../../(components)/utils/ConfirmDialog";
import CustomLoader from "../../../(components)/CustomLoader";
import {
  SectionDivider,
  SectionEyebrow,
} from "../../../(components)/utils/SectionDiv";
import { inputClass } from "../../../(components)/utils/Form/fieldStyles";
import { useDebouncedValue } from "../../../(components)/utils/Hooks/useDebouncedValue";
import SearchCountdownButton from "../../../(components)/utils/SearchCountdownButton";
import {
  createSettingSchema,
  Setting,
  SettingResponse,
  SettingsListResponse,
} from "../../../../utils/zod/setting.validator.zod";
import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";

const BASE = "/api/admin/settings";

export default function SettingsClient() {
  const t = useTranslations("admin.settings");
  const [rows, setRows] = useState<Setting[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});

  const [newName, setNewName] = useState("");
  const [newActive, setNewActive] = useState(true);
  const [newRedis, setNewRedis] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newNameError, setNewNameError] = useState<string | null>(null);

  const [editing, setEditing] = useState<Setting | null>(null);
  const [draftName, setDraftName] = useState("");
  const [savingRename, setSavingRename] = useState(false);

  const [deleting, setDeleting] = useState<Setting | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");

  /* One request per pause, not per keystroke. */
  const debouncedSearch = useDebouncedValue(searchInput);

  useEffect(() => {
    const apply = () => setSearch(debouncedSearch.trim());
    apply();
  }, [debouncedSearch]);

  /* The ring on the arrow and the debounce land together; Enter or a click
     runs the same filter now instead of waiting the 1.5 s out. */
  const runSearch = () => setSearch(searchInput.trim());

  const markBusy = (key: string, value: boolean) =>
    setBusy((prev) => ({ ...prev, [key]: value }));

  const sortRows = (list: Setting[]) =>
    [...list].sort((a, b) => a.field_name.localeCompare(b.field_name));

  const filtered = useMemo<Setting[]>(() => {
    const list = rows ?? [];
    const q = search.toLowerCase();
    if (!q) return list;
    return list.filter((r) => r.field_name.toLowerCase().includes(q));
  }, [rows, search]);

  const stats = useMemo(
    () => ({
      total: (rows ?? []).length,
      active: (rows ?? []).filter((r) => r.active).length,
      cached: (rows ?? []).filter((r) => r.save_in_redis).length,
    }),
    [rows],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await axios.get<SettingsListResponse>(BASE, {
        withCredentials: true,
      });
      setRows(sortRows(data.settings));
    } catch (e) {
      setError(getAxiosErrorMessage(e, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const run = () => {
      void load();
    };
    run();
  }, [load]);

  /* ------------------------------------------------------------------ */
  /*  Create                                                             */
  /* ------------------------------------------------------------------ */

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setNewNameError(null);

    const parsed = createSettingSchema.safeParse({
      field_name: newName,
      active: newActive,
      save_in_redis: newRedis,
    });

    if (!parsed.success) {
      const fieldErrs = parsed.error.flatten().fieldErrors;
      setNewNameError(fieldErrs.field_name?.[0] ?? t("validationMsg"));
      return;
    }

    setCreating(true);
    try {
      const { data } = await axios.post<SettingResponse>(BASE, parsed.data, {
        withCredentials: true,
      });

      setRows((prev) => sortRows([...(prev ?? []), data.setting]));
      setNewName("");
      setNewActive(true);
      setNewRedis(true);
      toast.success(t("created", { name: data.setting.field_name }));
    } catch (e) {
      toast.error(getAxiosErrorMessage(e, t("createFailed")));
    } finally {
      setCreating(false);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Update (optimistic)                                                */
  /* ------------------------------------------------------------------ */

  async function patchRow(
    fieldName: string,
    patch: Partial<Pick<Setting, "active" | "save_in_redis">>,
    newFieldName?: string,
  ) {
    const previous = rows ?? [];
    const target = previous.find((r) => r.field_name === fieldName);
    if (!target) return;

    markBusy(fieldName, true);

    setRows((prev) =>
      sortRows(
        (prev ?? []).map((r) =>
          r.field_name === fieldName
            ? { ...r, ...patch, field_name: newFieldName ?? r.field_name }
            : r,
        ),
      ),
    );

    try {
      const { data } = await axios.put<SettingResponse>(
        `${BASE}/${encodeURIComponent(fieldName)}`,
        { ...patch, new_field_name: newFieldName },
        { withCredentials: true },
      );

      setRows((prev) =>
        sortRows(
          (prev ?? []).map((r) =>
            r.field_name === (newFieldName ?? fieldName) ? data.setting : r,
          ),
        ),
      );
    } catch (e) {
      setRows(previous);
      toast.error(getAxiosErrorMessage(e, t("updateFailed")));
    } finally {
      markBusy(fieldName, false);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Rename                                                             */
  /* ------------------------------------------------------------------ */

  async function renameSetting() {
    if (!editing || savingRename) return;
    const next = draftName.trim().toLowerCase();
    if (!next || next === editing.field_name) {
      setEditing(null);
      return;
    }

    const original = editing.field_name;
    setSavingRename(true);
    try {
      await axios.put<SettingResponse>(
        `${BASE}/${encodeURIComponent(original)}`,
        { new_field_name: next },
        { withCredentials: true },
      );
      toast.success(t("renamed", { name: next }));
      setEditing(null);
      await load();
    } catch (e) {
      toast.error(getAxiosErrorMessage(e, t("updateFailed")));
    } finally {
      setSavingRename(false);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Delete                                                             */
  /* ------------------------------------------------------------------ */

  async function deleteSetting() {
    if (!deleting || deleteBusy) return;
    const fieldName = deleting.field_name;
    const previous = rows ?? [];

    setDeleteBusy(true);
    setRows((prev) => (prev ?? []).filter((r) => r.field_name !== fieldName));

    try {
      await axios.delete(`${BASE}/${encodeURIComponent(fieldName)}`, {
        withCredentials: true,
      });
      toast.success(t("deleted", { name: fieldName }));
      setDeleting(null);
    } catch (e) {
      setRows(previous);
      toast.error(getAxiosErrorMessage(e, t("deleteFailed")));
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <SectionEyebrow href="/admin/dashboard">
              {t("eyebrow")}
            </SectionEyebrow>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl md:text-4xl">
              {t("title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 sm:text-base">
              {t("desc")}
            </p>
          </div>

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
        </div>

        <SectionDivider className="my-6" size={11} />

        {/* Snapshot strip */}
        <div className="grid grid-cols-3 gap-3">
          <SnapshotCard
            label={t("statTotal")}
            value={stats.total}
            icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
          />
          <SnapshotCard
            label={t("statActive")}
            value={stats.active}
            icon={<Check className="h-3.5 w-3.5" />}
          />
          <SnapshotCard
            label={t("statCached")}
            value={stats.cached}
            icon={<RefreshCw className="h-3.5 w-3.5" />}
          />
        </div>

        {/* Create + search toolbar */}
        <div className="mt-8">
          <div className="mb-4 max-w-2xl">
            <SectionEyebrow>{t("addEyebrow")}</SectionEyebrow>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-stone-900 sm:text-2xl">
              {t("addTitle")}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-stone-600">
              {t("addDescUse")}{" "}
              <code className="bg-stone-100 px-1 text-[11px] text-stone-700">
                &lt;backend | frontend&gt;:&lt;action&gt;
              </code>{" "}
              {t("addDescAfter")}
            </p>
          </div>

          <div className="flex flex-col gap-3 rounded-2xl border border-white/60 backdrop-blur-sm sm:rounded-3xl">
            <form
              onSubmit={handleCreate}
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <div className="relative flex-1">
                <SlidersHorizontal className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                <input
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    if (newNameError) setNewNameError(null);
                  }}
                  placeholder="<backend|frontend>:<action>"
                  spellCheck={false}
                  autoComplete="off"
                  className={`${inputClass(Boolean(newNameError))} pl-9 font-mono`}
                />
              </div>

              <TogglePill
                label={t("activeLabel")}
                hint={t("activeHint")}
                checked={newActive}
                onChange={setNewActive}
              />
              <TogglePill
                label={t("redisLabel")}
                hint={t("redisHint")}
                checked={newRedis}
                onChange={setNewRedis}
              />

              <button
                type="submit"
                disabled={creating || !newName.trim()}
                className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-3.5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {creating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                {creating ? t("creating") : t("addField")}
              </button>
            </form>

            {newNameError && (
              <p className="flex items-start gap-1.5 px-1 text-xs text-rose-600">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {newNameError}
              </p>
            )}

            <form
              onSubmit={(event) => {
                event.preventDefault();
                runSearch();
              }}
              className="relative"
            >
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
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
                  className="absolute top-1/2 right-10 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
              <SearchCountdownButton
                value={searchInput}
                active={
                  searchInput.trim().length > 0 &&
                  searchInput.trim() !== search
                }
                onComplete={runSearch}
                label={t("search")}
                title={t("searchTitle")}
                size={14}
                className="absolute top-1/2 right-2 -translate-y-1/2"
              />
            </form>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-stone-500">
            <span>
              {t("summary", { shown: filtered.length, total: stats.total })}
              {search ? ` ${t("matching", { search })}` : ""}
            </span>
            <span>{t("note")}</span>
          </div>
        </div>

        {/* List */}
        <div className="mt-3">
          {loading && !rows ? (
            <CustomLoader fullScreen={false} label={t("loading")} />
          ) : error ? (
            <ErrorState
              title={t("errorTitle")}
              message={error}
              onRetry={() => void load()}
            />
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 bg-white/70 px-6 py-12 text-center backdrop-blur-sm sm:rounded-3xl">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-rose-200 bg-rose-50 text-rose-500">
                <SlidersHorizontal className="h-5 w-5" />
              </div>
              <h2 className="mt-3 text-sm font-semibold text-stone-900">
                {search ? t("emptyNoMatches") : t("emptyNoToggles")}
              </h2>
              <p className="mt-1 max-w-sm text-xs text-stone-600">
                {search ? t("emptySearchBody") : t("emptyFirstBody")}
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {filtered.map((row) => {
                const isBusy = Boolean(busy[row.field_name]);
                return (
                  <li
                    key={row.field_name}
                    className={`flex flex-wrap items-center gap-3 rounded-2xl border border-white/60 bg-white/85 px-4 py-3 backdrop-blur-sm transition-all hover:border-rose-200 hover:bg-white hover:shadow-lg hover:shadow-rose-100/60 sm:rounded-3xl ${
                      isBusy ? "opacity-50" : ""
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold break-all text-stone-900">
                        <code className="font-mono">{row.field_name}</code>
                      </p>
                      <p className="mt-0.5 text-[10px] text-stone-400">
                        {row.active ? t("statusOn") : t("statusOff")}
                        {" · "}
                        {row.save_in_redis ? t("redisOn") : t("redisOff")}
                      </p>
                    </div>

                    <RowToggle
                      label={t("activeLabel")}
                      checked={row.active}
                      disabled={isBusy}
                      onChange={(v) =>
                        void patchRow(row.field_name, { active: v })
                      }
                    />
                    <RowToggle
                      label={t("redisLabel")}
                      checked={row.save_in_redis}
                      disabled={isBusy}
                      onChange={(v) =>
                        void patchRow(row.field_name, { save_in_redis: v })
                      }
                    />

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(row);
                          setDraftName(row.field_name);
                        }}
                        disabled={isBusy}
                        title={t("clickToRename")}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-stone-600 transition-colors hover:border-rose-200 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Pencil className="h-3 w-3" />
                        {t("rename")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(row)}
                        disabled={isBusy}
                        title={t("deleteToggle")}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-200/70 bg-rose-50/60 px-2.5 py-1 text-[10px] font-semibold text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" />
                        {t("delete")}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Rename dialog */}
        {editing && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
            <button
              type="button"
              aria-label={t("cancel")}
              onClick={() => setEditing(null)}
              className="absolute inset-0 cursor-default bg-white/80"
            />
            <div className="relative w-full max-w-md rounded-2xl border border-white/70 bg-white p-5 shadow-xl shadow-rose-100/60 sm:rounded-3xl">
              <h2 className="text-base font-semibold text-stone-900">
                {t("renameTitle")}
              </h2>
              <p className="mt-1 text-xs text-stone-500">
                {t("renameBody")}
              </p>

              <input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void renameSetting();
                  if (e.key === "Escape") setEditing(null);
                }}
                placeholder="<backend|frontend>:<action>"
                spellCheck={false}
                autoComplete="off"
                autoFocus
                className={`${inputClass(false)} mt-3 font-mono`}
              />

              <div className="mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="cursor-pointer rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-stone-600 transition-colors hover:bg-stone-50"
                >
                  {t("cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => void renameSetting()}
                  disabled={
                    !draftName.trim() ||
                    draftName.trim().toLowerCase() === editing.field_name ||
                    savingRename
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingRename ? (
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
          title={t("deleteDialogTitle", { name: deleting?.field_name ?? "" })}
          description={
            <span className="font-mono">
              {t("deleteDialogBody", { name: deleting?.field_name ?? "" })}
            </span>
          }
          confirmLabel={t("deleteToggle")}
          loading={deleteBusy}
          onConfirm={() => void deleteSetting()}
          onClose={() => setDeleting(null)}
        />
      </div>
    </PageWrapper>
  );
}

function SnapshotCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-white/60 bg-white/85 px-3 py-3 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-rose-200 hover:bg-white hover:shadow-lg hover:shadow-rose-100/60 sm:rounded-3xl sm:px-4 sm:py-3.5">
      <div className="flex items-center gap-1.5">
        <span className="text-stone-900">{icon}</span>
        <p className="truncate text-[10px] font-semibold tracking-wider text-rose-500/80 uppercase">
          {label}
        </p>
      </div>
      <p className="mt-1.5 truncate text-base font-semibold tabular-nums text-stone-900 sm:text-lg">
        {value}
      </p>
    </div>
  );
}

function TogglePill({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`flex shrink-0 cursor-pointer items-center gap-2.5 text-left transition ${
        checked ? "text-stone-900" : "text-stone-700 hover:text-stone-900"
      }`}
    >
      <span
        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition ${
          checked ? "bg-rose-500" : "bg-stone-300"
        }`}
      >
        <span
          className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-sm transition ${
            checked ? "translate-x-3.5" : "translate-x-0.5"
          }`}
        />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-xs leading-tight font-semibold">
          {label}
        </span>
        <span className="truncate text-[10px] leading-tight text-stone-500">
          {hint}
        </span>
      </span>
    </button>
  );
}

function RowToggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        checked ? "bg-rose-500" : "bg-stone-300"
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition ${
          checked ? "translate-x-4.5" : "translate-x-0.75"
        }`}
      />
    </button>
  );
}

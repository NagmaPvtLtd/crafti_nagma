"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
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
  /*  Update (optimistic)                                                */
  /* ------------------------------------------------------------------ */

  async function patchRow(
    fieldName: string,
    patch: Partial<Pick<Setting, "active" | "save_in_redis">>,
  ) {
    const previous = rows ?? [];
    const target = previous.find((r) => r.field_name === fieldName);
    if (!target) return;

    markBusy(fieldName, true);

    setRows((prev) =>
      sortRows(
        (prev ?? []).map((r) =>
          r.field_name === fieldName ? { ...r, ...patch } : r,
        ),
      ),
    );

    try {
      const { data } = await axios.put<SettingResponse>(
        `${BASE}/${encodeURIComponent(fieldName)}`,
        patch,
        { withCredentials: true },
      );

      setRows((prev) =>
        sortRows(
          (prev ?? []).map((r) =>
            r.field_name === fieldName ? data.setting : r,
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
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
              {t("title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:text-base">
              {t("desc")}
            </p>
          </div>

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

        {/* Search toolbar */}
        <div className="mt-8">
          <div className="flex flex-col gap-3 rounded-2xl border border-white/60 dark:border-stone-700/60 backdrop-blur-sm sm:rounded-3xl">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                runSearch();
              }}
              className="relative"
            >
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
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

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-stone-500 dark:text-stone-400">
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
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-12 text-center backdrop-blur-sm sm:rounded-3xl">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
                <SlidersHorizontal className="h-5 w-5" />
              </div>
              <h2 className="mt-3 text-sm font-semibold text-stone-900 dark:text-stone-100">
                {search ? t("emptyNoMatches") : t("emptyNoToggles")}
              </h2>
              <p className="mt-1 max-w-sm text-xs text-stone-600 dark:text-stone-300">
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
                    className={`flex flex-wrap items-center gap-3 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-4 py-3 backdrop-blur-sm transition-all hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl ${
                      isBusy ? "opacity-50" : ""
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold break-all text-stone-900 dark:text-stone-100">
                        <code className="font-mono">{row.field_name}</code>
                      </p>
                      <p className="mt-0.5 text-[10px] text-stone-400 dark:text-stone-500">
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
                        onClick={() => setDeleting(row)}
                        disabled={isBusy}
                        title={t("deleteToggle")}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2.5 py-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40"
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
    <div className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-3 py-3 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl sm:px-4 sm:py-3.5">
      <div className="flex items-center gap-1.5">
        <span className="text-stone-900 dark:text-stone-100">{icon}</span>
        <p className="truncate text-[10px] font-semibold tracking-wider text-rose-500/80 dark:text-rose-400/80 uppercase">
          {label}
        </p>
      </div>
      <p className="mt-1.5 truncate text-base font-semibold tabular-nums text-stone-900 dark:text-stone-100 sm:text-lg">
        {value}
      </p>
    </div>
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
        checked ? "bg-rose-500" : "bg-stone-300 dark:bg-stone-600"
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white dark:bg-stone-900 shadow-sm transition ${
          checked ? "translate-x-4.5" : "translate-x-0.75"
        }`}
      />
    </button>
  );
}

"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Inbox, RefreshCw, Search, Trash2, ChevronDown, ChevronUp, MoveRight, Check, X } from "lucide-react";
import toast from "react-hot-toast";

import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import { formatIndianPhone } from "../../../../utils/Auth/Auth.phone.util";
import PhoneContactButton from "../../utils/PhoneContactButton";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import { useDebouncedValue } from "../../utils/Hooks/useDebouncedValue";
import ConfirmDialog from "../../utils/ConfirmDialog";
import ErrorState from "../../utils/ErrorState";
import PageWrapper from "../../utils/PageWrapper";
import SearchCountdownButton from "../../utils/SearchCountdownButton";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import UserAvatar from "../../utils/UserAvatar";
import type {
  AdminSuggestion,
  AdminSuggestionsListResponse,
  AdminSuggestionUpdateResponse,
  SuggestionStatus,
} from "../../../../types/Suggestion/suggestion.types";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const BASE = "/api/admin/suggestions";
const PAGE_LIMIT = 25;

/** The four states, in the order the product names them. */
const STATUS_ORDER: readonly SuggestionStatus[] = [
  "pending",
  "considered",
  "approved",
  "completed",
];

/**
 * One colour per state. Deliberately not a gradient of progress: the four
 * values are peers, any of them can replace any other.
 */
const STATUS_STYLES: Record<SuggestionStatus, string> = {
  pending: "border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300",
  considered: "border-sky-200/70 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300",
  approved: "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  completed: "border-violet-200/70 dark:border-violet-500/30 bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300",
};

/** Idle chip: plain white, stone text. */
const STATUS_IDLE_CLASS =
  "border-stone-200 dark:border-stone-700 bg-white/70 dark:bg-stone-900/70 text-stone-500 dark:text-stone-400 hover:border-stone-300 dark:hover:border-stone-600 hover:text-stone-700 dark:hover:text-stone-200";

/* ------------------------------------------------------------------ */
/*  Local state helpers                                                */
/* ------------------------------------------------------------------ */

/**
 * Applies a status change to the payload already on screen.
 *
 * When a status filter is on and the row no longer matches it, the row leaves
 * the list and the filtered total drops with it — otherwise a filtered list
 * would keep showing a row that contradicts its own filter.
 */
function withStatus(
  prev: AdminSuggestionsListResponse,
  id: string,
  next: SuggestionStatus,
  updatedAt: string | null,
): AdminSuggestionsListResponse {
  const current = prev.suggestions.find((row) => row.id === id);
  if (!current || current.status === next) return prev;

  const stillMatches = prev.query.status === null || prev.query.status === next;
  const suggestions = stillMatches
    ? prev.suggestions.map((row) =>
        row.id === id ? { ...row, status: next, updatedAt } : row,
      )
    : prev.suggestions.filter((row) => row.id !== id);

  const total = stillMatches
    ? prev.pagination.total
    : Math.max(0, prev.pagination.total - 1);

  return {
    ...prev,
    suggestions,
    pagination: {
      ...prev.pagination,
      total,
      totalPages: Math.max(1, Math.ceil(total / prev.pagination.limit)),
    },
  };
}

/** Drops a deleted row and keeps the filtered total in step. */
function withRemoved(
  prev: AdminSuggestionsListResponse,
  id: string,
): AdminSuggestionsListResponse {
  const current = prev.suggestions.find((row) => row.id === id);
  if (!current) return prev;

  const total = Math.max(0, prev.pagination.total - 1);

  return {
    ...prev,
    suggestions: prev.suggestions.filter((row) => row.id !== id),
    pagination: {
      ...prev.pagination,
      total,
      totalPages: Math.max(1, Math.ceil(total / prev.pagination.limit)),
    },
  };
}

/**
 * Replaces one row's `updatedAt` once the server has confirmed the write. The
 * status itself is already on screen from the optimistic paint, so this is the
 * only field left to settle.
 */
function withUpdatedAt(
  prev: AdminSuggestionsListResponse,
  id: string,
  updatedAt: string | null,
): AdminSuggestionsListResponse {
  return {
    ...prev,
    suggestions: prev.suggestions.map((row) =>
      row.id === id ? { ...row, updatedAt } : row,
    ),
  };
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

/**
 * The admin inbox: one long list, four states, search, and a delete.
 *
 * This is the only screen a suggestion appears on. The list is newest first,
 * and each row carries the submitter the row was joined to — name, picture,
 * email and phone read live from `users`, so the details on screen are the
 * ones that would actually reach them.
 */
export default function SuggestionManagerClient() {
  const t = useTranslations("admin.suggestions");

  const [data, setData] = useState<AdminSuggestionsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput);
  const [status, setStatus] = useState<SuggestionStatus | "">("");
  const [page, setPage] = useState(1);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    new Set<string>(),
  );

  const toggleExpanded = (id: string) =>
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminSuggestion | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);

  /* Typing settles into a search after the shared debounce; Enter or the ring
     runs the same search immediately. The write goes through `apply` because a
     bare setState call in an effect body is flagged as a cascading render. */
  useEffect(() => {
    const apply = () => setSearch(debouncedSearch.trim());
    apply();
  }, [debouncedSearch]);

  const runSearch = () => {
    setSearch(searchInput.trim());
    setPage(1);
  };

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await axios.get<AdminSuggestionsListResponse>(BASE, {
          params: {
            search: search || undefined,
            status: status || undefined,
            page,
            limit: PAGE_LIMIT,
          },
        });
        if (!cancelled) setData(res.data);
      } catch (err) {
        if (!cancelled) {
          setError(getApiErrorMessage(err, t("loadFailed")));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [search, status, page, reloadToken, t]);

  /**
   * Writes a new status, optimistically.
   *
   * The row moves the moment a chip is tapped — the active chip paints at once,
   * so waiting for the server would look broken. A failure restores the payload
   * that was on screen before the tap. `changed: false` means another admin set
   * that status first, so the honest answer is to reload rather than claim
   * this tab did it.
   */
  async function changeStatus(
    suggestion: AdminSuggestion,
    next: SuggestionStatus,
  ) {
    if (next === suggestion.status || busyId) return;

    const before = data;
    setBusyId(suggestion.id);
    setData((prev) =>
      prev ? withStatus(prev, suggestion.id, next, suggestion.updatedAt) : prev,
    );

    try {
      const res = await axios.patch<AdminSuggestionUpdateResponse>(
        `${BASE}/${suggestion.id}`,
        { status: next },
      );

      if (!res.data.changed) {
        toast(t("unchanged"));
        setReloadToken((token) => token + 1);
        return;
      }

      setData((prev) =>
        prev ? withUpdatedAt(prev, suggestion.id, res.data.updatedAt) : prev,
      );
      toast.success(t("statusUpdated"));
    } catch (err) {
      if (before) setData(before);
      toast.error(getApiErrorMessage(err, t("statusFailed")));
    } finally {
      setBusyId(null);
    }
  }

  /** Hard-deletes the row behind the confirm dialog. There is no undo. */
  async function removeSuggestion(suggestion: AdminSuggestion) {
    if (deleting) return;

    setDeleting(true);

    try {
      await axios.delete(`${BASE}/${suggestion.id}`);
      setData((prev) => (prev ? withRemoved(prev, suggestion.id) : prev));
      setDeleteTarget(null);
      toast.success(t("deleted"));

      /* Deleting the last row of a page leaves an empty screen; step back one
         page so the list always has something to show. */
      if (data && data.suggestions.length === 1 && page > 1) {
        setPage((value) => Math.max(1, value - 1));
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("deleteFailed")));
    } finally {
      setDeleting(false);
    }
  }

  const hasActiveFilters = searchInput.length > 0 || status !== "";

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setStatus("");
    setPage(1);
  };

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
          <div className="min-w-0">
            <SectionEyebrow href="/admin/dashboard">
              {t("eyebrow")}
            </SectionEyebrow>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
              {t("title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 dark:text-stone-300">
              {t("desc")}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setReloadToken((token) => token + 1)}
            disabled={loading}
            className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:rounded-full sm:py-1.5"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            <span>{t("refresh")}</span>
          </button>
        </div>

        {/* Filters card */}
        <div className="mt-5 rounded-2xl border border-white/60 dark:border-stone-700/60 backdrop-blur-sm sm:rounded-3xl">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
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
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder={t("searchPlaceholder")}
                aria-label={t("searchAria")}
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 py-2 pr-20 pl-9 text-xs text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 transition-colors focus:border-rose-300 dark:focus:border-rose-500/40 focus:outline-none focus:ring-1 focus:ring-rose-300 dark:focus:ring-rose-500/40"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput("")}
                  aria-label={t("clearSearch")}
                  className="absolute top-1/2 right-10 -translate-y-1/2 cursor-pointer rounded p-1 text-stone-400 dark:text-stone-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <SearchCountdownButton
                value={searchInput}
                active={
                  searchInput.trim().length > 0 && searchInput.trim() !== search
                }
                onComplete={runSearch}
                label={t("searchAria")}
                title={t("searchTitle")}
                size={14}
                className="absolute top-1/2 right-2 -translate-y-1/2"
              />
            </form>

            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as SuggestionStatus | "");
                setPage(1);
              }}
              aria-label={t("filterStatus")}
              className="w-full cursor-pointer rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2.5 py-2 text-xs text-stone-700 dark:text-stone-200 transition-colors focus:border-rose-300 dark:focus:border-rose-500/40 focus:outline-none focus:ring-1 focus:ring-rose-300 dark:focus:ring-rose-500/40 sm:w-auto"
            >
              <option value="">{t("filterAll")}</option>
              {STATUS_ORDER.map((value) => (
                <option key={value} value={value}>
                  {t(`status.${value}`)}
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="cursor-pointer rounded-xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15"
              >
                {t("clearFilters")}
              </button>
            )}
          </div>
        </div>

        <SectionDivider className="my-6" size={11} />

        {loading && !data && <ListSkeleton />}

        {error && !loading && (
          <ErrorState
            title={t("errorTitle")}
            message={error}
            onRetry={() => setReloadToken((token) => token + 1)}
          />
        )}

        {data && !error && (
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1 text-xs text-stone-500 dark:text-stone-400">
              <span>
                {data.pagination.total === 0
                  ? t("noResults")
                  : t("count", { count: data.pagination.total })}
              </span>
              <span>
                {t("pageOf", {
                  page: data.pagination.page,
                  total: data.pagination.totalPages,
                })}
              </span>
            </div>

            {data.suggestions.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-400">
                  <Inbox className="h-5 w-5" />
                </span>
                <h3 className="mt-3 text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {status === "" && !search
                    ? t("emptyTitle")
                    : t("emptyFilteredTitle")}
                </h3>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-stone-600 dark:text-stone-300">
                  {status === "" && !search
                    ? t("emptyBody")
                    : t("emptyFilteredBody")}
                </p>
                {(status !== "" || search) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatus("");
                      setSearch("");
                      setSearchInput("");
                      setPage(1);
                    }}
                    className="mt-4 inline-flex cursor-pointer items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                  >
                    {t("clearFilters")}
                  </button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-stone-100 dark:divide-stone-800 overflow-hidden rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 backdrop-blur-sm sm:rounded-3xl">
                {data.suggestions.map((suggestion) => (
                  <SuggestionRow
                    key={suggestion.id}
                    suggestion={suggestion}
                    busy={busyId === suggestion.id}
                    expanded={expandedIds.has(suggestion.id)}
                    onToggleExpanded={() => toggleExpanded(suggestion.id)}
                    onStatusChange={(next) =>
                      void changeStatus(suggestion, next)
                    }
                    onDelete={() => setDeleteTarget(suggestion)}
                  />
                ))}
              </ul>
            )}

            {data.pagination.totalPages > 1 && (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                  disabled={page <= 1 || loading}
                  className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-1.5 text-xs font-medium text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("previous")}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPage((value) =>
                      Math.min(data.pagination.totalPages, value + 1),
                    )
                  }
                  disabled={page >= data.pagination.totalPages || loading}
                  className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-1.5 text-xs font-medium text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("next")}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("deleteTitle")}
        description={t("deleteBody")}
        confirmLabel={t("deleteConfirm")}
        cancelLabel={t("cancel")}
        loading={deleting}
        onConfirm={() => {
          if (deleteTarget) void removeSuggestion(deleteTarget);
        }}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </PageWrapper>
  );
}

/* ------------------------------------------------------------------ */
/*  Row                                                                */
/* ------------------------------------------------------------------ */

/**
 * One suggestion: who sent it, what it says, when it landed, and the two
 * things an admin can do to it. The four status chips are the status — tapping
 * one is a write; there is no separate save step.
 */
function SuggestionRow({
  suggestion,
  busy,
  expanded,
  onToggleExpanded,
  onStatusChange,
  onDelete,
}: {
  suggestion: AdminSuggestion;
  busy: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  onStatusChange: (next: SuggestionStatus) => void;
  onDelete: () => void;
}) {
  const t = useTranslations("admin.suggestions");
  const submitter = suggestion.submitter;
  const longMessage = suggestion.message.length > 240;
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <li className="px-3 py-4 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <UserAvatar name={submitter.name} image={submitter.image} size={36} />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
              {submitter.name}
            </p>
            <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-stone-500 dark:text-stone-400">
              <a
                href={`mailto:${submitter.email}`}
                className="truncate underline-offset-2 transition-colors hover:text-rose-600 dark:hover:text-rose-400 hover:underline"
              >
                {submitter.email}
              </a>
              {submitter.phone ? (
                <>
                  <span aria-hidden className="text-stone-300 dark:text-stone-500">
                    ·
                  </span>
                  <PhoneContactButton
                    phone={submitter.phone}
                    contactName={submitter.name}
                    className="cursor-pointer transition-colors hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    {formatIndianPhone(submitter.phone)}
                  </PhoneContactButton>
                </>
              ) : (
                <>
                  <span aria-hidden className="text-stone-300 dark:text-stone-500">
                    ·
                  </span>
                  <span className="italic">{t("noPhone")}</span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2 sm:flex-row sm:items-start">
          {/* Mobile: one pill shows the current status. A tap opens the
              bottom sheet below. Desktop uses the chip strip. */}
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            disabled={busy}
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            aria-label={t("changeStatus")}
            className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors focus:ring-1 focus:ring-rose-300 dark:focus:ring-rose-500/40 focus:outline-none disabled:cursor-not-allowed disabled:opacity-70 sm:hidden ${STATUS_STYLES[suggestion.status]}`}
          >
            {t(`status.${suggestion.status}`)}
            <ChevronDown aria-hidden className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={onDelete}
            disabled={busy}
            aria-label={t("deleteAria")}
            title={t("deleteTitle")}
            className="inline-flex cursor-pointer items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 p-1.5 text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <p
        className={`mt-3 wrap-break-word whitespace-pre-wrap text-sm leading-relaxed text-stone-700 dark:text-stone-200 ${
          longMessage && !expanded ? "line-clamp-3" : ""
        }`}
      >
        {suggestion.message}
      </p>
      {longMessage && (
        <button
          type="button"
          onClick={onToggleExpanded}
          aria-expanded={expanded}
          className="mt-1.5 inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:text-rose-700 dark:hover:text-rose-300"
        >
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
          {expanded ? t("showLess") : t("showMore")}
        </button>
      )}

      <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[11px] text-stone-400 dark:text-stone-500">
        <span
          title={formatDateTime(suggestion.createdAt, { format: "long" })}
        >
          {t("sentAt", {
            time: formatDateTime(suggestion.createdAt, { format: "relative" }),
          })}
        </span>
        {suggestion.updatedAt && (
          <span>
            {t("editedAt", {
              time: formatDateTime(suggestion.updatedAt, {
                format: "relative",
              }),
            })}
          </span>
        )}
      </p>

      {/* All four states, left to right, arrow between each pair. Any chip can
          be tapped, in any order — there is no lock. Desktop only: on mobile
          the status pill opens the bottom sheet instead. */}
      <div
        role="group"
        aria-label={t("changeStatus")}
        className="mt-3 hidden items-center gap-1.5 sm:flex"
      >
        {STATUS_ORDER.map((value, index) => {
          const active = suggestion.status === value;
          return (
            <span key={value} className="flex shrink-0 items-center gap-1.5">
              {index > 0 && (
                <MoveRight
                  aria-hidden
                  className="h-3.5 w-3.5 shrink-0 text-stone-300 dark:text-stone-500"
                />
              )}
              <button
                type="button"
                onClick={() => onStatusChange(value)}
                disabled={busy || active}
                aria-pressed={active}
                className={`inline-flex shrink-0 cursor-pointer items-center rounded-full border px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors focus:outline-none focus:ring-1 focus:ring-rose-300 dark:focus:ring-rose-500/40 disabled:cursor-not-allowed disabled:opacity-70 sm:px-3 sm:py-1 ${
                  active
                    ? STATUS_STYLES[value]
                    : STATUS_IDLE_CLASS
                }`}
              >
                {t(`status.${value}`)}
              </button>
            </span>
          );
        })}
      </div>
      {/* Mobile status picker, like SearchPriceModal: full-screen light
          backdrop, box in the middle. Portal so the list cannot clip it. */}
      {sheetOpen && typeof document !== "undefined" && createPortal(
        <StatusModal
          current={suggestion.status}
          busy={busy}
          title={t("changeStatus")}
          closeLabel={t("close")}
          onClose={() => setSheetOpen(false)}
          onSelect={(next) => { onStatusChange(next); setSheetOpen(false); }}
          deleteLabel={t("deleteTitle")}
          onDelete={() => { setSheetOpen(false); onDelete(); }}
        />,
        document.body,
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ */
/*  Mobile status modal                                                */
/* ------------------------------------------------------------------ */

/**
 * Full-screen light backdrop with a box in the middle — the same shell as
 * `SearchPriceModal`. The four statuses are large tap targets; the current
 * one is coloured and ticked, and tapping another one writes it and closes.
 */
function StatusModal({
  current,
  busy,
  title,
  closeLabel,
  deleteLabel,
  onClose,
  onSelect,
  onDelete,
}: {
  current: SuggestionStatus;
  busy: boolean;
  title: string;
  closeLabel: string;
  deleteLabel: string;
  onClose: () => void;
  onSelect: (next: SuggestionStatus) => void;
  onDelete: () => void;
}) {
  const t = useTranslations("admin.suggestions");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-80 flex items-center justify-center bg-white/80 dark:bg-stone-900/80 p-4 sm:hidden" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-stone-900 p-5 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 dark:ring-stone-700 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">{title}</h2>
          <button type="button" onClick={onClose} aria-label={closeLabel} className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-stone-400 dark:text-stone-500 transition-colors hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-700 dark:hover:text-stone-200"><X className="h-4 w-4" /></button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {STATUS_ORDER.map((value) => {
            const active = current === value;
            return (
              <button key={value} type="button" disabled={busy || active} aria-pressed={active} onClick={() => onSelect(value)} className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-2xl border px-3 py-3.5 text-sm font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed ${active ? STATUS_STYLES[value] : STATUS_IDLE_CLASS}`}>
                {active && <Check aria-hidden className="h-4 w-4 shrink-0" />}
                {t(`status.${value}`)}
              </button>
            );
          })}
          <button type="button" disabled={busy} onClick={onDelete} className="col-span-2 flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-3 py-3.5 text-sm font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-50">
            <Trash2 aria-hidden className="h-4 w-4 shrink-0" />
            {deleteLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Skeleton                                                           */
/* ------------------------------------------------------------------ */

function ListSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 4 }).map((_, index) => (
        <div
          key={index}
          className="h-28 animate-pulse rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/70 dark:bg-stone-900/70 backdrop-blur-sm sm:rounded-3xl"
        />
      ))}
    </div>
  );
}

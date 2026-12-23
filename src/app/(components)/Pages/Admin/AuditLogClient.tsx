"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  ScrollText,
  Search,
  X,
} from "lucide-react";

import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import PageWrapper from "../../utils/PageWrapper";
import ErrorState from "../../utils/ErrorState";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import { useDebouncedValue } from "../../utils/Hooks/useDebouncedValue";
import SearchCountdownButton from "../../utils/SearchCountdownButton";
import { inputClass } from "../../utils/Form/fieldStyles";
import {
  type RangeType,
  RANGES,
} from "../../../../utils/AdminRange/adminRange.utils";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const BASE = "/api/admin/audit-logs";
const PAGE_LIMIT = 25;

const ACTION_KEYS: Record<string, string> = {
  CREATE: "actions.create",
  UPDATE: "actions.update",
  DELETE: "actions.delete",
  LOGIN: "actions.login",
  LOGOUT: "actions.logout",
  ROLE_CHANGED: "actions.roleChanged",
  STATUS_CHANGED: "actions.statusChanged",
  ORDER_CREATED: "actions.orderCreated",
  ORDER_STATUS_CHANGED: "actions.orderStatusChanged",
  ORDER_CANCELLED: "actions.orderCancelled",
  PAYMENT_CAPTURED: "actions.paymentCaptured",
  PAYMENT_FAILED: "actions.paymentFailed",
  PAYMENT_REFUNDED: "actions.paymentRefunded",
  PAYMENT_DUPLICATE_CAPTURED: "actions.paymentDuplicateCaptured",
  CART_CONVERTED: "actions.cartConverted",
  FILE_UPLOADED: "actions.fileUploaded",
  FILE_DELETED: "actions.fileDeleted",
  FILE_DELETION_STARTED: "actions.fileDeletionStarted",
  FILE_DELETION_FAILED: "actions.fileDeletionFailed",
};

const ACTION_STYLES: Record<string, string> = {
  CREATE: "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  UPDATE: "border-blue-200/70 dark:border-blue-500/30 bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300",
  DELETE: "border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300",
  LOGIN: "border-sky-200/70 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300",
  LOGOUT: "border-stone-200/70 dark:border-stone-700/70 bg-stone-50 dark:bg-stone-800/60 text-stone-600 dark:text-stone-300",
  ROLE_CHANGED: "border-violet-200/70 dark:border-violet-500/30 bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300",
  STATUS_CHANGED: "border-indigo-200/70 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  ORDER_CREATED: "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  ORDER_STATUS_CHANGED: "border-indigo-200/70 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  ORDER_CANCELLED: "border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300",
  PAYMENT_CAPTURED: "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  PAYMENT_FAILED: "border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300",
  PAYMENT_REFUNDED: "border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300",
  PAYMENT_DUPLICATE_CAPTURED: "border-rose-300/70 dark:border-rose-500/40 bg-rose-100 dark:bg-rose-500/15 text-rose-800 dark:text-rose-300",
  CART_CONVERTED: "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  FILE_UPLOADED: "border-sky-200/70 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300",
  FILE_DELETED: "border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300",
  FILE_DELETION_STARTED: "border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300",
  FILE_DELETION_FAILED: "border-rose-300/70 dark:border-rose-500/40 bg-rose-100 dark:bg-rose-500/15 text-rose-800 dark:text-rose-300",
};

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type AuditLogEntry = {
  id: string;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  description: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

type Facets = {
  actions: { action: string; count: number }[];
  entityTypes: { entityType: string; count: number }[];
};

/**
 * Writes the API failed to audit since this process started. Shown as a gap
 * banner: an empty log must never read as "nothing happened" when it can also
 * mean "nothing was recorded".
 */
type AuditGapPayload = {
  total: number;
  lastFailureAt: string | null;
  recent: {
    id: string;
    occurredAt: string;
    action: string;
    entityType: string;
    entityId: string | null;
    userId: string | null;
    reason: string;
  }[];
};

type AuditLogsPayload = {
  scope: "admin" | "super_admin";
  generatedAt: string;
  range: RangeType;
  requestedRange: RangeType;
  bypassedRange: boolean;
  query: {
    search: string | null;
    action: string | null;
    entityType: string | null;
    page: number;
    limit: number;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  logs: AuditLogEntry[];
  facets: Facets;
  gap: AuditGapPayload;
};

/* ------------------------------------------------------------------ */
/*  Format helpers                                                     */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/*  Main component                                                     */
/* ------------------------------------------------------------------ */

export default function AdminAuditLogsClient() {
  const t = useTranslations("admin.audit");
  const [range, setRange] = useState<RangeType>("30d");

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [action, setAction] = useState<string>("");
  const [entityType, setEntityType] = useState<string>("");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AuditLogsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /* One request per pause, not per keystroke. */
  const debouncedSearch = useDebouncedValue(searchInput);

  useEffect(() => {
    const apply = () => {
      setSearch(debouncedSearch.trim());
      setPage(1);
    };
    apply();
  }, [debouncedSearch]);

  /* The ring on the arrow and the debounce land together; Enter or a click
     runs the same search now instead of waiting the 1.5 s out. */
  const runSearch = () => {
    setSearch(searchInput.trim());
    setPage(1);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get<AuditLogsPayload>(BASE, {
        params: {
          range,
          search: search || undefined,
          action: action || undefined,
          entity_type: entityType || undefined,
          page,
          limit: PAGE_LIMIT,
        },
        withCredentials: true,
      });
      setData(res.data);
    } catch (e) {
      setError(getAxiosErrorMessage(e, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [range, search, action, entityType, page, t]);

  useEffect(() => {
    const ahem = () => {
      load();
    };
    ahem();
  }, [load]);

  const isSuperAdmin = data?.scope === "super_admin";
  const hasActiveFilters =
    searchInput.length > 0 || action !== "" || entityType !== "";

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setAction("");
    setEntityType("");
    setPage(1);
  };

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
              {isSuperAdmin ? t("descSuper") : t("descAdmin")}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isSuperAdmin && (
              <div className="inline-flex items-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 p-0.5 backdrop-blur-sm">
                {RANGES.map((r: (typeof RANGES)[number]) => (
                  <button
                    key={r.value}
                    onClick={() => {
                      setRange(r.value);
                      setPage(1);
                    }}
                    disabled={loading}
                    className={`cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      range === r.value
                        ? "bg-rose-500 text-white shadow-sm shadow-rose-500/25"
                        : "text-stone-600 dark:text-stone-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                    }`}
                  >
                    {t(`range.${r.value}`)}
                  </button>
                ))}
              </div>
            )}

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
        </div>

        {/* Filters card */}
        <SectionDivider className="my-6" size={11} />

        <div className="mt-5">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                runSearch();
              }}
              className="relative flex-2 sm:min-w-0"
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t("searchPlaceholder")}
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
                label={t("searchAria")}
                title={t("searchTitle")}
                size={14}
                className="absolute right-2 top-1/2 -translate-y-1/2"
              />
            </form>

            <select
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
              className={`${inputClass(false)} w-full cursor-pointer text-xs text-stone-700 dark:text-stone-200 sm:w-36 sm:shrink-0`}
            >
              <option value="">{t("allActions")}</option>
              {(data?.facets.actions ?? []).map((a) => (
                <option key={a.action} value={a.action}>
                  {a.action} ({a.count})
                </option>
              ))}
            </select>

            <select
              value={entityType}
              onChange={(e) => {
                setEntityType(e.target.value);
                setPage(1);
              }}
              className={`${inputClass(false)} w-full cursor-pointer text-xs text-stone-700 dark:text-stone-200 sm:w-36 sm:shrink-0`}
            >
              <option value="">{t("allEntities")}</option>
              {(data?.facets.entityTypes ?? []).map((e) => (
                <option key={e.entityType} value={e.entityType}>
                  {e.entityType} ({e.count})
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <button
                onClick={resetFilters}
                className="cursor-pointer rounded-xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15"
              >
                {t("clear")}
              </button>
            )}
          </div>

          {data?.bypassedRange && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{t("bypassed")}</span>
            </div>
          )}
        </div>

        {data && data.gap.total > 0 && <AuditGapNotice gap={data.gap} />}

        <SectionDivider className="my-6" size={11} />

        {loading && !data && <LogsSkeleton />}

        {error && !loading && (
          <ErrorState
            title={t("errorTitle")}
            message={error}
            onRetry={() => void load()}
          />
        )}

        {data && !error && (
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1 text-xs text-stone-500 dark:text-stone-400">
              <span>
                {data.pagination.total === 0
                  ? t("noEntries")
                  : t("entryCount", { count: data.pagination.total })}
                {hasActiveFilters && ` ${t("filteredSuffix")}`}
              </span>
              {data.pagination.total > 0 && (
                <span>
                  {t("pageOf", {
                    page: data.pagination.page,
                    total: data.pagination.totalPages,
                  })}
                </span>
              )}
            </div>

            {data.logs.length === 0 ? (
              <EmptyState filtered={hasActiveFilters} />
            ) : (
              <ul className="space-y-2.5">
                {data.logs.map((log) => (
                  <LogRow key={log.id} log={log} />
                ))}
              </ul>
            )}

            {data.pagination.totalPages > 1 && (
              <Pagination
                page={data.pagination.page}
                totalPages={data.pagination.totalPages}
                loading={loading}
                onPrev={() => setPage((p) => Math.max(1, p - 1))}
                onNext={() =>
                  setPage((p) => Math.min(data.pagination.totalPages, p + 1))
                }
              />
            )}
          </div>
        )}
      </div>
    </PageWrapper>
  );
}

/* ================================================================== */
/*  Audit gap notice                                                   */
/* ================================================================== */

/**
 * Says out loud how much of the log is missing. Routes swallow an audit
 * failure so the admin's action still succeeds; the cost is a gap that has to
 * be visible, otherwise the page presents an incomplete log as the whole truth.
 */
function AuditGapNotice({ gap }: { gap: AuditGapPayload }) {
  const t = useTranslations("admin.audit");
  const [open, setOpen] = useState(false);

  return (
    <div className="mt-3 rounded-xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2.5 text-xs text-rose-800 dark:text-rose-300">
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{t("gapTitle", { count: gap.total })}</p>
          <p className="mt-0.5 text-rose-700/90 dark:text-rose-300/90">
            {gap.lastFailureAt
              ? t("gapBody", {
                  time: formatDateTime(gap.lastFailureAt),
                })
              : t("gapBodyNoTime")}
          </p>

          {gap.recent.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                className="mt-1.5 inline-flex cursor-pointer items-center gap-1 font-semibold underline-offset-2 hover:underline"
              >
                {open ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
                {t("gapShowEvents", { count: gap.recent.length })}
              </button>

              {open && (
                <ul className="mt-1.5 space-y-1">
                  {gap.recent.map((f) => (
                    <li
                      key={f.id}
                      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg bg-white/70 dark:bg-stone-900/70 px-2 py-1"
                    >
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-wide">
                        {f.action}
                      </span>
                      <span className="text-rose-700 dark:text-rose-300">
                        {f.entityType}
                        {f.entityId ? ` · ${f.entityId}` : ""}
                      </span>
                      <span className="text-stone-500 dark:text-stone-400">
                        {formatDateTime(f.occurredAt)}
                      </span>
                      <span className="font-mono text-[10px] text-stone-400 dark:text-stone-500">
                        {f.reason}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ================================================================== */
/*  Log row                                                            */
/* ================================================================== */

function LogRow({ log }: { log: AuditLogEntry }) {
  const t = useTranslations("admin.audit");
  const [open, setOpen] = useState(false);
  const hasMeta = log.metadata && Object.keys(log.metadata).length > 0;

  return (
    <li className="group overflow-hidden rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 backdrop-blur-sm transition-all hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl">
      {/* Every entry expands — an entry without metadata still shows its full
          description instead of being cut off at one line. */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-start gap-3 px-4 py-3.5 text-left sm:px-5"
      >
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center text-stone-400 dark:text-stone-500">
          {open ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                ACTION_STYLES[log.action] ??
                "border-stone-200/70 dark:border-stone-700/70 bg-stone-50 dark:bg-stone-800/60 text-stone-600 dark:text-stone-300"
              }`}
            >
              {ACTION_KEYS[log.action]
                ? t(ACTION_KEYS[log.action])
                : log.action.replace(/_/g, " ")}
            </span>
            <span className="rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-rose-500 dark:text-rose-400">
              {log.entityType}
            </span>
            <span className="text-[11px] text-stone-400 dark:text-stone-500">
              {formatDateTime(log.createdAt, { format: "relative" })} ·{" "}
              {formatDateTime(log.createdAt, { format: "long" })}
            </span>
          </div>

          <p
            className={`mt-1.5 text-sm font-medium text-stone-800 dark:text-stone-100 ${
              open ? "wrap-break-word whitespace-pre-wrap" : "line-clamp-2"
            }`}
          >
            {log.description}
          </p>

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-stone-500 dark:text-stone-400">
            <span>
              <span className="text-stone-400 dark:text-stone-500">{t("by")} </span>
              {log.userName || log.userEmail || log.userId ? (
                <>
                  <span className="font-medium text-stone-700 dark:text-stone-200">
                    {log.userName ?? "—"}
                  </span>
                  {log.userEmail && (
                    <span className="ml-1 text-stone-400 dark:text-stone-500">
                      ({log.userEmail})
                    </span>
                  )}
                </>
              ) : (
                <span className="italic text-stone-400 dark:text-stone-500">{t("system")}</span>
              )}
            </span>
            {log.entityId && (
              <span className="font-mono text-[10px] text-stone-400 dark:text-stone-500">
                {log.entityType}:{log.entityId}
              </span>
            )}
          </div>

          <p className="mt-1 font-mono text-[10px] text-stone-400 dark:text-stone-500">
            {t("idLabel", { id: log.id })}
          </p>
        </div>

        <span className="shrink-0 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-500 dark:text-rose-400">
          {open ? t("hide") : t("details")}
        </span>
      </button>

      {open && (
        <div className="space-y-3 border-t border-stone-100 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-800/60 px-4 py-3.5 sm:px-5">
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-rose-400">
              <ScrollText className="h-3 w-3" />
              {t("descriptionLabel")}
            </div>
            <p className="wrap-break-word whitespace-pre-wrap text-xs leading-relaxed text-stone-700 dark:text-stone-200">
              {log.description}
            </p>
          </div>

          {hasMeta && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-rose-400">
                <ScrollText className="h-3 w-3" />
                {t("metadataLabel")}
              </div>
              <pre className="max-h-80 overflow-auto rounded-xl border border-stone-800 bg-stone-900 dark:bg-stone-700 p-3 font-mono text-[11px] leading-relaxed text-stone-100">
                {JSON.stringify(log.metadata, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/* ================================================================== */
/*  Pagination                                                         */
/* ================================================================== */

function Pagination({
  page,
  totalPages,
  loading,
  onPrev,
  onNext,
}: {
  page: number;
  totalPages: number;
  loading: boolean;
  onPrev: () => void;
  onNext: () => void;
}) {
  const t = useTranslations("admin.audit");

  return (
    <div className="flex items-center justify-between gap-3 pt-3">
      <button
        onClick={onPrev}
        disabled={page <= 1 || loading}
        className="cursor-pointer rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
      >
        ← {t("prev")}
      </button>
      <span className="text-xs text-stone-500 dark:text-stone-400">
        {t("pageOf", { page, total: totalPages })}
      </span>
      <button
        onClick={onNext}
        disabled={page >= totalPages || loading}
        className="cursor-pointer rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {t("next")} →
      </button>
    </div>
  );
}

/* ================================================================== */
/*  Empty / error / skeleton                                           */
/* ================================================================== */

function EmptyState({ filtered }: { filtered: boolean }) {
  const t = useTranslations("admin.audit");

  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 py-12 text-center backdrop-blur-sm sm:rounded-3xl">
      <div className="flex h-11 w-11 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
        <ScrollText className="h-5 w-5" />
      </div>
      <p className="mt-1 text-sm font-semibold text-stone-800 dark:text-stone-100">
        {filtered ? t("emptyFilteredTitle") : t("emptyTitle")}
      </p>
      <p className="text-xs text-stone-500 dark:text-stone-400">
        {filtered ? t("emptyFilteredBody") : t("emptyBody")}
      </p>
    </div>
  );
}

function LogsSkeleton() {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="h-24 animate-pulse rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/70 dark:bg-stone-900/70 backdrop-blur-sm sm:rounded-3xl"
        />
      ))}
    </div>
  );
}

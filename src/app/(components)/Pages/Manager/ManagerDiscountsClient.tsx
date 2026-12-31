"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";

import ConfirmDialog from "../../utils/ConfirmDialog";
import CustomLoader from "../../CustomLoader";
import ErrorState from "../../utils/ErrorState";
import PageWrapper from "../../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import { inputClass } from "../../utils/Form/fieldStyles";
import { useDebouncedValue } from "../../utils/Hooks/useDebouncedValue";
import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import { DISCOUNT_CONDITION_CHECKERS } from "../../../../utils/Discount/conditionCheckers.util";
import {
  formatCurrency,
  formatPaise,
} from "../../../../utils/Formator/formatCurrency.util";
import { utcSqlToIstInput } from "../../../../utils/Discount/discountTime.util";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import type {
  DiscountAppliesTo,
  DiscountStatsResponse,
  DiscountValueType,
  DiscountView,
} from "../../../../types/Discount/discount.types";
import type { AdminDiscountListResponse } from "../../../../utils/zod/discount/discount.zod";

const BASE = "/api/manager/discounts";
const PAGE_LIMIT = 25;

type DiscountFormState = {
  code: string;
  appliesTo: DiscountAppliesTo;
  valueType: DiscountValueType;
  value: string;
  maxDiscount: string;
  startsAt: string;
  endsAt: string;
  usageLimit: string;
  perUserLimit: string;
  priority: string;
  isActive: boolean;
  newUserOnly: boolean;
  minSubtotal: string;
};

function toInputDateTime(sql: string | null): string {
  return utcSqlToIstInput(sql);
}

function fromInputDateTime(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  const withSeconds = value.length === 16 ? `${value}:00` : value;
  return withSeconds.replace("T", " ");
}

function initialForm(discount: DiscountView | null): DiscountFormState {
  if (!discount) {
    return {
      code: "",
      appliesTo: "items_subtotal",
      valueType: "percent",
      value: "",
      maxDiscount: "",
      startsAt: "",
      endsAt: "",
      usageLimit: "",
      perUserLimit: "",
      priority: "0",
      isActive: true,
      newUserOnly: false,
      minSubtotal: "",
    };
  }
  const conditions = discount.conditions ?? {};
  const minSubtotal =
    typeof conditions.minSubtotal === "number" ? conditions.minSubtotal : null;
  return {
    code: discount.code,
    appliesTo: discount.appliesTo,
    valueType: discount.valueType,
    value: String(discount.value / 100),
    maxDiscount:
      discount.maxDiscountPaise !== null
        ? String(discount.maxDiscountPaise / 100)
        : "",
    startsAt: toInputDateTime(discount.startsAt),
    endsAt: toInputDateTime(discount.endsAt),
    usageLimit: discount.usageLimit !== null ? String(discount.usageLimit) : "",
    perUserLimit:
      discount.perUserLimit !== null ? String(discount.perUserLimit) : "",
    priority: String(discount.priority),
    isActive: discount.isActive,
    newUserOnly: conditions.newUserOnly === true,
    minSubtotal: minSubtotal !== null ? String(minSubtotal / 100) : "",
  };
}

function extractError(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as
      | { error?: string; details?: Record<string, string[]> }
      | undefined;
    if (data?.details) {
      const first = Object.values(data.details).flat()[0];
      if (first) return first;
    }
    if (data?.error) return data.error;
  }
  return fallback;
}

function suggestDiscountCode(form: DiscountFormState): string {
  const raw = Number(form.value);
  if (!Number.isFinite(raw) || raw <= 0) return "";
  const num = String(Number(raw.toFixed(2))).replace(".", "");
  if (form.valueType === "percent") {
    if (form.appliesTo === "items_subtotal") return `SAVE${num}`;
    if (form.appliesTo === "delivery_fee") {
      return raw >= 100 ? "FREESHIP" : `SHIP${num}`;
    }
    return `FEE${num}`;
  }
  if (form.appliesTo === "items_subtotal") return `FLAT${num}`;
  if (form.appliesTo === "delivery_fee") return `SHIP${num}`;
  return `FEEFLAT${num}`;
}

function conditionKeys(): string[] {
  return Object.keys(DISCOUNT_CONDITION_CHECKERS);
}

export default function ManagerDiscountsClient() {
  const t = useTranslations("admin.discounts");

  const [data, setData] = useState<AdminDiscountListResponse | null>(null);
  const [stats, setStats] = useState<DiscountStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "inactive">("all");
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DiscountView | null>(null);
  const [form, setForm] = useState<DiscountFormState>(initialForm(null));
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DiscountView | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [reportTarget, setReportTarget] = useState<DiscountView | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    const apply = () => {
      setSearch(debouncedSearch.trim());
      setPage(1);
    };
    apply();
  }, [debouncedSearch]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get<AdminDiscountListResponse>(BASE, {
        params: {
          search: search || undefined,
          status,
          page,
          limit: PAGE_LIMIT,
        },
      });
      setData(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [page, search, status, t]);

  const loadStats = useCallback(async () => {
    try {
      const res = await axios.get<DiscountStatsResponse>(`${BASE}/reports`);
      setStats(res.data);
    } catch {
      /* the list still works without the report cards */
    }
  }, []);

  useEffect(() => {
    const run = () => {
      void load();
    };
    run();
  }, [load]);

  useEffect(() => {
    const run = () => {
      void loadStats();
    };
    run();
  }, [loadStats]);

  const statsById = useMemo(() => {
    const map = new Map<string, DiscountStatsResponse["stats"][number]>();
    for (const item of stats?.stats ?? []) map.set(item.discountId, item);
    return map;
  }, [stats]);

  const snapshot = useMemo(() => {
    const list = stats?.stats ?? [];
    return {
      total: list.length,
      active: list.filter((item) => item.isActive).length,
      uses: stats?.totals.totalUses ?? 0,
      givenPaise: stats?.totals.totalDiscountGivenPaise ?? 0,
    };
  }, [stats]);

  const money = (paise: number) =>
    formatPaise(paise, { maximumFractionDigits: 2, minimumFractionDigits: 2 });

  const openCreate = () => {
    setEditing(null);
    setForm(initialForm(null));
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (discount: DiscountView) => {
    setEditing(discount);
    setForm(initialForm(discount));
    setFormError(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    if (saving) return;
    setFormOpen(false);
    setEditing(null);
    setFormError(null);
  };

  async function copyCode(discount: DiscountView) {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("clipboard unavailable");
      }
      await navigator.clipboard.writeText(discount.code);
      setCopiedId(discount.id);
      toast.success(t("codeCopied"));
      window.setTimeout(() => {
        setCopiedId((current) => (current === discount.id ? null : current));
      }, 1600);
    } catch {
      toast.error(t("copyFailed"));
    }
  }

  async function handleSave() {
    if (saving) return;
    setFormError(null);

    if (form.code.trim().length < 2) {
      setFormError(t("invalidCode"));
      return;
    }
    const rawValue = Number(form.value);
    if (!Number.isFinite(rawValue) || rawValue <= 0) {
      setFormError(t("invalidValue"));
      return;
    }
    if (form.valueType === "percent" && (rawValue < 1 || rawValue > 100)) {
      setFormError(t("invalidPercent"));
      return;
    }
    let maxDiscount: number | null = null;
    if (form.valueType === "percent" && form.maxDiscount.trim() !== "") {
      const rawMax = Number(form.maxDiscount);
      if (!Number.isFinite(rawMax) || rawMax <= 0) {
        setFormError(t("invalidMaxDiscount"));
        return;
      }
      maxDiscount = Math.round(rawMax * 100);
    }

    const conditions: Record<string, unknown> = {};
    if (form.newUserOnly) conditions.newUserOnly = true;
    if (form.minSubtotal.trim() !== "") {
      const rawMin = Number(form.minSubtotal);
      if (!Number.isFinite(rawMin) || rawMin < 0) {
        setFormError(t("invalidMinSubtotal"));
        return;
      }
      conditions.minSubtotal = Math.round(rawMin * 100);
    }

    const parseLimit = (raw: string, fallbackMessage: string): number | null => {
      if (raw.trim() === "") return null;
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 1) {
        throw new Error(fallbackMessage);
      }
      return Math.trunc(value);
    };

    let usageLimit: number | null;
    let perUserLimit: number | null;
    let priority: number;
    try {
      usageLimit = parseLimit(form.usageLimit, t("invalidLimit"));
      perUserLimit = parseLimit(form.perUserLimit, t("invalidLimit"));
      const rawPriority = Number(form.priority || "0");
      if (!Number.isFinite(rawPriority)) throw new Error(t("invalidPriority"));
      priority = Math.trunc(rawPriority);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t("invalidValue"));
      return;
    }

    const payload = {
      code: form.code.trim(),
      appliesTo: form.appliesTo,
      valueType: form.valueType,
      value: Math.round(rawValue * 100),
      maxDiscount,
      conditions,
      usageLimit,
      perUserLimit,
      priority,
      startsAt: fromInputDateTime(form.startsAt),
      endsAt: fromInputDateTime(form.endsAt),
      isActive: form.isActive,
    };

    setSaving(true);
    try {
      if (editing) {
        await axios.patch(`${BASE}/${editing.id}`, payload);
        toast.success(t("updated"));
      } else {
        await axios.post(BASE, payload);
        toast.success(t("created"));
      }
      setFormOpen(false);
      setEditing(null);
      await Promise.all([load(), loadStats()]);
    } catch (err) {
      setFormError(
        extractError(err, editing ? t("updateFailed") : t("createFailed")),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await axios.delete(`${BASE}/${deleteTarget.id}`);
      toast.success(t("deleted"));
      setDeleteTarget(null);
      await Promise.all([load(), loadStats()]);
    } catch (err) {
      toast.error(extractError(err, t("deleteFailed")));
    } finally {
      setDeleting(false);
    }
  }

  const hasActiveFilters = search !== "" || status !== "all";

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setStatus("all");
    setPage(1);
  };

  const appliesLabel = (value: DiscountAppliesTo) =>
    value === "items_subtotal"
      ? t("appliesItems")
      : value === "delivery_fee"
        ? t("appliesDelivery")
        : t("appliesFee");

  const valueSummary = (discount: DiscountView) => {
    const component = appliesLabel(discount.appliesTo);
    if (discount.valueType === "flat") {
      return t("valueFlat", { amount: money(discount.value), component });
    }
    const cap =
      discount.maxDiscountPaise !== null
        ? ` (${t("maxCap", { amount: money(discount.maxDiscountPaise) })})`
        : "";
    return `${t("valuePercent", { percent: discount.value / 100, component })}${cap}`;
  };

  const conditionsSummary = (discount: DiscountView) => {
    const entries = Object.entries(discount.conditions ?? {});
    if (entries.length === 0) return t("everyone");
    return entries
      .map(([key, value]) => {
        if (key === "newUserOnly") {
          return value === true ? t("newUserOnlyLabel") : null;
        }
        if (key === "minSubtotal" && typeof value === "number") {
          return `${t("minSubtotalShort", { amount: money(value) })}`;
        }
        return `${key}: ${String(value)}`;
      })
      .filter(Boolean)
      .join(" · ");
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

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void load();
                void loadStats();
              }}
              disabled={loading}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50 sm:rounded-full sm:py-1.5"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span>{t("refresh")}</span>
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-rose-500 px-3 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 sm:rounded-full sm:py-1.5"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {t("newDiscount")}
            </button>
          </div>
        </div>

        <SectionDivider className="my-6" size={11} />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <SnapshotCard label={t("cards.total")} value={String(snapshot.total)} />
          <SnapshotCard label={t("cards.active")} value={String(snapshot.active)} />
          <SnapshotCard label={t("cards.redeemedUses")} value={String(snapshot.uses)} />
          <SnapshotCard
            label={t("cards.discountGiven")}
            value={money(snapshot.givenPaise)}
          />
        </div>

        <div className="mt-5 flex flex-col gap-2.5 rounded-2xl border border-white/60 p-3 dark:border-stone-700/60 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
            <input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchAria")}
              className={`${inputClass()} py-2 pl-9 text-xs`}
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                aria-label={t("clearSearch")}
                className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:text-stone-500 dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as "all" | "active" | "inactive");
              setPage(1);
            }}
            aria-label={t("statusFilter")}
            className={`${inputClass()} w-full py-2 text-xs sm:w-40`}
          >
            <option value="all">{t("statusAll")}</option>
            <option value="active">{t("statusActive")}</option>
            <option value="inactive">{t("statusInactive")}</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="cursor-pointer rounded-xl border border-rose-200/70 bg-rose-50/60 px-2.5 py-2 text-xs font-semibold text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400"
            >
              {t("clearFilters")}
            </button>
          )}
        </div>

        <SectionDivider className="my-6" size={11} />

        {loading && !data && (
          <CustomLoader fullScreen={false} label={t("loading")} />
        )}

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

            {data.discounts.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 bg-white/70 px-6 py-14 text-center dark:border-rose-500/30 dark:bg-stone-900/70">
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-200/70 bg-rose-50 text-rose-400 dark:border-rose-500/30 dark:bg-rose-500/10">
                  <Tag className="h-5 w-5" />
                </span>
                <h3 className="mt-3 text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {hasActiveFilters
                    ? t("emptyFilteredTitle")
                    : t("emptyTitle")}
                </h3>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-stone-600 dark:text-stone-300">
                  {hasActiveFilters ? t("emptyFilteredBody") : t("emptyBody")}
                </p>
              </div>
            ) : (
              <ul className="space-y-3">
                {data.discounts.map((discount) => {
                  const rowStats = statsById.get(discount.id);
                  return (
                    <li
                      key={discount.id}
                      className="rounded-2xl border border-rose-100 bg-white/90 p-4 dark:border-rose-500/20 dark:bg-stone-900/90"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void copyCode(discount)}
                              title={t("copyCode")}
                              aria-label={t("copyCode")}
                              className="cursor-pointer rounded-lg font-mono text-sm font-bold tracking-wide text-stone-900 transition-colors hover:text-rose-600 dark:text-stone-100 dark:hover:text-rose-400"
                            >
                              {discount.code}
                            </button>
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                discount.isActive
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                                  : "border-stone-200 bg-stone-100 text-stone-600 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300"
                              }`}
                            >
                              {discount.isActive
                                ? t("statusActive")
                                : t("statusInactive")}
                            </span>
                          </div>
                          <p className="mt-1 text-xs font-medium text-stone-700 dark:text-stone-200">
                            {valueSummary(discount)}
                          </p>
                          <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">
                            {conditionsSummary(discount)}
                          </p>
                          <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">
                            {discount.startsAt || discount.endsAt
                              ? `${discount.startsAt ? formatDateTime(discount.startsAt, { format: "long" }) : t("always")} - ${discount.endsAt ? formatDateTime(discount.endsAt, { format: "long" }) : t("always")}`
                              : t("noWindow")}
                            {" · "}
                            {t("limitsSummary", {
                              uses:
                                discount.usageLimit !== null
                                  ? String(discount.usageLimit)
                                  : t("unlimited"),
                              perUser:
                                discount.perUserLimit !== null
                                  ? String(discount.perUserLimit)
                                  : t("unlimited"),
                            })}
                            {" · "}
                            {t("priorityShort", { value: discount.priority })}
                          </p>
                          <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">
                            {t("metricsSummary", {
                              uses: rowStats?.totalUses ?? 0,
                              users: rowStats?.uniqueUsers ?? 0,
                              given: money(rowStats?.totalDiscountGivenPaise ?? 0),
                            })}
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void copyCode(discount)}
                            title={
                              copiedId === discount.id
                                ? t("copied")
                                : t("copyCode")
                            }
                            aria-label={
                              copiedId === discount.id
                                ? t("copied")
                                : t("copyCode")
                            }
                            className={`inline-flex cursor-pointer items-center justify-center rounded-full border p-1.5 transition-colors ${
                              copiedId === discount.id
                                ? "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400"
                                : "border-stone-200 bg-white text-stone-600 hover:border-rose-200 hover:text-rose-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-rose-500/30 dark:hover:text-rose-400"
                            }`}
                          >
                            {copiedId === discount.id ? (
                              <Check className="h-3.5 w-3.5" aria-hidden />
                            ) : (
                              <Copy className="h-3.5 w-3.5" aria-hidden />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setReportTarget(discount)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-600 transition-colors hover:border-rose-200 hover:text-rose-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-rose-500/30 dark:hover:text-rose-400"
                          >
                            <BarChart3 className="h-3.5 w-3.5" aria-hidden />
                            {t("report")}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(discount)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-600 transition-colors hover:border-rose-200 hover:text-rose-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-rose-500/30 dark:hover:text-rose-400"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden />
                            {t("edit")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(discount)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50 dark:border-rose-500/30 dark:bg-stone-900 dark:text-rose-400 dark:hover:bg-rose-500/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden />
                            {t("delete")}
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {data.pagination.totalPages > 1 && (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                  disabled={page <= 1 || loading}
                  className="cursor-pointer rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-600 transition-colors hover:border-rose-200 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-rose-500/30 dark:hover:text-rose-400"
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
                  className="cursor-pointer rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-600 transition-colors hover:border-rose-200 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-rose-500/30 dark:hover:text-rose-400"
                >
                  {t("next")}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {formOpen && (
        <DiscountFormModal
          isEditing={editing !== null}
          form={form}
          setForm={setForm}
          error={formError}
          saving={saving}
          onSave={() => void handleSave()}
          onClose={closeForm}
          labels={{
            title: editing ? t("editTitle") : t("createTitle"),
            code: t("fieldCode"),
            appliesTo: t("fieldAppliesTo"),
            valueType: t("fieldValueType"),
            value:
              form.valueType === "flat"
                ? t("fieldValueFlat")
                : t("fieldValuePercent"),
            maxDiscount: t("fieldMaxDiscount"),
            startsAt: t("fieldStartsAt"),
            endsAt: t("fieldEndsAt"),
            usageLimit: t("fieldUsageLimit"),
            perUserLimit: t("fieldPerUserLimit"),
            priority: t("fieldPriority"),
            isActive: t("fieldIsActive"),
            conditions: t("fieldConditions"),
            conditionsHint: t("conditionsHint"),
            appliesItems: t("appliesItems"),
            appliesDelivery: t("appliesDelivery"),
            appliesFee: t("appliesFee"),
            flat: t("typeFlat"),
            percent: t("typePercent"),
            newUserOnly: t("newUserOnlyLabel"),
            minSubtotal: t("minSubtotalLabel"),
            cancel: t("cancel"),
            save: t("save"),
            saving: t("saving"),
            close: t("close"),
          }}
        />
      )}

      {reportTarget && (
        <DiscountReportModal
          discount={reportTarget}
          onClose={() => setReportTarget(null)}
        />
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("deleteTitle")}
        description={
          deleteTarget
            ? t("deleteConfirm", { code: deleteTarget.code })
            : ""
        }
        confirmLabel={t("deleteYes")}
        cancelLabel={t("keep")}
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </PageWrapper>
  );
}

function SnapshotCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-rose-100 bg-white/90 p-4 dark:border-rose-500/20 dark:bg-stone-900/90">
      <p className="text-[10px] font-semibold tracking-wider text-stone-400 uppercase dark:text-stone-500">
        {label}
      </p>
      <p className="mt-1 text-lg font-bold tabular-nums text-stone-900 dark:text-stone-100">
        {value}
      </p>
    </div>
  );
}

type FormLabels = {
  title: string;
  code: string;
  appliesTo: string;
  valueType: string;
  value: string;
  maxDiscount: string;
  startsAt: string;
  endsAt: string;
  usageLimit: string;
  perUserLimit: string;
  priority: string;
  isActive: string;
  conditions: string;
  conditionsHint: string;
  appliesItems: string;
  appliesDelivery: string;
  appliesFee: string;
  flat: string;
  percent: string;
  newUserOnly: string;
  minSubtotal: string;
  cancel: string;
  save: string;
  saving: string;
  close: string;
};

function DiscountFormModal({
  isEditing,
  form,
  setForm,
  error,
  saving,
  onSave,
  onClose,
  labels,
}: {
  isEditing: boolean;
  form: DiscountFormState;
  setForm: React.Dispatch<React.SetStateAction<DiscountFormState>>;
  error: string | null;
  saving: boolean;
  onSave: () => void;
  onClose: () => void;
  labels: FormLabels;
}) {
  const t = useTranslations("admin.discounts");
  const [mode, setMode] = useState<"form" | "quiz">("form");

  if (typeof document === "undefined") return null;

  const update = <K extends keyof DiscountFormState>(
    key: K,
    value: DiscountFormState[K],
  ) => setForm((prev) => ({ ...prev, [key]: value }));

  const keys = conditionKeys();

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={labels.title}
      className="fixed inset-0 z-80 flex items-center justify-center bg-stone-900/30 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
            {labels.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label={labels.close}
            className="shrink-0 cursor-pointer rounded-full p-1.5 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-stone-500 dark:hover:bg-stone-800 dark:hover:text-stone-200"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="mt-3 inline-flex rounded-full border border-stone-200 bg-stone-50 p-0.5 text-[11px] font-semibold dark:border-stone-700 dark:bg-stone-800/60">
          <button
            type="button"
            onClick={() => setMode("form")}
            disabled={saving}
            className={`cursor-pointer rounded-full px-3 py-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              mode === "form"
                ? "bg-white text-rose-600 shadow-sm dark:bg-stone-900 dark:text-rose-400"
                : "text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200"
            }`}
          >
            {t("modeForm")}
          </button>
          <button
            type="button"
            onClick={() => setMode("quiz")}
            disabled={saving}
            className={`cursor-pointer rounded-full px-3 py-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              mode === "quiz"
                ? "bg-white text-rose-600 shadow-sm dark:bg-stone-900 dark:text-rose-400"
                : "text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200"
            }`}
          >
            {t("modeQuiz")}
          </button>
        </div>

        {mode === "quiz" ? (
          <DiscountQuiz
            form={form}
            setForm={setForm}
            error={error}
            saving={saving}
            isEditing={isEditing}
            onSave={onSave}
          />
        ) : (
          <>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
              {labels.code}
            </span>
            <input
              value={form.code}
              onChange={(event) => update("code", event.target.value.toUpperCase())}
              className={`${inputClass()} text-xs font-mono tracking-wide uppercase`}
              placeholder="SAVE10"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
              {labels.appliesTo}
            </span>
            <select
              value={form.appliesTo}
              onChange={(event) =>
                update("appliesTo", event.target.value as DiscountAppliesTo)
              }
              className={`${inputClass()} text-xs`}
            >
              <option value="items_subtotal">{labels.appliesItems}</option>
              <option value="delivery_fee">{labels.appliesDelivery}</option>
              <option value="razorpay_fee">{labels.appliesFee}</option>
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
              {labels.valueType}
            </span>
            <select
              value={form.valueType}
              onChange={(event) => {
                const next = event.target.value as DiscountValueType;
                setForm((prev) => ({
                  ...prev,
                  valueType: next,
                  ...(next === "flat" ? { maxDiscount: "" } : {}),
                }));
              }}
              className={`${inputClass()} text-xs`}
            >
              <option value="percent">{labels.percent}</option>
              <option value="flat">{labels.flat}</option>
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
              {labels.value}
            </span>
            <input
              type="number"
              min={form.valueType === "percent" ? 1 : 0}
              max={form.valueType === "percent" ? 100 : undefined}
              step="0.01"
              value={form.value}
              onChange={(event) => update("value", event.target.value)}
              className={`${inputClass()} text-xs`}
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
              {labels.maxDiscount}
            </span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={form.maxDiscount}
              disabled={form.valueType !== "percent"}
              onChange={(event) => update("maxDiscount", event.target.value)}
              className={`${inputClass()} text-xs`}
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
              {labels.priority}
            </span>
            <input
              type="number"
              step={1}
              value={form.priority}
              onChange={(event) => update("priority", event.target.value)}
              className={`${inputClass()} text-xs`}
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
              {labels.startsAt}
            </span>
            <input
              type="datetime-local"
              value={form.startsAt}
              onChange={(event) => update("startsAt", event.target.value)}
              className={`${inputClass()} text-xs`}
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
              {labels.endsAt}
            </span>
            <input
              type="datetime-local"
              value={form.endsAt}
              onChange={(event) => update("endsAt", event.target.value)}
              className={`${inputClass()} text-xs`}
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
              {labels.usageLimit}
            </span>
            <input
              type="number"
              min={1}
              step={1}
              value={form.usageLimit}
              onChange={(event) => update("usageLimit", event.target.value)}
              className={`${inputClass()} text-xs`}
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
              {labels.perUserLimit}
            </span>
            <input
              type="number"
              min={1}
              step={1}
              value={form.perUserLimit}
              onChange={(event) => update("perUserLimit", event.target.value)}
              className={`${inputClass()} text-xs`}
            />
          </label>
        </div>

        <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700 dark:text-stone-200">
          <input
            type="checkbox"
            checked={form.isActive}
            onChange={(event) => update("isActive", event.target.checked)}
            className="h-4 w-4 accent-rose-500"
          />
          {labels.isActive}
        </label>

        <div className="mt-4 rounded-2xl border border-stone-100 p-3 dark:border-stone-800">
          <p className="text-[11px] font-semibold text-stone-600 dark:text-stone-300">
            {labels.conditions}
          </p>
          <p className="mt-0.5 text-[10px] text-stone-400 dark:text-stone-500">
            {labels.conditionsHint}
          </p>
          <div className="mt-2 space-y-2">
            {keys.map((key) => {
              if (key === "newUserOnly") {
                return (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center gap-2 text-xs text-stone-700 dark:text-stone-200"
                  >
                    <input
                      type="checkbox"
                      checked={form.newUserOnly}
                      onChange={(event) =>
                        update("newUserOnly", event.target.checked)
                      }
                      className="h-4 w-4 accent-rose-500"
                    />
                    {labels.newUserOnly}
                  </label>
                );
              }
              if (key === "minSubtotal") {
                return (
                  <label key={key} className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                      {labels.minSubtotal}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.minSubtotal}
                      onChange={(event) =>
                        update("minSubtotal", event.target.value)
                      }
                      className={`${inputClass()} text-xs`}
                    />
                  </label>
                );
              }
              return null;
            })}
          </div>
        </div>

        {error && (
          <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </p>
        )}

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="cursor-pointer rounded-full border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-600 transition-colors hover:border-rose-200 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-rose-500/30 dark:hover:text-rose-400"
          >
            {labels.cancel}
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? labels.saving : labels.save}
          </button>
        </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

type QuizStepId =
  | "component"
  | "type"
  | "value"
  | "code"
  | "eligibility"
  | "limits"
  | "schedule"
  | "review";

const QUIZ_STEPS: QuizStepId[] = [
  "component",
  "type",
  "value",
  "code",
  "eligibility",
  "limits",
  "schedule",
  "review",
];

function DiscountQuiz({
  form,
  setForm,
  error,
  saving,
  isEditing,
  onSave,
}: {
  form: DiscountFormState;
  setForm: React.Dispatch<React.SetStateAction<DiscountFormState>>;
  error: string | null;
  saving: boolean;
  isEditing: boolean;
  onSave: () => void;
}) {
  const t = useTranslations("admin.discounts");
  const [stepIndex, setStepIndex] = useState(0);
  const step = QUIZ_STEPS[stepIndex];
  const isLast = step === "review";

  const update = <K extends keyof DiscountFormState>(
    key: K,
    value: DiscountFormState[K],
  ) => setForm((prev) => ({ ...prev, [key]: value }));

  const appliesOptions: { value: DiscountAppliesTo; label: string }[] = [
    { value: "items_subtotal", label: t("appliesItems") },
    { value: "delivery_fee", label: t("appliesDelivery") },
    { value: "razorpay_fee", label: t("appliesFee") },
  ];
  const typeOptions: { value: DiscountValueType; label: string }[] = [
    { value: "percent", label: t("typePercent") },
    { value: "flat", label: t("typeFlat") },
  ];

  const stepError = (() => {
    if (step === "value") {
      if (form.value.trim() === "") return null;
      const n = Number(form.value);
      if (!Number.isFinite(n) || n <= 0) return t("invalidValue");
      if (form.valueType === "percent" && (n < 1 || n > 100)) {
        return t("invalidPercent");
      }
      if (form.valueType === "percent" && form.maxDiscount.trim() !== "") {
        const max = Number(form.maxDiscount);
        if (!Number.isFinite(max) || max <= 0) return t("invalidMaxDiscount");
      }
    }
    if (step === "code") {
      const code = form.code.trim();
      if (code.length > 0 && code.length < 2) return t("invalidCode");
    }
    if (step === "eligibility" && form.minSubtotal.trim() !== "") {
      const min = Number(form.minSubtotal);
      if (!Number.isFinite(min) || min < 0) return t("invalidMinSubtotal");
    }
    if (step === "limits") {
      for (const raw of [form.usageLimit, form.perUserLimit]) {
        if (raw.trim() === "") continue;
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 1) return t("invalidLimit");
      }
      if (form.priority.trim() !== "" && !Number.isFinite(Number(form.priority))) {
        return t("invalidPriority");
      }
    }
    if (
      step === "schedule" &&
      form.startsAt &&
      form.endsAt &&
      form.endsAt <= form.startsAt
    ) {
      return t("quiz.invalidWindow");
    }
    return null;
  })();

  const canNext = (() => {
    if (stepError) return false;
    if (step === "value") {
      const n = Number(form.value);
      return form.value.trim() !== "" && Number.isFinite(n) && n > 0;
    }
    if (step === "code") return form.code.trim().length >= 2;
    return true;
  })();

  const suggestion = suggestDiscountCode(form);

  function handleNext() {
    if (!canNext || isLast || saving) return;
    if (step === "value" && form.code.trim() === "" && suggestion) {
      setForm((prev) => ({ ...prev, code: suggestion }));
    }
    setStepIndex((index) => Math.min(index + 1, QUIZ_STEPS.length - 1));
  }

  function handleBack() {
    if (saving) return;
    setStepIndex((index) => Math.max(index - 1, 0));
  }

  const prompt =
    step === "component"
      ? t("quiz.componentPrompt")
      : step === "type"
        ? t("quiz.typePrompt")
        : step === "value"
          ? form.valueType === "percent"
            ? t("quiz.valuePercentPrompt")
            : t("quiz.valueFlatPrompt")
          : step === "code"
            ? t("quiz.codePrompt")
            : step === "eligibility"
              ? t("quiz.eligibilityPrompt")
              : step === "limits"
                ? t("quiz.limitsPrompt")
                : step === "schedule"
                  ? t("quiz.schedulePrompt")
                  : t("quiz.reviewPrompt");

  const hint =
    step === "component"
      ? t("quiz.componentHint")
      : step === "type"
        ? t("quiz.typeHint")
        : step === "value"
          ? t("quiz.valueHint")
          : step === "code"
            ? t("quiz.codeHint")
            : step === "eligibility"
              ? t("quiz.eligibilityHint")
              : step === "limits"
                ? t("quiz.limitsHint")
                : step === "schedule"
                  ? t("quiz.scheduleHint")
                  : t("quiz.reviewHint");

  const optionClass = (selected: boolean) =>
    `flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left text-xs font-semibold transition-colors ${
      selected
        ? "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-300"
        : "border-stone-200 bg-white text-stone-700 hover:border-rose-200 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:border-rose-500/30"
    }`;

  const componentLabel = appliesOptions.find(
    (option) => option.value === form.appliesTo,
  )?.label ?? "";
  const money = (value: number) =>
    formatCurrency(value, {
      maximumFractionDigits: 2,
      minimumFractionDigits: 2,
    });
  const valueText =
    form.valueType === "percent"
      ? `${form.value}%${
          form.maxDiscount.trim() !== ""
            ? ` (${t("maxCap", { amount: money(Number(form.maxDiscount)) })})`
            : ""
        }`
      : money(Number(form.value));
  const eligibilityParts = [
    form.newUserOnly ? t("newUserOnlyLabel") : null,
    form.minSubtotal.trim() !== ""
      ? t("minSubtotalShort", { amount: money(Number(form.minSubtotal)) })
      : null,
  ].filter(Boolean);
  const eligibilityText =
    eligibilityParts.length > 0
      ? eligibilityParts.join(" · ")
      : t("everyone");
  const limitsText = t("limitsSummary", {
    uses: form.usageLimit.trim() !== "" ? form.usageLimit : t("unlimited"),
    perUser:
      form.perUserLimit.trim() !== "" ? form.perUserLimit : t("unlimited"),
  });
  const windowText =
    !form.startsAt && !form.endsAt
      ? t("noWindow")
      : `${form.startsAt ? form.startsAt.replace("T", " ") : t("always")} - ${
          form.endsAt ? form.endsAt.replace("T", " ") : t("always")
        }`;
  const progressPercent = Math.round(
    ((stepIndex + 1) / QUIZ_STEPS.length) * 100,
  );

  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-2 text-[10px] font-semibold tracking-wider text-stone-400 uppercase dark:text-stone-500">
        <span>
          {t("quiz.questionOf", {
            current: stepIndex + 1,
            total: QUIZ_STEPS.length,
          })}
        </span>
        <span>{progressPercent}%</span>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
        <div
          className="h-full rounded-full bg-rose-500 transition-all"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <h3 className="mt-4 text-sm font-semibold text-stone-900 dark:text-stone-100">
        {prompt}
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
        {hint}
      </p>

      <div className="mt-3 space-y-3">
        {step === "component" && (
          <div className="space-y-2">
            {appliesOptions.map((option) => {
              const selected = form.appliesTo === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => update("appliesTo", option.value)}
                  className={optionClass(selected)}
                >
                  <span>{option.label}</span>
                  {selected && <Check className="h-4 w-4 shrink-0" aria-hidden />}
                </button>
              );
            })}
          </div>
        )}

        {step === "type" && (
          <div className="space-y-2">
            {typeOptions.map((option) => {
              const selected = form.valueType === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      valueType: option.value,
                      ...(option.value === "flat" ? { maxDiscount: "" } : {}),
                    }))
                  }
                  className={optionClass(selected)}
                >
                  <span>{option.label}</span>
                  {selected && <Check className="h-4 w-4 shrink-0" aria-hidden />}
                </button>
              );
            })}
          </div>
        )}

        {step === "value" && (
          <>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                {form.valueType === "percent"
                  ? t("fieldValuePercent")
                  : t("fieldValueFlat")}
              </span>
              <input
                type="number"
                min={form.valueType === "percent" ? 1 : 0}
                max={form.valueType === "percent" ? 100 : undefined}
                step="0.01"
                value={form.value}
                onChange={(event) => update("value", event.target.value)}
                className={`${inputClass()} text-xs`}
              />
            </label>
            {form.valueType === "percent" && (
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                  {t("quiz.capLabel")}
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.maxDiscount}
                  onChange={(event) => update("maxDiscount", event.target.value)}
                  className={`${inputClass()} text-xs`}
                />
                <span className="mt-1 block text-[10px] text-stone-400 dark:text-stone-500">
                  {t("quiz.capHint")}
                </span>
              </label>
            )}
          </>
        )}

        {step === "code" && (
          <>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                {t("fieldCode")}
              </span>
              <input
                value={form.code}
                onChange={(event) =>
                  update("code", event.target.value.toUpperCase())
                }
                className={`${inputClass()} font-mono text-xs tracking-wide uppercase`}
                placeholder="SAVE10"
              />
            </label>
            {suggestion && suggestion !== form.code.trim() && (
              <button
                type="button"
                onClick={() => update("code", suggestion)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400"
              >
                {t("quiz.useSuggestion")}: {suggestion}
              </button>
            )}
          </>
        )}

        {step === "eligibility" && (
          <>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-stone-700 dark:text-stone-200">
              <input
                type="checkbox"
                checked={form.newUserOnly}
                onChange={(event) =>
                  update("newUserOnly", event.target.checked)
                }
                className="h-4 w-4 accent-rose-500"
              />
              {t("newUserOnlyLabel")}
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                {t("minSubtotalLabel")}
              </span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={form.minSubtotal}
                onChange={(event) => update("minSubtotal", event.target.value)}
                className={`${inputClass()} text-xs`}
              />
            </label>
          </>
        )}

        {step === "limits" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                {t("fieldUsageLimit")}
              </span>
              <input
                type="number"
                min={1}
                step={1}
                value={form.usageLimit}
                onChange={(event) => update("usageLimit", event.target.value)}
                className={`${inputClass()} text-xs`}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                {t("fieldPerUserLimit")}
              </span>
              <input
                type="number"
                min={1}
                step={1}
                value={form.perUserLimit}
                onChange={(event) =>
                  update("perUserLimit", event.target.value)
                }
                className={`${inputClass()} text-xs`}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                {t("fieldPriority")}
              </span>
              <input
                type="number"
                step={1}
                value={form.priority}
                onChange={(event) => update("priority", event.target.value)}
                className={`${inputClass()} text-xs`}
              />
            </label>
          </div>
        )}

        {step === "schedule" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                {t("quiz.startsAtLabel")}
              </span>
              <input
                type="datetime-local"
                value={form.startsAt}
                onChange={(event) => update("startsAt", event.target.value)}
                className={`${inputClass()} text-xs`}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                {t("quiz.endsAtLabel")}
              </span>
              <input
                type="datetime-local"
                value={form.endsAt}
                onChange={(event) => update("endsAt", event.target.value)}
                className={`${inputClass()} text-xs`}
              />
            </label>
          </div>
        )}

        {step === "review" && (
          <>
            <dl className="divide-y divide-stone-100 rounded-2xl border border-stone-100 dark:divide-stone-800 dark:border-stone-800">
              <QuizSummaryRow
                label={t("quiz.summaryCode")}
                value={form.code.trim() || "—"}
              />
              <QuizSummaryRow
                label={t("quiz.summaryComponent")}
                value={componentLabel}
              />
              <QuizSummaryRow
                label={t("quiz.summaryValue")}
                value={valueText}
              />
              <QuizSummaryRow
                label={t("quiz.summaryConditions")}
                value={eligibilityText}
              />
              <QuizSummaryRow
                label={t("quiz.summaryLimits")}
                value={limitsText}
              />
              <QuizSummaryRow
                label={t("quiz.summaryWindow")}
                value={windowText}
              />
              <QuizSummaryRow
                label={t("quiz.summaryActive")}
                value={form.isActive ? t("quiz.yes") : t("quiz.no")}
              />
            </dl>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700 dark:text-stone-200">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(event) => update("isActive", event.target.checked)}
                className="h-4 w-4 accent-rose-500"
              />
              {t("fieldIsActive")}
            </label>
          </>
        )}
      </div>

      {stepError && (
        <p className="mt-2 text-[11px] font-medium text-rose-600 dark:text-rose-400">
          {stepError}
        </p>
      )}

      {isLast && error && (
        <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
          {error}
        </p>
      )}

      <div className="mt-5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleBack}
          disabled={stepIndex === 0 || saving}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-600 transition-colors hover:border-rose-200 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-rose-500/30 dark:hover:text-rose-400"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          {t("quiz.back")}
        </button>
        {isLast ? (
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving
              ? t("saving")
              : isEditing
                ? t("quiz.finishEdit")
                : t("quiz.finish")}
          </button>
        ) : (
          <button
            type="button"
            onClick={handleNext}
            disabled={!canNext || saving}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("quiz.next")}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}

function QuizSummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 px-4 py-2.5">
      <dt className="text-xs text-stone-500 dark:text-stone-400">{label}</dt>
      <dd className="text-right text-xs font-semibold text-stone-900 dark:text-stone-100">
        {value}
      </dd>
    </div>
  );
}

function DiscountReportModal({
  discount,
  onClose,
}: {
  discount: DiscountView;
  onClose: () => void;
}) {
  const t = useTranslations("admin.discounts");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [report, setReport] = useState<DiscountStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get<DiscountStatsResponse>(`${BASE}/reports`, {
        params: {
          discountId: discount.id,
          from: from || undefined,
          to: to || undefined,
        },
      });
      setReport(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, t("reportFailed")));
    } finally {
      setLoading(false);
    }
  }, [discount.id, from, to, t]);

  useEffect(() => {
    const run = () => {
      void load();
    };
    run();
  }, [load]);

  if (typeof document === "undefined") return null;

  const item = report?.stats[0] ?? null;
  const money = (paise: number) =>
    formatPaise(paise, { maximumFractionDigits: 2, minimumFractionDigits: 2 });

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("reportTitle")}
      className="fixed inset-0 z-80 flex items-center justify-center bg-stone-900/30 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              {t("reportTitle")}
            </h2>
            <p className="mt-0.5 font-mono text-xs font-semibold text-rose-600 dark:text-rose-400">
              {discount.code}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className="shrink-0 cursor-pointer rounded-full p-1.5 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 dark:text-stone-500 dark:hover:bg-stone-800 dark:hover:text-stone-200"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
              {t("reportFrom")}
            </span>
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className={`${inputClass()} text-xs`}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
              {t("reportTo")}
            </span>
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className={`${inputClass()} text-xs`}
            />
          </label>
        </div>

        {loading ? (
          <div className="mt-5">
            <CustomLoader fullScreen={false} label={t("loadingReport")} />
          </div>
        ) : error ? (
          <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </p>
        ) : (
          <dl className="mt-4 divide-y divide-stone-100 rounded-2xl border border-stone-100 dark:divide-stone-800 dark:border-stone-800">
            <ReportRow label={t("statUses")} value={String(item?.totalUses ?? 0)} />
            <ReportRow
              label={t("statUniqueUsers")}
              value={String(item?.uniqueUsers ?? 0)}
            />
            <ReportRow
              label={t("statDiscountGiven")}
              value={money(item?.totalDiscountGivenPaise ?? 0)}
            />
            <ReportRow
              label={t("statGross")}
              value={money(item?.grossAmountPaise ?? 0)}
            />
            <ReportRow
              label={t("statNet")}
              value={money(item?.netAmountPaise ?? 0)}
            />
          </dl>
        )}

        <p className="mt-3 text-[10px] text-stone-400 dark:text-stone-500">
          {t("reportNote")}
        </p>
      </div>
    </div>,
    document.body,
  );
}

function ReportRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5">
      <dt className="text-xs text-stone-600 dark:text-stone-300">{label}</dt>
      <dd className="text-xs font-semibold tabular-nums text-stone-900 dark:text-stone-100">
        {value}
      </dd>
    </div>
  );
}

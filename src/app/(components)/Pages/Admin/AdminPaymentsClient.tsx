"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import {
  Clock,
  CreditCard,
  Download,
  ReceiptIndianRupee,
  RefreshCw,
  Search,
  TrendingUp,
  User as UserIcon,
  X,
} from "lucide-react";

import type {
  AdminPaymentRow,
  AdminPaymentsListResponse,
  AdminPaymentsSummary,
  PaymentGatewayStatus,
} from "../../../../types/Payment/payment.types";
import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import { formatCurrency } from "../../../../utils/Formator/formatCurrency.util";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import CustomLoader from "../../CustomLoader";
import { useDebouncedValue } from "../../utils/Hooks/useDebouncedValue";
import ErrorState from "../../utils/ErrorState";
import PhoneContactButton from "../../utils/PhoneContactButton";
import PageWrapper from "../../utils/PageWrapper";
import SearchCountdownButton from "../../utils/SearchCountdownButton";
import { resolveInvoiceBreakdown } from "../../../../utils/Invoice/invoiceBreakdown.util";
import { downloadInvoicePdf } from "../../utils/invoiceDownload.client";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const BASE = "/api/admin/payments";
const PAGE_LIMIT = 25;

const STATUS_CHIP_STYLES: Record<PaymentGatewayStatus, string> = {
  created: "border-sky-200/70 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300",
  authorized: "border-sky-200/70 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300",
  captured: "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  failed: "border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300",
  refunded: "border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300",
};

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function AdminPaymentsClient() {
  const t = useTranslations("admin.payments");

  const [data, setData] = useState<AdminPaymentsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput);
  const [page, setPage] = useState(1);
  const [selectedPayment, setSelectedPayment] =
    useState<AdminPaymentRow | null>(null);

  useEffect(() => {
    const apply = () => setSearch(debouncedSearch.trim());
    apply();
  }, [debouncedSearch]);

  const runSearch = () => {
    setSearch(searchInput.trim());
    setPage(1);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await axios.get<AdminPaymentsListResponse>(BASE, {
        params: {
          search: search || undefined,
          status: "captured_refunded",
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
  }, [search, page, t]);

  useEffect(() => {
    const run = () => {
      void load();
    };
    run();
  }, [load]);

  const hasActiveFilters = searchInput.length > 0;

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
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
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:rounded-full sm:py-1.5"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            <span>{t("refresh")}</span>
          </button>
        </div>

        <SectionDivider className="my-6" size={11} />

        {data && !error && <SummaryCards summary={data.summary} />}

        {/* Filters */}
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

            {data.payments.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-400">
                  <ReceiptIndianRupee className="h-5 w-5" />
                </span>
                <h3 className="mt-3 text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {hasActiveFilters ? t("emptyFilteredTitle") : t("emptyTitle")}
                </h3>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-stone-600 dark:text-stone-300">
                  {hasActiveFilters ? t("emptyFilteredBody") : t("emptyBody")}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-4 inline-flex cursor-pointer items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                  >
                    {t("clearFilters")}
                  </button>
                )}
              </div>
            ) : (
              <ul className="space-y-3">
                {data.payments.map((payment) => (
                  <li key={payment.id}>
                    <PaymentCard
                      payment={payment}
                      onView={() => setSelectedPayment(payment)}
                    />
                  </li>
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

      {selectedPayment && (
        <PaymentDetailDialog
          payment={selectedPayment}
          onClose={() => setSelectedPayment(null)}
        />
      )}
    </PageWrapper>
  );
}

/* ------------------------------------------------------------------ */
/*  Summary cards                                                      */
/* ------------------------------------------------------------------ */

function SummaryCards({ summary }: { summary: AdminPaymentsSummary }) {
  const t = useTranslations("admin.payments");

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
        <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10">
            <ReceiptIndianRupee className="h-4 w-4" />
          </span>
          <p className="text-[11px] font-semibold tracking-wider uppercase">
            {t("summaryReceived")}
          </p>
        </div>
        <p className="mt-3 text-2xl font-semibold tabular-nums text-stone-900 dark:text-stone-100">
          {formatCurrency(summary.capturedAmount)}
        </p>
        <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">
          {t("summaryReceivedSub", { count: summary.capturedCount })}
        </p>
      </div>

      <div className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
        <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10">
            <CreditCard className="h-4 w-4" />
          </span>
          <p className="text-[11px] font-semibold tracking-wider uppercase">
            {t("summaryRefunded")}
          </p>
        </div>
        <p className="mt-3 text-2xl font-semibold tabular-nums text-rose-600 dark:text-rose-400">
          {formatCurrency(summary.refundedAmount)}
        </p>
        <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">
          {t("summaryRefundedSub", { count: summary.refundedCount })}
        </p>
      </div>

      <div className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
        <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10">
            <TrendingUp className="h-4 w-4" />
          </span>
          <p className="text-[11px] font-semibold tracking-wider uppercase">
            {t("summaryNet")}
          </p>
        </div>
        <p className="mt-3 text-2xl font-semibold tabular-nums text-stone-900 dark:text-stone-100">
          {formatCurrency(summary.netEarned)}
        </p>
        <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">
          {t("summaryNetSub", {
            pending: summary.pendingCount,
            failed: summary.failedCount,
          })}
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Payment card                                                       */
/* ------------------------------------------------------------------ */

function PaymentCard({
  payment,
  onView,
}: {
  payment: AdminPaymentRow;
  onView: () => void;
}) {
  const t = useTranslations("admin.payments");
  const tOrder = useTranslations("dashboard.orders");

  const dateLabel = payment.paidAt ? t("paidOn") : t("createdOn");
  const dateValue = payment.paidAt ?? payment.createdAt;

  return (
    <article className="rounded-2xl border border-rose-200/70 dark:border-rose-500/30 bg-white/85 dark:bg-stone-900/85 p-4 shadow-sm backdrop-blur-sm sm:rounded-3xl sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p
              className={`text-lg font-semibold tabular-nums ${
                payment.status === "refunded"
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-stone-900 dark:text-stone-100"
              }`}
            >
              {formatCurrency(
                payment.status === "refunded"
                  ? payment.amount - payment.invoice.razorpayFee
                  : payment.amount,
              )}
            </p>
            <span
              className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_CHIP_STYLES[payment.status]}`}
            >
              {t(`status.${payment.status}`)}
            </span>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-stone-500 dark:text-stone-400">
            <span>
              <span className="font-semibold text-stone-600 dark:text-stone-300">
                {t("orderLabel")}:
              </span>{" "}
              <span className="font-mono text-stone-700 dark:text-stone-200">
                {payment.orderNumber}
              </span>
            </span>
            <span aria-hidden className="text-stone-300 dark:text-stone-500">
              ·
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 text-stone-400 dark:text-stone-500" />
              {dateLabel}: {formatDateTime(dateValue, { format: "long" })}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={onView}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
        >
          <ReceiptIndianRupee className="h-3.5 w-3.5" aria-hidden />
          {t("viewInvoice")}
        </button>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2.5 text-xs sm:grid-cols-2 lg:grid-cols-3">
        <div className="min-w-0">
          <dt className="flex items-center gap-1 text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
            <UserIcon className="h-3 w-3" aria-hidden />
            {t("buyerLabel")}
          </dt>
          <dd className="mt-0.5 min-w-0">
            <p className="wrap-break-word font-semibold text-stone-800 dark:text-stone-100">
              {payment.buyer.name}
            </p>
            {payment.buyer.email && (
              <p className="break-all text-[11px] text-stone-500 dark:text-stone-400">
                {payment.buyer.email}
              </p>
            )}
            {payment.buyer.phone && (
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                <PhoneContactButton
                  phone={payment.buyer.phone}
                  contactName={payment.buyer.name}
                  className="cursor-pointer transition-colors hover:text-rose-600 dark:hover:text-rose-400"
                >
                  {payment.buyer.phone}
                </PhoneContactButton>
              </p>
            )}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
            {t("razorpayPaymentId")}
          </dt>
          <dd className="mt-0.5 break-all font-mono text-[11px] text-stone-700 dark:text-stone-200">
            {payment.gatewayPaymentId ?? "—"}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
            {t("razorpayOrderId")}
          </dt>
          <dd className="mt-0.5 break-all font-mono text-[11px] text-stone-700 dark:text-stone-200">
            {payment.gatewayOrderId ?? "—"}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="flex items-center gap-1 text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
            <CreditCard className="h-3 w-3" aria-hidden />
            {t("methodLabel")}
          </dt>
          <dd className="mt-0.5 text-[11px] font-semibold text-stone-700 dark:text-stone-200 uppercase">
            {payment.method ?? "—"}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
            {t("orderPaymentLabel")}
          </dt>
          <dd className="mt-0.5 text-[11px] font-semibold text-stone-700 dark:text-stone-200">
            {tOrder(`payment.${payment.orderPaymentStatus}`)}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
            {t("orderStatusLabel")}
          </dt>
          <dd className="mt-0.5 text-[11px] font-semibold text-stone-700 dark:text-stone-200">
            {tOrder(`status.${payment.orderStatus}`)}
          </dd>
        </div>
      </dl>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/*  Invoice / payment detail dialog                                    */
/* ------------------------------------------------------------------ */

function PaymentDetailDialog({
  payment,
  onClose,
}: {
  payment: AdminPaymentRow;
  onClose: () => void;
}) {
  const t = useTranslations("admin.payments");
  const tOrder = useTranslations("dashboard.orders");
  const [downloadingInvoice, setDownloadingInvoice] = useState(false);
  const [refreshingInvoice, setRefreshingInvoice] = useState(false);
  const [hasInvoice, setHasInvoice] = useState(Boolean(payment.hasInvoice));

  async function handleDownloadInvoice() {
    if (!hasInvoice || downloadingInvoice) return;
    setDownloadingInvoice(true);
    try {
      await downloadInvoicePdf(
        `/api/manager/orders/${payment.orderId}/invoice`,
        `invoice-${payment.orderNumber}.pdf`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t("invoiceDownloadFailed"),
      );
    } finally {
      setDownloadingInvoice(false);
    }
  }

  async function handleRefreshInvoice() {
    if (refreshingInvoice) return;
    setRefreshingInvoice(true);
    try {
      const { data } = await axios.post<{ ok: true; hasInvoice: boolean }>(
        `/api/manager/orders/${payment.orderId}/invoice/refresh`,
      );
      setHasInvoice(Boolean(data.hasInvoice));
      if (data.hasInvoice) {
        toast.success(t("invoiceRegenerated"));
      } else {
        toast.error(t("invoiceRefreshFailed"));
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("invoiceRefreshFailed")));
    } finally {
      setRefreshingInvoice(false);
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  const refunded =
    payment.status === "refunded"
      ? Number((payment.amount - payment.invoice.razorpayFee).toFixed(2))
      : 0;
  const net = Number((payment.amount - refunded).toFixed(2));

  const addressLines = [
    payment.shipping.addressLine1,
    payment.shipping.addressLine2,
    payment.shipping.landmark,
    [payment.shipping.city, payment.shipping.state, payment.shipping.postalCode]
      .filter(Boolean)
      .join(", "),
    payment.shipping.country,
  ].filter((line) => line && line.trim() !== "");

  const breakdown = resolveInvoiceBreakdown(payment.invoice);

  const invoiceRows: {
    key: string;
    label: string;
    value: number;
    decimals: number;
    strike?: number;
    isDiscount?: boolean;
  }[] = [
    {
      key: "subtotal",
      label: t("invoiceSubtotal"),
      value: breakdown.subtotal,
      decimals: 2,
    },
    {
      key: "delivery",
      label: t("invoiceDelivery"),
      value: breakdown.delivery.net,
      decimals: 2,
      ...(breakdown.delivery.gross > breakdown.delivery.net
        ? { strike: breakdown.delivery.gross }
        : {}),
    },
    {
      key: "discount",
      label: breakdown.discount.couponCode
        ? t("invoiceDiscountCoupon", { code: breakdown.discount.couponCode })
        : t("invoiceDiscount"),
      value: breakdown.discount.amount,
      decimals: 2,
      isDiscount: true,
    },
    ...(breakdown.extraCharges > 0
      ? [
          {
            key: "extra",
            label: t("invoiceExtraCharges"),
            value: breakdown.extraCharges,
            decimals: 2,
          },
        ]
      : []),
    {
      key: "fee",
      label: t("invoiceRazorpayFee"),
      value: breakdown.fee.net,
      decimals: 2,
      ...(breakdown.fee.gross > breakdown.fee.net
        ? { strike: breakdown.fee.gross }
        : {}),
    },
    {
      key: "total",
      label: t("invoiceTotal"),
      value: breakdown.total,
      decimals: 2,
    },
  ];

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("invoiceTitle")}
      className="fixed inset-0 z-80 flex items-center justify-center bg-white/80 dark:bg-stone-900/80 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white dark:bg-stone-900 p-5 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 dark:ring-stone-700 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              {t("invoiceTitle")}
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
              <span className="font-mono font-semibold text-stone-700 dark:text-stone-200">
                {payment.orderNumber}
              </span>
              <span
                className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STATUS_CHIP_STYLES[payment.status]}`}
              >
                {t(`status.${payment.status}`)}
              </span>
            </p>
            <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">
              {payment.paidAt ? t("paidOn") : t("createdOn")}:{" "}
              {formatDateTime(payment.paidAt ?? payment.createdAt, {
                format: "long",
              })}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={!hasInvoice || downloadingInvoice}
              onClick={() => void handleDownloadInvoice()}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11px] font-semibold text-white ${
                hasInvoice && !downloadingInvoice
                  ? "cursor-pointer bg-rose-500 transition-colors hover:bg-rose-600"
                  : "cursor-not-allowed bg-rose-300 dark:bg-rose-500/30 opacity-60"
              }`}
            >
              <Download className="h-3.5 w-3.5" aria-hidden />
              {t("downloadInvoice")}
            </button>
            <button
              type="button"
              disabled={refreshingInvoice}
              onClick={() => void handleRefreshInvoice()}
              aria-label={t("refreshInvoice")}
              title={t("refreshInvoice")}
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors ${
                !refreshingInvoice
                  ? "cursor-pointer border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                  : "cursor-not-allowed border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 text-stone-300 dark:text-stone-500"
              }`}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshingInvoice ? "animate-spin" : ""}`}
                aria-hidden
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("close")}
              className="shrink-0 cursor-pointer rounded-full p-1.5 text-stone-400 dark:text-stone-500 transition-colors hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-700 dark:hover:text-stone-200"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <section className="rounded-2xl border border-stone-100 dark:border-stone-800 p-4">
            <h3 className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
              {t("buyerLabel")}
            </h3>
            <p className="mt-1.5 text-sm font-semibold text-stone-900 dark:text-stone-100">
              {payment.buyer.name}
            </p>
            {payment.buyer.email && (
              <p className="mt-0.5 text-xs text-stone-600 dark:text-stone-300">
                {payment.buyer.email}
              </p>
            )}
            {payment.buyer.phone && (
              <p className="mt-0.5 text-xs text-stone-600 dark:text-stone-300">
                <PhoneContactButton
                  phone={payment.buyer.phone}
                  contactName={payment.buyer.name}
                  className="cursor-pointer transition-colors hover:text-rose-600 dark:hover:text-rose-400"
                >
                  {payment.buyer.phone}
                </PhoneContactButton>
              </p>
            )}
          </section>

          <section className="rounded-2xl border border-stone-100 dark:border-stone-800 p-4">
            <h3 className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
              {t("shippingTitle")}
            </h3>
            <p className="mt-1.5 text-sm font-semibold text-stone-900 dark:text-stone-100">
              {payment.shipping.name}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-stone-600 dark:text-stone-300">
              {addressLines.join(", ")}
            </p>
            {payment.shipping.phone && (
              <p className="mt-0.5 text-xs text-stone-600 dark:text-stone-300">
                <PhoneContactButton
                  phone={payment.shipping.phone}
                  contactName={payment.shipping.name}
                  className="cursor-pointer transition-colors hover:text-rose-600 dark:hover:text-rose-400"
                >
                  {payment.shipping.phone}
                </PhoneContactButton>
              </p>
            )}
          </section>
        </div>

        <section className="mt-4 rounded-2xl border border-stone-100 dark:border-stone-800 p-4">
          <h3 className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
            {t("paymentDetailsTitle")}
          </h3>
          <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <dt className="shrink-0 text-stone-500 dark:text-stone-400">{t("gatewayLabel")}</dt>
              <dd className="min-w-0 flex-1 wrap-break-word text-right font-semibold text-stone-800 dark:text-stone-100 uppercase">
                {payment.gateway}
              </dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-3">
              <dt className="shrink-0 text-stone-500 dark:text-stone-400">{t("methodLabel")}</dt>
              <dd className="min-w-0 flex-1 wrap-break-word text-right font-semibold text-stone-800 dark:text-stone-100 uppercase">
                {payment.method ?? "—"}
              </dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-3">
              <dt className="shrink-0 text-stone-500 dark:text-stone-400">
                {t("orderPaymentLabel")}
              </dt>
              <dd className="min-w-0 flex-1 wrap-break-word text-right font-semibold text-stone-800 dark:text-stone-100">
                {tOrder(`payment.${payment.orderPaymentStatus}`)}
              </dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-3">
              <dt className="shrink-0 text-stone-500 dark:text-stone-400">
                {t("orderStatusLabel")}
              </dt>
              <dd className="min-w-0 flex-1 wrap-break-word text-right font-semibold text-stone-800 dark:text-stone-100">
                {tOrder(`status.${payment.orderStatus}`)}
              </dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-3">
              <dt className="shrink-0 text-stone-500 dark:text-stone-400">{t("paymentIdLabel")}</dt>
              <dd className="min-w-0 flex-1 break-all text-right font-mono text-[11px] text-stone-700 dark:text-stone-200">
                {payment.id}
              </dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-3">
              <dt className="shrink-0 text-stone-500 dark:text-stone-400">
                {t("razorpayOrderId")}
              </dt>
              <dd className="min-w-0 flex-1 break-all text-right font-mono text-[11px] text-stone-700 dark:text-stone-200">
                {payment.gatewayOrderId ?? "—"}
              </dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-3 sm:col-span-2">
              <dt className="shrink-0 text-stone-500 dark:text-stone-400">
                {t("razorpayPaymentId")}
              </dt>
              <dd className="min-w-0 flex-1 break-all text-right font-mono text-[11px] text-stone-700 dark:text-stone-200">
                {payment.gatewayPaymentId ?? "—"}
              </dd>
            </div>
            {payment.failureReason && (
              <div className="flex min-w-0 items-start justify-between gap-3 sm:col-span-2">
                <dt className="text-stone-500 dark:text-stone-400">{t("failureReason")}</dt>
                <dd className="text-right font-semibold text-rose-700 dark:text-rose-300">
                  {payment.failureReason}
                </dd>
              </div>
            )}
          </dl>
        </section>

        <section className="mt-4 rounded-2xl border border-stone-100 dark:border-stone-800">
          <div className="border-b border-stone-100 dark:border-stone-800 px-4 py-2.5">
            <h3 className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
              {t("invoiceBreakdown")}
            </h3>
          </div>
          <dl className="divide-y divide-stone-100 dark:divide-stone-800">
            {invoiceRows.map((row) => (
              <div
                key={row.key}
                className="flex items-center justify-between gap-3 px-4 py-2.5"
              >
                <dt className="flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300">
                  {row.label}
                </dt>
                <dd className="text-xs font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                  {row.strike !== undefined && (
                    <span className="mr-1.5 font-normal text-stone-400 line-through dark:text-stone-500">
                      {formatCurrency(row.strike, {
                        maximumFractionDigits: row.decimals,
                        minimumFractionDigits: row.decimals,
                      })}
                    </span>
                  )}
                  {row.value <= 0 && !row.isDiscount ? (
                    <span className="font-bold text-rose-500 uppercase dark:text-rose-400">
                      {t("invoiceFree")}
                    </span>
                  ) : row.isDiscount && row.value > 0 ? (
                    `-${formatCurrency(row.value, {
                      maximumFractionDigits: row.decimals,
                      minimumFractionDigits: row.decimals,
                    })}`
                  ) : (
                    formatCurrency(row.value, {
                      maximumFractionDigits: row.decimals,
                      minimumFractionDigits: row.decimals,
                    })
                  )}
                </dd>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 bg-emerald-50/60 dark:bg-emerald-500/10 px-4 py-2.5">
              <dt className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                {t("invoicePaid")}
              </dt>
              <dd className="text-xs font-bold tabular-nums text-stone-900 dark:text-stone-100">
                {formatCurrency(payment.amount)}
              </dd>
            </div>
            {payment.status === "refunded" && (
              <>
                <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <dt className="text-xs text-stone-600 dark:text-stone-300">
                    {t("invoiceRefunded")}
                  </dt>
                  <dd className="text-xs font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                    -{formatCurrency(refunded)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-b-2xl bg-stone-50 dark:bg-stone-800/60 px-4 py-3">
                  <dt className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {t("invoiceNet")}
                  </dt>
                  <dd className="text-sm font-bold tabular-nums text-stone-900 dark:text-stone-100">
                    {formatCurrency(net)}
                  </dd>
                </div>
              </>
            )}
          </dl>
        </section>

        <section className="mt-4 rounded-2xl border border-stone-100 dark:border-stone-800 p-4">
          <h3 className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
            {t("itemsTitle")}
          </h3>
          {payment.items.length === 0 ? (
            <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">{t("noItems")}</p>
          ) : (
            <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
              {payment.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                      {item.productName}
                    </p>
                    {item.variantName?.trim() && (
                      <p className="text-[11px] text-stone-500 dark:text-stone-400">
                        {item.variantName}
                      </p>
                    )}
                    <p className="mt-0.5 break-all text-[10px] text-stone-400 dark:text-stone-500">
                      {item.sku} · {t("qty", { count: item.quantity })} ×{" "}
                      {formatCurrency(item.price)}
                    </p>
                  </div>
                  <p className="shrink-0 text-xs font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                    {formatCurrency(item.total)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>,
    document.body,
  );
}

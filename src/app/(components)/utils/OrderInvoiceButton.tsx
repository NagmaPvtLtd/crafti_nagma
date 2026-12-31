"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { Code2, Download, RefreshCw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import toast from "react-hot-toast";

import { formatCurrency } from "../../../utils/Formator/formatCurrency.util";
import { formatDateTime } from "../../../utils/Formator/formatDateTime.util";
import getApiErrorMessage from "../../../utils/Auth/Auth.axiosErrorHelper.util";
import type { OrderView } from "../../../types/Order/Order.types";
import { resolveInvoiceBreakdown } from "../../../utils/Invoice/invoiceBreakdown.util";
import { downloadInvoicePdf } from "./invoiceDownload.client";

/**
 * The invoice chip and its breakdown dialog, shared by the customer and the
 * staff order pages.
 *
 * The chip sits in the card's action row. It holds its own `open` state, so a
 * page only has to drop `<OrderInvoiceButton order={order} />` on the card.
 */
export default function OrderInvoiceButton({
  order,
  showRawResponse = false,
  showRefreshInvoice = false,
}: {
  order: OrderView;
  /** Manager-only: offers the raw payment response inside the invoice dialog. */
  showRawResponse?: boolean;
  /** Manager-only: shows the icon-only regenerate invoice button. */
  showRefreshInvoice?: boolean;
}) {
  const t = useTranslations("dashboard.orders");
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex w-fit cursor-pointer items-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
      >
        {t("invoice")}
      </button>

      {open && (
        <InvoiceDialog
          order={order}
          open={open}
          showRawResponse={showRawResponse}
          showRefreshInvoice={showRefreshInvoice}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/**
 * The breakdown panel: order id, order date and time, then every money line
 * with the total last. Closes on Escape, the close button or a backdrop click.
 */
function prettyJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function InvoiceDialog({
  order,
  open,
  showRawResponse = false,
  showRefreshInvoice = false,
  onClose,
}: {
  order: OrderView;
  open: boolean;
  showRawResponse?: boolean;
  showRefreshInvoice?: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("dashboard.orders");
  const { invoice } = order;
  const [showRaw, setShowRaw] = useState(false);
  const [downloadingInvoice, setDownloadingInvoice] = useState(false);
  const [refreshingInvoice, setRefreshingInvoice] = useState(false);
  const [hasInvoice, setHasInvoice] = useState(Boolean(order.hasInvoice));
  const rawJson = order.rawResponse ? prettyJson(order.rawResponse) : null;
  const canShowRaw = showRawResponse && rawJson !== null;

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  /* The portal target only exists in the browser; during SSR there is nothing
     to render anyway, since the dialog only opens from a click. */
  if (!open || typeof document === "undefined") return null;

  const canDownloadInvoice = hasInvoice;
  const canRefreshInvoice =
    showRefreshInvoice &&
    (order.paymentStatus === "paid" || order.paymentStatus === "refunded");

  async function handleDownloadInvoice() {
    if (!canDownloadInvoice || downloadingInvoice) return;
    setDownloadingInvoice(true);
    try {
      const url = showRawResponse
        ? `/api/manager/orders/${order.id}/invoice`
        : `/api/user/orders/${order.id}/invoice`;
      await downloadInvoicePdf(url, `invoice-${order.orderNumber}.pdf`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t("invoiceDownloadFailed"),
      );
    } finally {
      setDownloadingInvoice(false);
    }
  }

  async function handleRefreshInvoice() {
    if (!canRefreshInvoice || refreshingInvoice) return;
    setRefreshingInvoice(true);
    try {
      const { data } = await axios.post<{ ok: true; hasInvoice: boolean }>(
        `/api/manager/orders/${order.id}/invoice/refresh`,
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

  const breakdown = resolveInvoiceBreakdown(invoice);

  const rows: {
    key: string;
    label: string;
    value: number;
    strike?: number;
    isDiscount?: boolean;
  }[] = [
    {
      key: "subtotal",
      label: t("invoiceSubtotal"),
      value: breakdown.subtotal,
    },
    {
      key: "delivery",
      label: t("invoiceDelivery"),
      value: breakdown.delivery.net,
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
      isDiscount: true,
    },
    ...(breakdown.extraCharges > 0
      ? [
          {
            key: "extra",
            label: t("invoiceExtraCharges"),
            value: breakdown.extraCharges,
          },
        ]
      : []),
    {
      key: "fee",
      label: t("invoiceRazorpayFee"),
      value: breakdown.fee.net,
      ...(breakdown.fee.gross > breakdown.fee.net
        ? { strike: breakdown.fee.gross }
        : {}),
    },
  ];
  const grandTotal = breakdown.total;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("invoiceTitle")}
      className="fixed inset-0 z-80 flex items-center justify-center bg-stone-900/25 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white dark:bg-stone-900 p-5 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 dark:ring-stone-700 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              {t("invoiceTitle")}
            </h2>
            <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
              <span className="font-semibold text-stone-700 dark:text-stone-200">
                {t("orderId")}:{" "}
              </span>
              <span className="font-mono break-all">{order.orderNumber}</span>
            </p>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              <span className="font-semibold text-stone-700 dark:text-stone-200">
                {t("invoiceDate")}:{" "}
              </span>
              {formatDateTime(order.placedAt, { format: "long" })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className="shrink-0 cursor-pointer rounded-full p-1.5 text-stone-400 dark:text-stone-500 transition-colors hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-700 dark:hover:text-stone-200"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <dl className="mt-4 divide-y divide-stone-100 dark:divide-stone-800 rounded-2xl border border-stone-100 dark:border-stone-800">
          {rows.map((row) => (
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
                      maximumFractionDigits: 2,
                      minimumFractionDigits: 2,
                    })}
                  </span>
                )}
                {row.value <= 0 && !row.isDiscount ? (
                  <span className="font-bold text-rose-500 uppercase dark:text-rose-400">
                    {t("invoiceFree")}
                  </span>
                ) : row.isDiscount && row.value > 0 ? (
                  `-${formatCurrency(row.value, {
                    maximumFractionDigits: 2,
                    minimumFractionDigits: 2,
                  })}`
                ) : (
                  formatCurrency(row.value, {
                    maximumFractionDigits: 2,
                    minimumFractionDigits: 2,
                  })
                )}
              </dd>
            </div>
          ))}

          <div className="flex items-center justify-between gap-3 rounded-b-2xl bg-rose-50/60 dark:bg-rose-500/10 px-4 py-3">
            <dt className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              {t("invoiceTotal")}
            </dt>
            <dd className="text-sm font-bold tabular-nums text-stone-900 dark:text-stone-100">
              {formatCurrency(grandTotal)}
            </dd>
          </div>
        </dl>

        <div className="mt-4 flex items-center gap-2">
          {canShowRaw && (
            <button
              type="button"
              onClick={() => setShowRaw((value) => !value)}
              className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2.5 py-2 text-center text-[11px] font-semibold whitespace-nowrap text-stone-700 dark:text-stone-200 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 sm:px-3 sm:text-xs"
            >
              <Code2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{showRaw ? t("hideRaw") : t("showRaw")}</span>
            </button>
          )}
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <button
              type="button"
              disabled={!canDownloadInvoice || downloadingInvoice}
              onClick={() => void handleDownloadInvoice()}
              className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-center text-[11px] font-semibold whitespace-nowrap text-white sm:px-4 sm:text-xs ${
                canDownloadInvoice && !downloadingInvoice
                  ? "cursor-pointer bg-rose-500 transition-colors hover:bg-rose-600"
                  : "cursor-not-allowed bg-rose-300 dark:bg-rose-500/30 opacity-60"
              }`}
            >
              <Download className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{t("downloadInvoice")}</span>
            </button>
            {showRefreshInvoice && (
              <button
                type="button"
                disabled={!canRefreshInvoice || refreshingInvoice}
                onClick={() => void handleRefreshInvoice()}
                aria-label={t("refreshInvoice")}
                title={t("refreshInvoice")}
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors ${
                  canRefreshInvoice && !refreshingInvoice
                    ? "cursor-pointer border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                    : "cursor-not-allowed border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 text-stone-300 dark:text-stone-500"
                }`}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshingInvoice ? "animate-spin" : ""}`}
                  aria-hidden
                />
              </button>
            )}
          </div>
        </div>

        {canShowRaw && showRaw && rawJson && (
          <pre className="mt-3 max-h-64 overflow-auto rounded-xl border border-stone-800 bg-stone-900 dark:bg-stone-700 p-3 text-[10px] leading-relaxed text-stone-100">
            <code className="font-mono whitespace-pre">{rawJson}</code>
          </pre>
        )}
      </div>
    </div>,
    document.body,
  );
}

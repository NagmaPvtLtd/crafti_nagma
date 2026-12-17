"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Code2, Download, X } from "lucide-react";
import { useTranslations } from "next-intl";
import toast from "react-hot-toast";

import { formatCurrency } from "../../../utils/Formator/formatCurrency.util";
import { formatDateTime } from "../../../utils/Formator/formatDateTime.util";
import type { OrderView } from "../../../types/Order/Order.types";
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
}: {
  order: OrderView;
  /** Manager-only: offers the raw payment response inside the invoice dialog. */
  showRawResponse?: boolean;
}) {
  const t = useTranslations("dashboard.orders");
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex w-fit cursor-pointer items-center rounded-full border border-rose-200 bg-white px-3.5 py-1.5 text-[11px] font-semibold text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50"
      >
        {t("invoice")}
      </button>

      {open && (
        <InvoiceDialog
          order={order}
          open={open}
          showRawResponse={showRawResponse}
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
  onClose,
}: {
  order: OrderView;
  open: boolean;
  showRawResponse?: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("dashboard.orders");
  const { invoice } = order;
  const [showRaw, setShowRaw] = useState(false);
  const [downloadingInvoice, setDownloadingInvoice] = useState(false);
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

  const canDownloadInvoice = Boolean(order.hasInvoice);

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

  const rows = [
    { label: t("invoiceSubtotal"), value: invoice.itemsSubTotal, decimals: 2 },
    { label: t("invoiceDelivery"), value: invoice.deliveryCharges, decimals: 2 },
    { label: t("invoiceDiscount"), value: invoice.discount, decimals: 2 },
    { label: t("invoiceRazorpayFee"), value: invoice.razorpayFee, decimals: 2 },
  ];
  const grandTotal = invoice.grandTotalFeeIncluded;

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
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-stone-900">
              {t("invoiceTitle")}
            </h2>
            <p className="mt-0.5 text-[11px] text-stone-500">
              <span className="font-semibold text-stone-700">
                {t("orderId")}:{" "}
              </span>
              <span className="font-mono break-all">{order.orderNumber}</span>
            </p>
            <p className="text-[11px] text-stone-500">
              <span className="font-semibold text-stone-700">
                {t("invoiceDate")}:{" "}
              </span>
              {formatDateTime(order.placedAt, { format: "long" })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className="shrink-0 cursor-pointer rounded-full p-1.5 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <dl className="mt-4 divide-y divide-stone-100 rounded-2xl border border-stone-100">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-3 px-4 py-2.5"
            >
              <dt className="text-xs text-stone-600">{row.label}</dt>
              <dd className="text-xs font-semibold tabular-nums text-stone-900">
                {formatCurrency(row.value, {
                  maximumFractionDigits: row.decimals,
                  minimumFractionDigits: row.decimals,
                })}
              </dd>
            </div>
          ))}

          <div className="flex items-center justify-between gap-3 rounded-b-2xl bg-rose-50/60 px-4 py-3">
            <dt className="text-sm font-semibold text-stone-900">
              {t("invoiceTotal")}
            </dt>
            <dd className="text-sm font-bold tabular-nums text-stone-900">
              {formatCurrency(grandTotal)}
            </dd>
          </div>
        </dl>

        <div
          className={`mt-4 grid gap-2 ${
            canShowRaw ? "grid-cols-2" : "grid-cols-1"
          }`}
        >
          {canShowRaw && (
            <button
              type="button"
              onClick={() => setShowRaw((value) => !value)}
              className="inline-flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-stone-200 bg-white px-2 py-2 text-center text-[11px] font-semibold text-stone-700 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 sm:px-4 sm:text-xs"
            >
              <Code2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">
                {showRaw ? t("hideRaw") : t("showRaw")}
              </span>
            </button>
          )}
          <button
            type="button"
            disabled={!canDownloadInvoice || downloadingInvoice}
            onClick={() => void handleDownloadInvoice()}
            className={`flex w-full min-w-0 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-center text-[11px] font-semibold text-white sm:px-4 sm:text-xs ${
              canDownloadInvoice && !downloadingInvoice
                ? "cursor-pointer bg-rose-500 transition-colors hover:bg-rose-600"
                : "cursor-not-allowed bg-rose-300 opacity-60"
            }`}
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 truncate">{t("downloadInvoice")}</span>
          </button>
        </div>

        {canShowRaw && showRaw && rawJson && (
          <pre className="mt-3 max-h-64 overflow-auto rounded-xl border border-stone-800 bg-stone-900 p-3 text-[10px] leading-relaxed text-stone-100">
            <code className="font-mono whitespace-pre">{rawJson}</code>
          </pre>
        )}
      </div>
    </div>,
    document.body,
  );
}

"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, X } from "lucide-react";
import { useTranslations } from "next-intl";

import { formatCurrency } from "../../../utils/Formator/formatCurrency.util";
import { formatDateTime } from "../../../utils/Formator/formatDateTime.util";
import type { OrderView } from "../../../types/Order/Order.types";

/**
 * The invoice chip and its breakdown dialog, shared by the customer and the
 * staff order pages.
 *
 * The chip sits in the card's action row. It holds its own `open` state, so a
 * page only has to drop `<OrderInvoiceButton order={order} />` on the card.
 */
export default function OrderInvoiceButton({ order }: { order: OrderView }) {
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

      <InvoiceDialog order={order} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * The breakdown panel: order id, order date and time, then every money line
 * with the total last. Closes on Escape, the close button or a backdrop click.
 */
export function InvoiceDialog({
  order,
  open,
  onClose,
}: {
  order: OrderView;
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("dashboard.orders");
  const { invoice } = order;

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

  const rows = [
    { label: t("invoiceSubtotal"), value: invoice.subtotal, decimals: 0 },
    { label: t("invoiceDelivery"), value: invoice.delivery_charges, decimals: 0 },
    { label: t("invoiceDiscount"), value: invoice.discount, decimals: 0 },
    /* The Razorpay fee can carry up to 2 decimal places; keep them visible. */
    { label: t("invoiceRazorpayFee"), value: invoice.razorpay_fee, decimals: 2 },
  ];
  /* The shopper pays the goods total plus the gateway fee. */
  const grandTotal = Number(
    (invoice.total + invoice.razorpay_fee).toFixed(2),
  );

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
      <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 sm:p-6">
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

        {/* TODO: Enable this button (and remove `disabled`) once the invoice
            file is available and its API is built. Until then it stays
            disabled so users cannot trigger an empty print. */}
        <button
          type="button"
          disabled
          onClick={() => window.print()}
          className="mt-4 flex w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-full bg-rose-300 px-4 py-2 text-xs font-semibold text-white opacity-60"
        >
          <Download className="h-3.5 w-3.5" aria-hidden />
          {t("downloadInvoice")}
        </button>
      </div>
    </div>,
    document.body,
  );
}

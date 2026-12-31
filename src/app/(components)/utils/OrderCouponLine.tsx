"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";

import type { OrderView } from "../../../types/Order/Order.types";
import { formatCurrency } from "../../../utils/Formator/formatCurrency.util";

/**
 * The applied-coupon line shared by the shopper and staff order cards.
 *
 * The coupon code is a button that opens a centered popup explaining what the
 * coupon saved on this order. `action` renders beside the code (the shopper's
 * remove button). Nothing renders when the order has no coupon discount.
 */
export default function OrderCouponLine({
  order,
  action,
}: {
  order: OrderView;
  action?: React.ReactNode;
}) {
  const t = useTranslations("dashboard.orders");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const couponCode = order.invoice.discountCode;
  const couponAmount = order.invoice.discountAmount ?? 0;
  if (!couponCode || couponAmount <= 0) return null;

  const appliesTo = order.invoice.discountAppliesTo ?? "items_subtotal";
  const benefit =
    appliesTo === "delivery_fee"
      ? t("couponBenefitDelivery")
      : appliesTo === "razorpay_fee"
        ? t("couponBenefitFee")
        : t("couponBenefitItems");

  return (
    <>
      <p className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-semibold tracking-wider text-stone-400 uppercase dark:text-stone-500">
          {t("appliedCoupon")}:{" "}
        </span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="cursor-pointer text-xs font-semibold tracking-wide text-green-600 underline decoration-dotted underline-offset-2 transition-colors hover:text-green-700 dark:text-green-400 dark:hover:text-green-300"
        >
          {couponCode}
        </button>
        {action}
      </p>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("couponBenefitsTitle", { code: couponCode })}
            className="fixed inset-0 z-80 flex items-center justify-center bg-white/80 p-3 sm:p-6 dark:bg-stone-900/80"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setOpen(false);
            }}
          >
            <div className="relative w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700">
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t("couponClose")}
                className="absolute top-3 right-3 cursor-pointer rounded-full p-1.5 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 dark:text-stone-500 dark:hover:bg-stone-800 dark:hover:text-stone-200"
              >
                <X className="h-4 w-4" />
              </button>
              <h3 className="pr-8 text-base font-semibold text-stone-900 dark:text-stone-100">
                {t("couponBenefitsTitle", { code: couponCode })}
              </h3>
              <div className="mt-5 flex flex-col items-center gap-3 text-center">
                <div>
                  <p className="text-2xl font-semibold tabular-nums text-green-600 dark:text-green-400">
                    {formatCurrency(couponAmount)}
                  </p>
                  <p className="mt-1 text-sm font-medium text-stone-700 dark:text-stone-200">
                    {benefit}
                  </p>
                </div>
                <p className="max-w-xs text-xs leading-relaxed text-stone-500 dark:text-stone-400">
                  {t("couponSavedOnOrder", {
                    amount: formatCurrency(couponAmount),
                    orderNumber: order.orderNumber,
                  })}
                </p>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

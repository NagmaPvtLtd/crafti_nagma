"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import axios from "axios";
import toast from "react-hot-toast";
import {
  AlertCircle,
  Clock,
  ImageOff,
  Info,
  MapPin,
  Package,
  Phone,
  ShoppingBag,
  Star,
  X,
} from "lucide-react";

import ConfirmDialog from "../../utils/ConfirmDialog";
import OrderCouponLine from "../../utils/OrderCouponLine";
import OrderInvoiceButton from "../../utils/OrderInvoiceButton";
import OrderPersonalization from "../../utils/OrderPersonalization";
import UpiIdModal from "../../utils/UpiIdModal";
import CustomLoader from "../../CustomLoader";
import PageWrapper from "../../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import { formatCurrency } from "../../../../utils/Formator/formatCurrency.util";
import {
  loadRazorpayCheckout,
  RAZORPAY_CHECKOUT_TIMEOUT_SECONDS,
} from "../../../../utils/Payment/razorpayCheckout.util";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import type { ProfileResponse } from "../../../../types/User/ProfileClient.types";
import type {
  InitiatePaymentResponse,
  OrderCancelRequestView,
  OrderItemView,
  OrderStatus,
  OrdersResponse,
  OrderView,
  PaymentStatus,
  VerifyPaymentResponse,
} from "../../../../types/Order/Order.types";
import type {
  RazorpayOptions,
  RazorpaySuccessResponse,
} from "../../../../types/Payment/razorpay.types";
import {
  CANCEL_REQUEST_ORDER_STATUSES,
  ORDER_STATUSES,
  ORDER_STATUS_TEXT_STYLES,
} from "../../../../utils/Order/orderStatus.util";

/* ------------------------------------------------------------------ */
/*  Status styling                                                     */
/* ------------------------------------------------------------------ */

/** The picture for the order's current status, from the shared lifecycle list. */
const STATUS_IMAGES = Object.fromEntries(
  ORDER_STATUSES.map((info) => [info.status, info.image]),
) as Record<OrderStatus, (typeof ORDER_STATUSES)[number]["image"]>;

/* ------------------------------------------------------------------ */
/*  One line                                                           */
/* ------------------------------------------------------------------ */

function OrderItemRow({
  item,
  orderStatus,
}: {
  item: OrderItemView;
  orderStatus: OrderStatus;
}) {
  const t = useTranslations("dashboard.orders");

  /* Delivered, still active and not yet reviewed by this shopper: offer the
     review on this line. `state === "available"` already means the product
     and variant both exist and are active, and `href` is its public page with
     this variant selected. */
  const showWriteReview =
    orderStatus === "delivered" &&
    item.state === "available" &&
    !item.hasReview &&
    Boolean(item.href);

  const reviewLinkClass =
    "items-center gap-1.5 rounded-full border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 transition-colors hover:border-amber-300 dark:hover:border-amber-500/40 hover:bg-amber-100 dark:hover:bg-amber-500/15";

  /* The photo and the product name stay clickable; the rest of the line is
     plain, so the review button can sit beside the bold product name on
     desktop (and under the Product ID on mobile) without nesting links. */
  const photo = (
    <div className="relative h-18 w-18 shrink-0 overflow-hidden rounded-xl border border-stone-100 dark:border-stone-800 bg-linear-to-br from-rose-50 dark:from-rose-500/10 via-white dark:via-stone-950 to-amber-50 dark:to-amber-500/10 sm:h-20 sm:w-20">
      {item.imageUrl ? (
        <Image
          src={item.imageUrl}
          alt={item.productName}
          fill
          sizes="80px"
          className="object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <ImageOff className="h-7 w-7 text-stone-300 dark:text-stone-500" />
        </div>
      )}
    </div>
  );

  const productNameClass =
    "min-w-0 text-sm leading-snug font-semibold wrap-break-word text-stone-900 dark:text-stone-100";

  /* Desktop: the review button sits beside the bold top line (the product
     name). Mobile: it drops under the Product ID instead. */
  const desktopReviewLink = showWriteReview && item.href && (
    <Link
      href={`${item.href}#reviews`}
      className={`hidden shrink-0 sm:inline-flex ${reviewLinkClass}`}
    >
      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
      {t("writeReview")}
    </Link>
  );

  return (
    <li>
      <div
        className={`flex gap-3 px-4 py-3.5 sm:gap-4 sm:px-5 ${item.href ? "transition-colors hover:bg-rose-50/50 dark:hover:bg-rose-500/10" : ""}`}
      >
        {item.href ? (
          <Link href={item.href} aria-label={item.productName}>
            {photo}
          </Link>
        ) : (
          photo
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              {/* The bold top line: the product name, with the review button
                  just after it on desktop. */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {item.href ? (
                  <Link href={item.href} className={productNameClass}>
                    {item.productName}
                  </Link>
                ) : (
                  <p className={productNameClass}>{item.productName}</p>
                )}
                {desktopReviewLink}
              </div>

              {item.variantName?.trim() && (
                <p className="text-[11px] wrap-break-word text-stone-500 dark:text-stone-400">
                  {item.variantName}
                </p>
              )}

              <p className="mt-0.5 text-[10px] text-stone-500">
                {t("productId")}{" "}
                <span className="font-medium text-stone-500 dark:text-stone-400">
                  {item.sku}
                </span>
              </p>

              {/* Mobile: under the Product ID. */}
              {showWriteReview && item.href && (
                <Link
                  href={`${item.href}#reviews`}
                  className={`mt-1.5 inline-flex sm:hidden ${reviewLinkClass}`}
                >
                  <Star
                    className="h-3.5 w-3.5 fill-amber-400 text-amber-400"
                    aria-hidden
                  />
                  {t("writeReview")}
                </Link>
              )}

              {item.state !== "available" && (
                <p className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 px-2 py-0.5 text-[10px] font-semibold text-stone-600 dark:text-stone-300">
                  <AlertCircle className="h-3 w-3" />
                  {item.state === "deleted"
                    ? t("itemDeleted")
                    : t("itemUnavailable")}
                </p>
              )}
            </div>

            <div className="shrink-0 text-right">
              <p className="text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                {formatCurrency(item.total)}
              </p>
              <p className="text-[11px] tabular-nums text-stone-400 dark:text-stone-500">
                {t("qty", { count: item.quantity })} ×{" "}
                {formatCurrency(item.price)}
              </p>
              {item.extraCharges > 0 && (
                <p className="text-[11px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                  +{formatCurrency(item.extraCharges)}
                </p>
              )}
            </div>
          </div>

          {item.personalizationData && (
            <OrderPersonalization
              data={item.personalizationData}
              status={item.personalizationStatus}
            />
          )}
        </div>
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/*  One order card                                                     */
/* ------------------------------------------------------------------ */

function OrderCard({
  order,
  onChange,
}: {
  order: OrderView;
  onChange: (orderId: string, patch: Partial<OrderView>) => void;
}) {
  const t = useTranslations("dashboard.orders");
  const { shipping } = order;

  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  /* The buttons ask first: the dialogs hold the actual calls. */
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [requesting, setRequesting] = useState(false);
  const [paying, setPaying] = useState(false);
  const [removingDiscount, setRemovingDiscount] = useState(false);
  const [removeCouponOpen, setRemoveCouponOpen] = useState(false);
  const [checkingUpi, setCheckingUpi] = useState(false);
  const [upiGateOpen, setUpiGateOpen] = useState(false);
  const [profileForUpi, setProfileForUpi] = useState<ProfileResponse | null>(
    null,
  );
  /* True only when the server confirmed this checkout as paid. It suppresses
     the ondismiss cleanup while verify is in flight; a failed verify resets it
     and runs the cleanup itself. */
  const paymentDoneRef = useRef(false);
  /* True while the Razorpay Checkout modal is open. Keeps `paying` true across
     payment.failed retries, and lets verify know whether ondismiss already ran. */
  const checkoutOpenRef = useRef(false);

  const payable = order.grandTotalFeeIncluded;
  const showPaymentLine =
    order.orderRefunded ||
    (order.orderStatus !== "cancelled" && order.orderStatus !== "rejected") ||
    order.paymentStatus === "paid";

  const request = order.cancelRequest;
  /* Only a pending order is cancelled directly. Once the studio accepts it,
     cancellation needs a request the studio answers. An order that already
     carries a request is never cancelled straight here, so the two paths cannot
     fight over the same order. */
  const canCancelNow =
    order.paymentStatus !== "paid" &&
    order.orderStatus === "pending" &&
    request === null;
  const canAskCancel =
    (CANCEL_REQUEST_ORDER_STATUSES as readonly OrderStatus[]).includes(
      order.orderStatus,
    ) && request === null;

  /* After a pending order is cancelled the card updates from the answer, so
     the list keeps its place. If the studio moved the order on before this
     click, the 409 carries the live status: refresh the card from it and show
     the error so a stale page cannot cancel directly. */
  async function handleCancel() {
    setCancelling(true);
    setCancelError(null);

    try {
      await axios.post(`/api/user/orders/${order.id}/cancel`, {
        action: "cancel",
      });
      onChange(order.id, { orderStatus: "cancelled" });
      setConfirmOpen(false);
    } catch (err) {
      /* Close the dialog first, so the message on the card stays readable. */
      setConfirmOpen(false);

      const data = axios.isAxiosError(err)
        ? (err.response?.data as
            | {
                orderStatus?: OrderStatus;
                paymentStatus?: PaymentStatus;
              }
            | undefined)
        : undefined;
      const patch: Partial<OrderView> = {};
      if (data?.orderStatus && data.orderStatus !== order.orderStatus) {
        patch.orderStatus = data.orderStatus;
      }
      if (data?.paymentStatus && data.paymentStatus !== order.paymentStatus) {
        patch.paymentStatus = data.paymentStatus;
      }
      if (Object.keys(patch).length > 0) {
        onChange(order.id, patch);
      }

      setCancelError(getApiErrorMessage(err, t("cancelFailed")));
    } finally {
      setCancelling(false);
    }
  }

  /* Tells the server to release the payment lock and fail the unfinished
     payment when Razorpay closes checkout. */
  async function cancelPendingPayment(gatewayOrderId: string) {
    try {
      const { data } = await axios.post<{ ok: true; cleared: number }>(
        `/api/user/orders/${order.id}/cancel-payment`,
        { razorpayOrderId: gatewayOrderId },
      );
      if (data.cleared > 0) {
        onChange(order.id, { paymentStatus: "failed" });
      }
    } catch {
      /* the server lock expires on its own after 5.5 minutes */
    }
  }

  /* Verifies the checkout success with the server, which double-checks it
     with Razorpay before marking the order paid. */
  async function verifyPayment(response: RazorpaySuccessResponse) {
    /* Suppress the ondismiss cleanup while verify is in flight. The flag stays
       true only when the server confirms the payment is paid. */
    paymentDoneRef.current = true;
    let confirmed = false;

    try {
      const { data } = await axios.post<VerifyPaymentResponse>(
        `/api/user/orders/${order.id}/verify`,
        {
          razorpayOrderId: response.razorpay_order_id,
          razorpayPaymentId: response.razorpay_payment_id,
          razorpaySignature: response.razorpay_signature,
        },
      );

      if (data.paymentStatus !== "paid") {
        throw new Error("Payment was not confirmed");
      }

      confirmed = true;
      onChange(order.id, { paymentStatus: data.paymentStatus });
      toast.success(t("paymentSuccess"));
      /* Reload after the success toast shows, so the page matches the server. */
      window.setTimeout(() => window.location.reload(), 1200);
    } catch (err) {
      /* Not confirmed: allow cleanup. ondismiss may already have run while
         verify was in flight (it skipped cleanup), so call cancel-payment here
         too. The endpoint is idempotent and targets only this attempt. */
      paymentDoneRef.current = false;
      toast.error(getApiErrorMessage(err, t("paymentVerifyFailed")));
      void cancelPendingPayment(response.razorpay_order_id);
    } finally {
      /* Keep `paying` true while Checkout is still open; ondismiss clears it.
         On success (or after the modal closed) release the button as before. */
      if (confirmed || !checkoutOpenRef.current) setPaying(false);
    }
  }

  /* Creates the Razorpay order on the server (which also places the payment
     lock: 300 s Checkout timeout + 30 s server buffer), then opens Razorpay
     checkout for this order. */
  async function handlePay() {
    if (paying) return;

    paymentDoneRef.current = false;
    checkoutOpenRef.current = false;
    setPaying(true);

    try {
      await loadRazorpayCheckout();

      const { data } = await axios.post<InitiatePaymentResponse>(
        `/api/user/orders/${order.id}/pay`,
      );

      const Razorpay = window.Razorpay;
      if (!Razorpay) {
        throw new Error("Razorpay checkout is not available");
      }

      const options: RazorpayOptions = {
        key: data.keyId,
        amount: data.amount,
        currency: data.currency,
        name: "Crafti Nagma",
        description: `${t("orderId")}: ${data.orderNumber}`,
        order_id: data.razorpayOrderId,
        prefill: {
          name: data.customer.name,
          email: data.customer.email,
          contact: data.customer.contact,
        },
        notes: { orderId: order.id, orderNumber: data.orderNumber },
        theme: { color: "#e11d48" },
        timeout: RAZORPAY_CHECKOUT_TIMEOUT_SECONDS,
        handler: (response) => {
          void verifyPayment(response);
        },
        modal: {
          ondismiss: () => {
            checkoutOpenRef.current = false;
            setPaying(false);
            /* Cleanup runs unless the server already confirmed the payment
               as paid (a failed verify runs cleanup itself). */
            if (!paymentDoneRef.current) {
              toast(t("paymentDismissed"));
              void cancelPendingPayment(data.razorpayOrderId);
            }
          },
        },
      };

      const checkout = new Razorpay(options);
      checkout.on("payment.failed", () => {
        /* Checkout stays open for another try in the same session, so `paying`
           stays true until ondismiss or a confirmed verify ends it. */
        toast.error(t("paymentFailed"));
      });
      checkoutOpenRef.current = true;
      checkout.open();
    } catch (err) {
      setPaying(false);

      const code = axios.isAxiosError(err)
        ? (err.response?.data as { code?: string } | undefined)?.code
        : undefined;

      if (code === "PAYMENT_IN_PROGRESS") {
        const rawMinutes = axios.isAxiosError(err)
          ? (err.response?.data as { retryAfterMinutes?: unknown } | undefined)
              ?.retryAfterMinutes
          : undefined;
        const minutesNumber = Number(rawMinutes);
        const minutes =
          Number.isFinite(minutesNumber) && minutesNumber > 0
            ? Math.ceil(minutesNumber)
            : 1;
        toast.error(t("paymentLocked", { minutes }));
        return;
      }

      if (code === "ORDER_ALREADY_PAID") {
        onChange(order.id, { paymentStatus: "paid" });
        toast(t("alreadyPaid"));
        return;
      }

      toast.error(getApiErrorMessage(err, t("payFailed")));
    }
  }

  const appliedCoupon =
    order.invoice.discountCode && (order.invoice.discountAmount ?? 0) > 0
      ? order.invoice.discountCode
      : null;
  const canRemoveCoupon =
    appliedCoupon !== null &&
    order.paymentStatus !== "paid" &&
    order.paymentStatus !== "refunded" &&
    order.orderStatus === "pending";

  async function handleRemoveCoupon() {
    if (removingDiscount) return;
    setRemovingDiscount(true);

    try {
      const { data } = await axios.delete<{
        ok: true;
        order: {
          id: string;
          itemsSubTotal: number;
          totalBeforeFee: number;
          grandTotalFeeIncluded: number;
          invoice: OrderView["invoice"];
        };
      }>(`/api/user/orders/${order.id}/discount`);

      onChange(order.id, {
        itemsSubTotal: data.order.itemsSubTotal,
        totalBeforeFee: data.order.totalBeforeFee,
        grandTotalFeeIncluded: data.order.grandTotalFeeIncluded,
        invoice: data.order.invoice,
      });
      setRemoveCouponOpen(false);
      toast.success(t("couponRemoved"));
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("couponRemoveFailed")));
    } finally {
      setRemovingDiscount(false);
    }
  }

  /* A paid order checks for a UPI ID first, then opens the request dialog. An
     unpaid order has nothing to refund, so it opens the dialog straight away. */
  async function openCancelRequest() {
    if (checkingUpi || requesting) return;
    setCheckingUpi(true);

    try {
      if (order.paymentStatus === "paid") {
        const { data } = await axios.get<ProfileResponse>("/api/auth/profile");
        if (!data.upi_id?.trim()) {
          setProfileForUpi(data);
          setUpiGateOpen(true);
          return;
        }
      }
      setRequestOpen(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("requestFailed")));
    } finally {
      setCheckingUpi(false);
    }
  }

  /* A started order: the studio answers, so this only sends the ask. */
  async function handleRequestCancel() {
    setRequesting(true);
    setCancelError(null);

    try {
      const { data } = await axios.post<{
        ok: true;
        cancelRequest: OrderCancelRequestView;
      }>(`/api/user/orders/${order.id}/cancel`, {
        action: "request",
        reason: reason.trim() || undefined,
      });

      onChange(order.id, { cancelRequest: data.cancelRequest });
      setRequestOpen(false);
      setReason("");
    } catch (err) {
      setRequestOpen(false);
      setCancelError(getApiErrorMessage(err, t("requestFailed")));
    } finally {
      setRequesting(false);
    }
  }

  const addressLines = [
    shipping.addressLine1,
    shipping.addressLine2,
    shipping.landmark,
    [shipping.city, shipping.state, shipping.postalCode]
      .filter(Boolean)
      .join(", "),
    shipping.country,
  ].filter((line) => line && line.trim() !== "");
  const addressText = addressLines.join(", ");

  return (
    <article className="overflow-hidden rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white/90 dark:bg-stone-900/90 backdrop-blur-sm sm:rounded-3xl">
      <div className="relative overflow-hidden">
        {/* The picture fills the top-right as a watermark. Its left edge
            dissolves into the card: a white gradient over it (right-to-left:
            solid white, then transparent) fades the image out, so no hard
            edge shows. object-cover fills the area without any stretch. */}
        <div
          aria-hidden
          className="pointer-events-none absolute top-0 right-0 bottom-0 w-2/5 max-w-72"
        >
          <Image
            src={STATUS_IMAGES[order.orderStatus]}
            alt=""
            fill
            sizes="288px"
            className="h-full w-full object-cover object-top-right opacity-50"
          />
          <div className="absolute inset-0 bg-linear-to-r from-white dark:from-stone-900 via-white/50 dark:via-stone-900/50 to-transparent" />
        </div>

        {/* pr reserves the picture's width, so no text runs under it. */}
        <div className="relative p-4 pr-[42%] sm:p-5 sm:pr-80">
          {/* Order ID, ordered-at — one line on desktop. */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                <span className="font-semibold text-stone-700 dark:text-stone-200">
                  {t("orderId")}:{" "}
                </span>
                <span className="font-mono break-all text-stone-600 dark:text-stone-300">
                  {order.orderNumber}
                </span>
              </p>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                <span className="font-semibold text-stone-700 dark:text-stone-200">
                  {t("orderedAt")}:{" "}
                </span>
                {formatDateTime(order.placedAt, { format: "long" })}
              </p>
            </div>
          </div>

          {/* Ship to — the name reads large, then the rest of the address. */}
          <h2 className="mt-4 text-lg leading-snug font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-xl">
            {t("shipTo", { name: shipping.name })}
          </h2>

          <p className="mt-1 flex items-start gap-1.5 text-sm leading-relaxed text-stone-600 dark:text-stone-300">
            <MapPin
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400 dark:text-stone-500"
              aria-hidden
            />
            <span className="min-w-0 flex-1">{addressText}</span>
          </p>

          {shipping.phone && (
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-stone-600 dark:text-stone-300">
              <Phone
                className="h-3.5 w-3.5 shrink-0 text-stone-400 dark:text-stone-500"
                aria-hidden
              />
              {shipping.phone}
            </p>
          )}

          {/* Status, payment and total, under the address. An unpaid accepted
            order shows Pay Now; after payment it shows Download Invoice,
            enabled only when an invoice exists. */}
          <div className="mt-3 space-y-1">
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
                {t("orderStatus")}:{" "}
              </span>
              <span
                className={`text-xs font-semibold ${ORDER_STATUS_TEXT_STYLES[order.orderStatus]}`}
              >
                {t(`status.${order.orderStatus}`)}
              </span>
            </p>
            {showPaymentLine && (
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
                  {order.orderRefunded ? t("refundStatus") : t("orderPayment")}
                  :{" "}
                </span>
                {order.orderRefunded ? (
                  <span
                    className={`text-xs font-semibold ${
                      order.paymentStatus === "refunded"
                        ? ORDER_STATUS_TEXT_STYLES.accepted
                        : "text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {order.paymentStatus === "refunded"
                      ? t("refundComplete")
                      : t("refundPending")}
                  </span>
                ) : (
                  <span
                    className={`text-xs font-semibold ${
                      order.paymentStatus === "paid"
                        ? ORDER_STATUS_TEXT_STYLES.accepted
                        : "text-stone-700 dark:text-stone-200"
                    }`}
                  >
                    {t(`payment.${order.paymentStatus}`)}
                  </span>
                )}
              </p>
            )}
            {showPaymentLine &&
              order.paymentStatus === "refunded" &&
              order.updatedAt && (
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
                    {t("refundedAt")}:{" "}
                  </span>
                  <span className="text-xs font-semibold text-stone-700 dark:text-stone-200">
                    {formatDateTime(order.updatedAt, { format: "long" })}
                  </span>
                </p>
              )}
            {showPaymentLine &&
              order.paymentStatus !== "refunded" &&
              !order.orderRefunded &&
              order.paidAt && (
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
                    {t("paymentDoneAt")}:{" "}
                  </span>
                  <span className="text-xs font-semibold text-stone-700 dark:text-stone-200">
                    {formatDateTime(order.paidAt, { format: "long" })}
                  </span>
                </p>
              )}
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
                {t("totalAmount")}:{" "}
              </span>
              <span
                className={`text-xs font-semibold tabular-nums ${
                  order.paymentStatus === "refunded"
                    ? "text-stone-400 dark:text-stone-500 line-through"
                    : "text-stone-700 dark:text-stone-200"
                }`}
              >
                {formatCurrency(payable)}
              </span>
              {order.paymentStatus === "refunded" && (
                <span className="text-xs font-medium tabular-nums text-stone-500 dark:text-stone-400">
                  {t("refundedAmount", {
                    amount: formatCurrency(order.totalBeforeFee),
                  })}
                </span>
              )}
            </p>

            <OrderCouponLine
              order={order}
              action={
                canRemoveCoupon ? (
                  <button
                    type="button"
                    onClick={() => setRemoveCouponOpen(true)}
                    disabled={removingDiscount}
                    aria-label={t("removeCoupon")}
                    title={t("removeCoupon")}
                    className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-green-600 transition-colors hover:bg-green-100 dark:text-green-400 dark:hover:bg-green-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                ) : null
              }
            />

            {/* The invoice chip sits first; the cancel actions join it when
                they apply. */}
            <div className="mt-4 flex flex-wrap items-center justify-start gap-2">
              {/* Pay Now sits left of the invoice chip while the order is accepted and unpaid. */}
              {order.paymentStatus !== "paid" &&
                order.orderStatus === "accepted" && (
                  <button
                    type="button"
                    onClick={() => void handlePay()}
                    disabled={paying}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-green-600 px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-sm shadow-green-600/25 transition-colors hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {paying
                      ? t("paying")
                      : `${t("payNow")} ${formatCurrency(payable)}`}
                  </button>
                )}

              <OrderInvoiceButton order={order} />

              {request?.status === "pending" && (
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  {t("requestPending")}
                </span>
              )}

              {canCancelNow && (
                <button
                  type="button"
                  onClick={() => setConfirmOpen(true)}
                  disabled={cancelling}
                  className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-full border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                  {cancelling ? t("cancelling") : t("cancelOrder")}
                </button>
              )}

              {canAskCancel && !request && (
                <button
                  type="button"
                  onClick={() => void openCancelRequest()}
                  disabled={requesting || checkingUpi}
                  className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-full border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                  {requesting || checkingUpi
                    ? t("requestSending")
                    : t("requestCancel")}
                </button>
              )}
            </div>

            {request?.status === "rejected" && (
              <p className="mt-1.5 inline-flex items-start gap-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 px-3 py-1.5 text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                {t("requestRejected")}
              </p>
            )}

            {cancelError && (
              <p className="mt-1.5 text-[11px] text-red-600 dark:text-red-400">
                {cancelError}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* The pieces, exactly as they were bought. */}
      <ul className="divide-y divide-stone-100 dark:divide-stone-800 border-t border-stone-100 dark:border-stone-800">
        {order.items.map((item) => (
          <OrderItemRow
            key={item.id}
            item={item}
            orderStatus={order.orderStatus}
          />
        ))}
      </ul>

      <ConfirmDialog
        open={confirmOpen}
        title={t("cancelOrder")}
        description={t("cancelConfirm")}
        confirmLabel={t("cancelYes")}
        cancelLabel={t("keepOrder")}
        tone="danger"
        loading={cancelling}
        onConfirm={handleCancel}
        onClose={() => {
          if (!cancelling) setConfirmOpen(false);
        }}
      />

      <ConfirmDialog
        open={removeCouponOpen}
        title={t("removeCouponTitle")}
        description={t("removeCouponConfirm")}
        confirmLabel={t("removeCouponYes")}
        cancelLabel={t("keepOrder")}
        tone="danger"
        loading={removingDiscount}
        onConfirm={() => void handleRemoveCoupon()}
        onClose={() => {
          if (!removingDiscount) setRemoveCouponOpen(false);
        }}
      />

      {upiGateOpen && profileForUpi && (
        <UpiIdModal
          profile={profileForUpi}
          onClose={() => setUpiGateOpen(false)}
          onComplete={() => {
            setUpiGateOpen(false);
            setRequestOpen(true);
          }}
        />
      )}

      {/* The ask for a paid order, with a place to say why. */}
      <ConfirmDialog
        open={requestOpen}
        title={t("requestTitle")}
        description={
          <>
            <p>{t("requestBody")}</p>
            <label className="mt-3 block">
              <span className="mb-1 block font-semibold text-stone-600 dark:text-stone-300">
                {t("requestReason")}
              </span>
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                maxLength={500}
                placeholder={t("requestReasonPlaceholder")}
                className="w-full resize-none rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2 text-xs text-stone-800 dark:text-stone-100 outline-none focus:border-rose-300 dark:focus:border-rose-500/40 focus-visible:ring-2 focus-visible:ring-rose-200 dark:focus-visible:ring-rose-500/30"
              />
            </label>
          </>
        }
        confirmLabel={t("requestSend")}
        cancelLabel={t("keepOrder")}
        tone="neutral"
        loading={requesting}
        onConfirm={() => void handleRequestCancel()}
        onClose={() => {
          if (!requesting) setRequestOpen(false);
        }}
      />
    </article>
  );
}

/* ------------------------------------------------------------------ */
/*  Empty state                                                        */
/* ------------------------------------------------------------------ */

function EmptyState() {
  const t = useTranslations("dashboard.orders");
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
      <span className="flex h-14 w-14 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-400">
        <Package aria-hidden className="h-6 w-6" strokeWidth={1.5} />
      </span>
      <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
        {t("emptyTitle")}
      </h3>
      <p className="max-w-xs text-sm leading-relaxed text-stone-500 dark:text-stone-400">
        {t("emptyBody")}
      </p>
      <Link
        href="/collections"
        className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-medium text-white shadow-sm shadow-rose-500/25 transition hover:bg-rose-600 active:scale-[0.98]"
      >
        <ShoppingBag className="h-3.5 w-3.5" />
        {t("browse")}
      </Link>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function OrdersClient() {
  const t = useTranslations("dashboard.orders");
  const router = useRouter();

  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setLoading(true);
      setError(null);

      try {
        const { data } = await axios.get<OrdersResponse>("/api/user/orders");
        if (cancelled) return;
        setOrders(data.orders);
      } catch (err) {
        if (cancelled) return;

        const status = axios.isAxiosError(err) ? err.response?.status : null;
        if (status === 401) {
          router.push(
            `/login?callbackUrl=${encodeURIComponent("/dashboard/orders")}`,
          );
          return;
        }

        setError(getApiErrorMessage(err, t("loadFailed")));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [reloadKey, router, t]);

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <SectionEyebrow>{t("eyebrow")}</SectionEyebrow>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
              {t("title")}
            </h1>
          </div>

          <Link
            href="/collections"
            className="inline-flex items-center gap-2 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            {t("browse")}
          </Link>
        </div>

        <SectionDivider className="my-6" size={11} />

        {loading ? (
          <CustomLoader fullScreen={false} label={t("loading")} />
        ) : error ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-rose-200/70 dark:border-rose-500/30 bg-white/85 dark:bg-stone-900/85 px-6 py-12 text-center backdrop-blur-sm sm:rounded-3xl">
            <AlertCircle className="h-6 w-6 text-rose-400" aria-hidden />
            <p className="mt-3 text-sm text-stone-600 dark:text-stone-300">
              {error}
            </p>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
            >
              {t("tryAgain")}
            </button>
          </div>
        ) : orders.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="space-y-4">
            {orders.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                onChange={(orderId, patch) =>
                  setOrders((list) =>
                    list.map((entry) =>
                      entry.id === orderId ? { ...entry, ...patch } : entry,
                    ),
                  )
                }
              />
            ))}
          </div>
        )}
      </div>
    </PageWrapper>
  );
}

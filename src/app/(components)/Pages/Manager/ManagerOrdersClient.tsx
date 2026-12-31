"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import axios from "axios";
import {
  AlertCircle,
  Check,
  ChevronDown,
  CircleCheck,
  Clock,
  Copy,
  ImageOff,
  IndianRupee,
  Loader2,
  MapPin,
  Package,
  Pencil,
  Phone,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import toast from "react-hot-toast";

import StudioModal from "./StudioModal";
import ConfirmDialog from "../../utils/ConfirmDialog";
import PhoneContactButton from "../../utils/PhoneContactButton";
import OrderCouponLine from "../../utils/OrderCouponLine";
import OrderInvoiceButton from "../../utils/OrderInvoiceButton";
import OrderPersonalization from "../../utils/OrderPersonalization";
import SearchCountdownButton from "../../utils/SearchCountdownButton";
import { useDebouncedValue } from "../../utils/Hooks/useDebouncedValue";
import CustomLoader from "../../CustomLoader";
import PageWrapper from "../../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import { formatCurrency } from "../../../../utils/Formator/formatCurrency.util";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import type {
  MarkOrderPaidOfflineResponse,
  OrderItemView,
  OrderStatus,
  OrdersResponse,
  OrderView,
  PersonalizationStatus,
} from "../../../../types/Order/Order.types";
import {
  CANCEL_REQUEST_ORDER_STATUSES,
  ORDER_STATUSES,
  ORDER_STATUS_TEXT_STYLES,
  type OrderStatusInfo,
} from "../../../../utils/Order/orderStatus.util";
import {
  getOrderStatusChangeRuleViolation,
  type OrderStatusChangeRuleCode,
} from "../../../../utils/Order/orderStatusRules.util";

/* ------------------------------------------------------------------ */
/*  Status styling                                                     */
/* ------------------------------------------------------------------ */

/** The picture for the order's current status, from the shared lifecycle list. */
const STATUS_IMAGES = Object.fromEntries(
  ORDER_STATUSES.map((info) => [info.status, info.image]),
) as Record<OrderStatus, (typeof ORDER_STATUSES)[number]["image"]>;

/** The numbered run, in order. Slight delay and rejection are side exits. */
const RUN_STATUSES: readonly OrderStatus[] = [
  "pending",
  "accepted",
  "crafting_in_progress",
  "almost_done",
  "shipped",
  "delivered",
];

/** Statuses outside the numbered run. They show under Extra options, with no step. */
const SIDE_STATUSES: readonly OrderStatus[] = ["slight_delay", "rejected"];

/** `cancelled` belongs to the shopper's direct cancel, so managers never pick it. */
const PICKER_STATUSES = ORDER_STATUSES.filter(
  (info) => info.status !== "cancelled",
);

/** Picker hint shown under a status row blocked by a shared rule. */
const RULE_HINT_KEYS: Record<
  OrderStatusChangeRuleCode,
  | "paidCannotPending"
  | "unpaidStatusRestricted"
  | "shopperCancelledLocked"
  | "managerCannotSetCancelled"
> = {
  PAID_ORDER_CANNOT_BE_PENDING: "paidCannotPending",
  UNPAID_ORDER_STATUS_RESTRICTED: "unpaidStatusRestricted",
  SHOPPER_CANCELLED_ORDER_LOCKED: "shopperCancelledLocked",
  MANAGER_CANNOT_SET_CANCELLED: "managerCannotSetCancelled",
};

/** Matches an order by the shopper's name, email or phone only. */
export function matchesOrderContact(order: OrderView, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;

  const name = order.shipping.name.toLowerCase();
  const email = order.shipping.email.toLowerCase();
  const phone = order.shipping.phone.toLowerCase();
  const haystack = `${name} ${email} ${phone}`;
  if (haystack.includes(needle)) return true;

  const compactNeedle = needle.replace(/[\s\-()+]/g, "");
  const compactPhone = phone.replace(/[\s\-()+]/g, "");
  return compactNeedle.length > 0 && compactPhone.includes(compactNeedle);
}

/* ------------------------------------------------------------------ */
/*  One line                                                           */
/* ------------------------------------------------------------------ */

type OrderItemUpdateResponse = {
  ok: true;
  orderDeleted?: boolean;
  item?: {
    id: string;
    quantity?: number;
    total?: number;
    extraCharges?: number;
    personalizationStatus?: PersonalizationStatus;
  };
  removedItemId?: string;
  order?: {
    itemsSubTotal: number;
    extraCharges: number;
    totalBeforeFee: number;
    grandTotalFeeIncluded: number;
    invoice: OrderView["invoice"];
    itemCount: number;
    quantity: number;
  };
};

function OrderItemRow({
  item,
  editable = false,
  busy = false,
  onSaveQuantity,
  onRemove,
  onOpenExtraCharge,
  onSetPersonalizationStatus,
}: {
  item: OrderItemView;
  editable?: boolean;
  busy?: boolean;
  onSaveQuantity?: (item: OrderItemView, quantity: number) => Promise<boolean>;
  onRemove?: (item: OrderItemView) => void;
  onOpenExtraCharge?: (item: OrderItemView) => void;
  onSetPersonalizationStatus?: (
    item: OrderItemView,
    status: "accepted" | "rejected",
  ) => void;
}) {
  const t = useTranslations("dashboard.orders");
  const tm = useTranslations("manager.orders");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(item.quantity));
  const [saving, setSaving] = useState(false);
  const [quantityError, setQuantityError] = useState<string | null>(null);
  const locked = busy || saving;

  async function saveQuantity() {
    const quantity = Number(draft);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) {
      setQuantityError(tm("quantityInvalid"));
      return;
    }
    if (quantity === item.quantity) {
      setEditing(false);
      setQuantityError(null);
      return;
    }
    setSaving(true);
    setQuantityError(null);
    const saved = await onSaveQuantity?.(item, quantity);
    setSaving(false);
    if (saved) setEditing(false);
  }

  const body = (
    <>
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

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {editable && item.href ? (
              <Link
                href={item.href}
                className="text-sm leading-snug font-semibold wrap-break-word text-stone-900 dark:text-stone-100 transition-colors hover:text-rose-600 dark:hover:text-rose-400"
              >
                {item.productName}
              </Link>
            ) : (
              <p className="text-sm leading-snug font-semibold wrap-break-word text-stone-900 dark:text-stone-100">
                {item.productName}
              </p>
            )}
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

            {item.state !== "available" && (
              <p className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 px-2 py-0.5 text-[10px] font-semibold text-stone-600 dark:text-stone-300">
                <AlertCircle className="h-3 w-3" />
                {item.state === "deleted"
                  ? t("itemDeleted")
                  : t("itemUnavailable")}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1 text-right">
            <p className="text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100">
              {formatCurrency(item.total)}
            </p>
            {editable && editing ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveQuantity();
                }}
                className="flex items-center justify-end gap-1"
              >
                <input
                  type="number"
                  min={1}
                  max={9999}
                  step={1}
                  autoFocus
                  value={draft}
                  disabled={locked}
                  onChange={(event) => setDraft(event.target.value)}
                  aria-label={tm("editQuantity")}
                  className="w-16 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-1.5 py-0.5 text-center text-[11px] font-semibold tabular-nums text-stone-800 dark:text-stone-100 focus:border-rose-300 dark:focus:border-rose-500/40 focus:outline-none focus:ring-1 focus:ring-rose-300 dark:focus:ring-rose-500/40 disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={locked}
                  aria-label={tm("saveQuantity")}
                  className="inline-flex cursor-pointer items-center justify-center rounded-full border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 p-1 text-emerald-700 dark:text-emerald-300 transition-colors hover:border-emerald-300 dark:hover:border-emerald-500/40 hover:bg-emerald-100 dark:hover:bg-emerald-500/15 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Check className="h-3 w-3" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setDraft(String(item.quantity));
                    setQuantityError(null);
                  }}
                  disabled={locked}
                  aria-label={tm("cancelEdit")}
                  className="inline-flex cursor-pointer items-center justify-center rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-1 text-stone-500 dark:text-stone-400 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <X className="h-3 w-3" aria-hidden />
                </button>
              </form>
            ) : editable ? (
              <button
                type="button"
                onClick={() => {
                  setDraft(String(item.quantity));
                  setQuantityError(null);
                  setEditing(true);
                }}
                disabled={locked}
                title={tm("editQuantity")}
                aria-label={tm("editQuantity")}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2 py-0.5 text-[11px] tabular-nums text-stone-500 dark:text-stone-400 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t("qty", { count: item.quantity })} ×{" "}
                {formatCurrency(item.price)}
                <Pencil className="h-3 w-3" aria-hidden />
              </button>
            ) : (
              <p className="text-[11px] tabular-nums text-stone-400 dark:text-stone-500">
                {t("qty", { count: item.quantity })} ×{" "}
                {formatCurrency(item.price)}
              </p>
            )}
            {item.extraCharges > 0 && (
              <p className="text-[11px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                +{formatCurrency(item.extraCharges)}
              </p>
            )}
            {editable && onRemove && (
              <button
                type="button"
                onClick={() => onRemove(item)}
                disabled={locked}
                className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-medium text-stone-400 dark:text-stone-500 transition-colors hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Trash2 className="h-3 w-3" aria-hidden />
                {tm("removeItem")}
              </button>
            )}
            {quantityError && (
              <p className="max-w-44 text-[10px] leading-tight text-rose-600 dark:text-rose-400">
                {quantityError}
              </p>
            )}
          </div>
        </div>

        {item.personalizationData && (
          <OrderPersonalization
            data={item.personalizationData}
            status={item.personalizationStatus}
            action={
              editable && (onOpenExtraCharge || onSetPersonalizationStatus) ? (
                <div className="flex items-center gap-1">
                  {onSetPersonalizationStatus && (
                    <>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          onSetPersonalizationStatus(item, "accepted");
                        }}
                        disabled={
                          locked || item.personalizationStatus === "accepted"
                        }
                        title={tm("personalizationAccept")}
                        aria-label={tm("personalizationAccept")}
                        aria-pressed={item.personalizationStatus === "accepted"}
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                          item.personalizationStatus === "accepted"
                            ? "border-green-200 dark:border-green-500/30 bg-green-50 dark:bg-green-500/10 text-green-600"
                            : "cursor-pointer border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-500 dark:text-stone-400 hover:border-green-300 dark:hover:border-green-500/40 hover:bg-green-50 dark:hover:bg-green-500/10 hover:text-green-600 disabled:cursor-not-allowed disabled:opacity-50"
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          onSetPersonalizationStatus(item, "rejected");
                        }}
                        disabled={
                          locked || item.personalizationStatus === "rejected"
                        }
                        title={tm("personalizationReject")}
                        aria-label={tm("personalizationReject")}
                        aria-pressed={item.personalizationStatus === "rejected"}
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                          item.personalizationStatus === "rejected"
                            ? "border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
                            : "cursor-pointer border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-500 dark:text-stone-400 hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-50"
                        }`}
                      >
                        <X className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </>
                  )}
                  {onOpenExtraCharge && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        onOpenExtraCharge(item);
                      }}
                      disabled={locked}
                      title={tm("extraChargeAction")}
                      aria-label={tm("extraChargeAction")}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <IndianRupee className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  )}
                </div>
              ) : undefined
            }
          />
        )}
      </div>
    </>
  );

  return (
    <li>
      {!editable && item.href ? (
        <Link
          href={item.href}
          className="flex gap-3 px-4 py-3.5 transition-colors hover:bg-rose-50/50 dark:hover:bg-rose-500/10 sm:gap-4 sm:px-5"
        >
          {body}
        </Link>
      ) : (
        <div className="flex gap-3 px-4 py-3.5 sm:gap-4 sm:px-5">{body}</div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ */
/*  One order card                                                     */
/* ------------------------------------------------------------------ */

export function ManagerOrderCard({
  order,
  mode = "orders",
  onOpenStatus,
  onMarkPaidOffline,
  onDecideCancel,
  onMarkRefunded,
  onSaveItemQuantity,
  onRemoveItem,
  onOpenExtraCharge,
  onSetPersonalizationStatus,
  itemBusy = false,
  markingOffline = false,
  refunding = false,
}: {
  order: OrderView;
  mode?: "orders" | "refunds";
  onOpenStatus?: (order: OrderView) => void;
  onMarkPaidOffline?: (order: OrderView) => void;
  onDecideCancel?: (
    order: OrderView,
    decision: "approved" | "rejected",
  ) => void;
  onMarkRefunded?: (order: OrderView) => void;
  onSaveItemQuantity?: (
    order: OrderView,
    item: OrderItemView,
    quantity: number,
  ) => Promise<boolean>;
  onRemoveItem?: (order: OrderView, item: OrderItemView) => void;
  onOpenExtraCharge?: (order: OrderView, item: OrderItemView) => void;
  onSetPersonalizationStatus?: (
    order: OrderView,
    item: OrderItemView,
    status: "accepted" | "rejected",
  ) => void;
  itemBusy?: boolean;
  markingOffline?: boolean;
  refunding?: boolean;
}) {
  const t = useTranslations("dashboard.orders");
  const tm = useTranslations("manager.orders");
  const tr = useTranslations("manager.cancellationRefunds");
  const isRefundMode = mode === "refunds";
  const { shipping } = order;
  const payable = order.grandTotalFeeIncluded;
  const itemsEditable =
    !isRefundMode &&
    order.orderStatus === "pending" &&
    Boolean(onSaveItemQuantity) &&
    Boolean(onRemoveItem);

  /* A request can only be decided while the order is still in a requestable
     status. */
  const requestable = (
    CANCEL_REQUEST_ORDER_STATUSES as readonly OrderStatus[]
  ).includes(order.orderStatus);

  async function copyUpiId() {
    if (!order.upiId) return;
    try {
      await navigator.clipboard.writeText(order.upiId);
      toast.success(tr("upiCopied"));
    } catch {
      toast.error(tr("upiCopyFailed"));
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
              <PhoneContactButton
                phone={shipping.phone}
                contactName={shipping.name}
                className="cursor-pointer text-left transition-colors hover:text-rose-600 dark:hover:text-rose-400"
              >
                {shipping.phone}
              </PhoneContactButton>
            </p>
          )}

          <div className="mt-3 space-y-1">
            {!isRefundMode && (
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
                  {t("orderStatus")}:{" "}
                </span>
                <span
                  className={`text-xs font-semibold ${ORDER_STATUS_TEXT_STYLES[order.orderStatus]}`}
                >
                  {t(`status.${order.orderStatus}`)}
                </span>
                {onOpenStatus && order.orderStatus !== "cancelled" && (
                  <button
                    type="button"
                    onClick={() => onOpenStatus(order)}
                    aria-label={tm("changeStatus")}
                    className="inline-flex cursor-pointer items-center gap-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:text-rose-700 dark:hover:text-rose-300"
                  >
                    {tm("changeStatus")}
                    <ChevronDown className="h-3 w-3" aria-hidden />
                  </button>
                )}
              </p>
            )}
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
                {isRefundMode ? tr("refundStatus") : t("orderPayment")}:{" "}
              </span>
              {isRefundMode ? (
                <span
                  className={`text-xs font-semibold ${
                    order.paymentStatus === "refunded"
                      ? ORDER_STATUS_TEXT_STYLES.accepted
                      : "text-amber-600 dark:text-amber-400"
                  }`}
                >
                  {order.paymentStatus === "refunded"
                    ? tr("complete")
                    : tr("pending")}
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
              {!isRefundMode &&
                onMarkPaidOffline &&
                order.orderStatus === "accepted" &&
                order.paymentStatus !== "paid" &&
                order.paymentStatus !== "refunded" && (
                  <button
                    type="button"
                    onClick={() => onMarkPaidOffline(order)}
                    disabled={markingOffline}
                    className="inline-flex cursor-pointer items-center gap-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:text-rose-700 dark:hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {markingOffline
                      ? tm("offlineMarking")
                      : tm("collectedOffline")}
                  </button>
                )}
            </p>
            {!isRefundMode && order.paidAt && (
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
                {isRefundMode ? tr("refundAmount") : t("totalAmount")}:{" "}
              </span>
              <span className="text-xs font-semibold tabular-nums text-stone-700 dark:text-stone-200">
                {formatCurrency(isRefundMode ? order.totalBeforeFee : payable)}
              </span>
            </p>

            <OrderCouponLine order={order} />

            {isRefundMode && (
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
                  UPI ID:{" "}
                </span>
                <button
                  type="button"
                  onClick={() => void copyUpiId()}
                  disabled={!order.upiId}
                  className="inline-flex cursor-pointer items-center gap-1 font-mono text-xs font-semibold text-stone-700 dark:text-stone-200 transition-colors hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {order.upiId || "—"}
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                </button>
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {isRefundMode && order.paymentStatus !== "refunded" && (
                <button
                  type="button"
                  onClick={() => onMarkRefunded?.(order)}
                  disabled={refunding}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-green-600 px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-sm shadow-green-600/25 transition-colors hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {refunding ? tr("marking") : tr("refundedButton")}
                </button>
              )}
              <OrderInvoiceButton
                order={order}
                showRawResponse
                showRefreshInvoice
              />
            </div>
          </div>
        </div>
      </div>

      {/* The shopper asked to cancel a started order: one answer closes it. */}
      {!isRefundMode && order.cancelRequest?.status === "pending" && (
        <div className="border-t border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-3 sm:px-5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
            <Clock className="h-3.5 w-3.5" aria-hidden />
            {tm("cancelRequestTitle")}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-stone-600 dark:text-stone-300">
            {order.cancelRequest.reason?.trim() ? (
              <>
                {tm("cancelRequestReasonLabel")}{" "}
                <span className="italic">
                  &ldquo;{order.cancelRequest.reason}&rdquo;
                </span>
              </>
            ) : (
              tm("cancelRequestNoReason")
            )}
          </p>
          <p className="mt-0.5 text-[10px] text-stone-400 dark:text-stone-500">
            {tm("cancelRequestAt", {
              time: formatDateTime(order.cancelRequest.requestedAt, {
                format: "long",
              }),
            })}
          </p>
          {requestable ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onDecideCancel?.(order, "approved")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600"
              >
                {tm("approveCancel")}
              </button>
              <button
                type="button"
                onClick={() => onDecideCancel?.(order, "rejected")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-[11px] font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60"
              >
                {tm("rejectCancel")}
              </button>
            </div>
          ) : null}
        </div>
      )}

      <ul className="divide-y divide-stone-100 dark:divide-stone-800 border-t border-stone-100 dark:border-stone-800">
        {order.items.map((item) => (
          <OrderItemRow
            key={item.id}
            item={item}
            editable={itemsEditable}
            busy={itemBusy}
            onSaveQuantity={(picked, quantity) =>
              onSaveItemQuantity
                ? onSaveItemQuantity(order, picked, quantity)
                : Promise.resolve(false)
            }
            onRemove={(picked) => onRemoveItem?.(order, picked)}
            onOpenExtraCharge={
              onOpenExtraCharge
                ? (picked) => onOpenExtraCharge(order, picked)
                : undefined
            }
            onSetPersonalizationStatus={
              onSetPersonalizationStatus
                ? (picked, status) =>
                    onSetPersonalizationStatus(order, picked, status)
                : undefined
            }
          />
        ))}
      </ul>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/*  Empty state                                                        */
/* ------------------------------------------------------------------ */

function EmptyState() {
  const tm = useTranslations("manager.orders");
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
      <span className="flex h-14 w-14 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-400">
        <Package aria-hidden className="h-6 w-6" strokeWidth={1.5} />
      </span>
      <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
        {tm("emptyTitle")}
      </h3>
      <p className="max-w-xs text-sm leading-relaxed text-stone-500 dark:text-stone-400">
        {tm("emptyBody")}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Status picker                                                      */
/* ------------------------------------------------------------------ */

/**
 * Every status top to bottom, each with its lifecycle picture on the right.
 * The current one is marked; a tap sends the change and closes on success.
 */
function StatusPickerModal({
  order,
  saving,
  error,
  onClose,
  onPick,
}: {
  order: OrderView | null;
  saving: OrderStatus | null;
  error: string | null;
  onClose: () => void;
  onPick: (order: OrderView, nextStatus: OrderStatus) => void;
}) {
  const tm = useTranslations("manager.orders");
  const t = useTranslations("dashboard.orders");

  if (!order) return null;

  /* The order's place in the run, so every earlier step can show as passed.
     A slight delay sits after crafting, so it still completes steps 1 to 3. */
  const passedRunIndex =
    order.orderStatus === "slight_delay"
      ? RUN_STATUSES.indexOf("crafting_in_progress")
      : RUN_STATUSES.indexOf(order.orderStatus);

  /**
   * One status row: text on the left, the picture on the right. The picture keeps
   * its own aspect ratio and its height sets the row height, so nothing is cropped.
   */
  const renderRow = (info: OrderStatusInfo) => {
    const isCurrent = info.status === order.orderStatus;
    const isSaving = saving === info.status;
    const ruleViolation = getOrderStatusChangeRuleViolation(
      { orderStatus: order.orderStatus, paymentStatus: order.paymentStatus },
      info.status,
    );
    const blockedByRule = !isCurrent && ruleViolation !== null;
    const locked = saving !== null || blockedByRule;
    const runIndex = RUN_STATUSES.indexOf(info.status);
    const isSide = runIndex === -1;
    /* A side status leaves the run, so it has no step number. */
    const hasStep = !isSide;
    /* Run steps are numbered 1..6, so Almost done is 4 even though its photo
       is named 5. Every run step before the current one stays marked; the chip
       stays on the current one only. A side status never counts as passed, so a
       run that skipped the delay keeps it plain. */
    const displayStep = runIndex + 1;
    const isPassed = !isCurrent && !isSide && passedRunIndex > runIndex;

    return (
      <li key={info.status}>
        <button
          type="button"
          disabled={locked}
          aria-current={isCurrent ? "step" : undefined}
          onClick={() => onPick(order, info.status)}
          className={`relative flex w-full items-stretch overflow-hidden rounded-2xl border text-left transition-colors ${
            isCurrent
              ? "border-rose-300 dark:border-rose-500/40 bg-white dark:bg-stone-900 ring-2 ring-rose-200 dark:ring-rose-500/30"
              : isPassed
                ? "border-rose-200 dark:border-rose-500/30 bg-linear-to-r from-rose-100 dark:from-rose-500/15 via-white dark:via-stone-950 to-white dark:to-stone-950"
                : "border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 hover:border-rose-200 dark:hover:border-rose-500/30"
          } ${locked ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-3 p-2.5 sm:p-3">
            {hasStep && (
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                  isCurrent
                    ? "bg-rose-500 text-white"
                    : isPassed
                      ? "bg-rose-100 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400"
                      : "bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400"
                }`}
              >
                {isPassed ? (
                  <Check className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  displayStep
                )}
              </span>
            )}

            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {t(`status.${info.status}`)}
                </span>
                {isCurrent && (
                  <CircleCheck
                    role="img"
                    aria-label={tm("currentStatus")}
                    className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400"
                  />
                )}
              </span>
              {(hasStep || isSaving || blockedByRule) && (
                <span className="mt-0.5 block text-[10px] text-stone-400 dark:text-stone-500">
                  {isSaving
                    ? tm("statusSaving")
                    : blockedByRule && ruleViolation
                      ? tm(RULE_HINT_KEYS[ruleViolation])
                      : tm("stepLabel", { step: displayStep })}
                </span>
              )}
            </span>
          </div>

          {/* The same low-opacity picture and white fade as the order card. */}
          <div
            aria-hidden
            className="relative w-24 shrink-0 self-start overflow-hidden sm:w-28"
          >
            <Image
              src={info.image}
              alt=""
              sizes="144px"
              className={`h-auto w-full opacity-50 ${
                isSaving ? "animate-pulse" : ""
              }`}
            />
            <div className="pointer-events-none absolute inset-0 bg-linear-to-r from-white dark:from-stone-900 via-white/50 dark:via-stone-900/50 to-transparent" />
          </div>
        </button>
      </li>
    );
  };

  return (
    <StudioModal
      open
      onClose={onClose}
      busy={saving !== null}
      title={tm("statusModalTitle")}
      subtitle={
        <>
          {order.paymentStatus === "paid"
            ? tm("statusModalHint")
            : tm("statusModalUnpaidHint")}{" "}
          <span className="font-mono font-semibold text-stone-900 dark:text-stone-100">
            {order.orderNumber}
          </span>
        </>
      }
    >
      {error && (
        <p className="mb-3 flex items-start gap-1.5 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      {/* The main run. Slight delay and rejection are side exits, shown below.
          Cancelled is shopper-only and never appears here. */}
      <ol className="space-y-2">
        {PICKER_STATUSES.filter(
          (info) => !SIDE_STATUSES.includes(info.status),
        ).map(renderRow)}
      </ol>

      <div className="mt-4 border-t border-stone-100 dark:border-stone-800 pt-3">
        <p className="mb-2 px-1 text-[11px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
          {tm("extraSectionTitle")}
        </p>
        <ol className="space-y-2">
          {PICKER_STATUSES.filter((info) =>
            SIDE_STATUSES.includes(info.status),
          ).map(renderRow)}
        </ol>
      </div>
    </StudioModal>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function ManagerOrdersClient() {
  const tm = useTranslations("manager.orders");
  const t = useTranslations("dashboard.orders");
  const router = useRouter();

  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput);

  const [statusOrder, setStatusOrder] = useState<OrderView | null>(null);
  const [savingStatus, setSavingStatus] = useState<OrderStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [offlineOrder, setOfflineOrder] = useState<OrderView | null>(null);
  const [markingOffline, setMarkingOffline] = useState(false);

  const [decisionOrder, setDecisionOrder] = useState<OrderView | null>(null);
  const [decision, setDecision] = useState<"approved" | "rejected" | null>(
    null,
  );
  const [refundOrder, setRefundOrder] = useState<OrderView | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const [itemBusyOrderId, setItemBusyOrderId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{
    order: OrderView;
    item: OrderItemView;
  } | null>(null);
  const [removingItem, setRemovingItem] = useState(false);
  const [extraChargeTarget, setExtraChargeTarget] = useState<{
    order: OrderView;
    item: OrderItemView;
  } | null>(null);
  const [extraChargeDraft, setExtraChargeDraft] = useState("");
  const [extraChargeError, setExtraChargeError] = useState<string | null>(null);
  const [savingExtraCharge, setSavingExtraCharge] = useState(false);

  /* Apply the picked status to the one card, so the list keeps its place. */
  async function changeStatus(order: OrderView, nextStatus: OrderStatus) {
    if (nextStatus === order.orderStatus) {
      setStatusOrder(null);
      return;
    }

    setSavingStatus(nextStatus);
    setStatusError(null);

    try {
      const { data } = await axios.patch<{
        ok: true;
        order: { id: string; orderNumber: string; orderStatus: OrderStatus };
      }>(`/api/manager/orders/${order.id}`, { orderStatus: nextStatus });

      setOrders((prev) =>
        prev.map((item) =>
          item.id === order.id
            ? { ...item, orderStatus: data.order.orderStatus }
            : item,
        ),
      );
      setStatusOrder(null);
    } catch (err) {
      const code = axios.isAxiosError(err)
        ? (err.response?.data as { code?: unknown } | undefined)?.code
        : undefined;
      const message =
        code === "PENDING_PERSONALIZATION_EXISTS"
          ? tm("pendingPersonalizationBlocked")
          : getApiErrorMessage(err, tm("statusChangeFailed"));
      setStatusError(message);
      toast.error(message);
    } finally {
      setSavingStatus(null);
    }
  }

  /* The manager collected the money outside the website: record the offline
     payment through the same capture rules and let the invoice job run. */
  async function markPaidOffline() {
    if (!offlineOrder || markingOffline) return;

    const order = offlineOrder;
    setMarkingOffline(true);

    try {
      const { data } = await axios.post<MarkOrderPaidOfflineResponse>(
        `/api/manager/orders/${order.id}/mark-paid-offline`,
      );

      setOrders((prev) =>
        prev.map((item) =>
          item.id === order.id
            ? {
                ...item,
                paymentStatus: data.paymentStatus,
                paidAt: data.paidAt ?? item.paidAt,
                hasInvoice: data.hasInvoice || item.hasInvoice,
              }
            : item,
        ),
      );
      setOfflineOrder(null);
      toast.success(tm("offlineMarked"));
    } catch (err) {
      toast.error(getApiErrorMessage(err, tm("offlineMarkFailed")));
    } finally {
      setMarkingOffline(false);
    }
  }

  function applyOrderItemUpdate(
    orderId: string,
    summary: NonNullable<OrderItemUpdateResponse["order"]>,
    updated?: {
      id: string;
      quantity?: number;
      total?: number;
      extraCharges?: number;
      personalizationStatus?: PersonalizationStatus;
    },
    removedItemId?: string,
  ) {
    setOrders((prev) =>
      prev.map((order) => {
        if (order.id !== orderId) return order;
        const items = order.items
          .filter((item) => item.id !== removedItemId)
          .map((item) =>
            updated && item.id === updated.id
              ? {
                  ...item,
                  ...(updated.quantity !== undefined
                    ? { quantity: updated.quantity }
                    : {}),
                  ...(updated.total !== undefined
                    ? { total: updated.total }
                    : {}),
                  ...(updated.extraCharges !== undefined
                    ? { extraCharges: updated.extraCharges }
                    : {}),
                  ...(updated.personalizationStatus !== undefined
                    ? { personalizationStatus: updated.personalizationStatus }
                    : {}),
                }
              : item,
          );
        return {
          ...order,
          items,
          itemsSubTotal: summary.itemsSubTotal,
          totalBeforeFee: summary.totalBeforeFee,
          grandTotalFeeIncluded: summary.grandTotalFeeIncluded,
          invoice: summary.invoice,
          itemCount: summary.itemCount,
          quantity: summary.quantity,
        };
      }),
    );
  }

  async function updateItemQuantity(
    order: OrderView,
    item: OrderItemView,
    quantity: number,
  ): Promise<boolean> {
    setItemBusyOrderId(order.id);

    try {
      const { data } = await axios.patch<OrderItemUpdateResponse>(
        `/api/manager/orders/${order.id}/items/${item.id}`,
        { quantity },
      );
      if (data.order) applyOrderItemUpdate(order.id, data.order, data.item);
      toast.success(tm("itemUpdated"));
      return true;
    } catch (err) {
      toast.error(getApiErrorMessage(err, tm("itemUpdateFailed")));
      return false;
    } finally {
      setItemBusyOrderId(null);
    }
  }

  function openExtraCharge(order: OrderView, item: OrderItemView) {
    setExtraChargeTarget({ order, item });
    setExtraChargeDraft(item.extraCharges > 0 ? String(item.extraCharges) : "");
    setExtraChargeError(null);
  }

  async function saveExtraCharge() {
    if (!extraChargeTarget || savingExtraCharge) return;

    const raw = extraChargeDraft.trim();
    const amount = raw === "" ? 0 : Number(raw);
    if (
      !Number.isFinite(amount) ||
      amount < 0 ||
      amount > 100000 ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6
    ) {
      setExtraChargeError(tm("extraChargeInvalid"));
      return;
    }

    const { order, item } = extraChargeTarget;
    setSavingExtraCharge(true);
    setItemBusyOrderId(order.id);
    setExtraChargeError(null);

    try {
      const { data } = await axios.patch<OrderItemUpdateResponse>(
        `/api/manager/orders/${order.id}/items/${item.id}/extra-charge`,
        { extraCharge: Number(amount.toFixed(2)) },
      );
      if (data.order) {
        applyOrderItemUpdate(order.id, data.order, {
          id: item.id,
          extraCharges: data.item?.extraCharges ?? amount,
          personalizationStatus:
            data.item?.personalizationStatus ??
            (amount > 0 ? "accepted" : "pending"),
        });
      }
      toast.success(tm("extraChargeSaved"));
      setExtraChargeTarget(null);
    } catch (err) {
      const message = getApiErrorMessage(err, tm("extraChargeSaveFailed"));
      setExtraChargeError(message);
      toast.error(message);
    } finally {
      setSavingExtraCharge(false);
      setItemBusyOrderId(null);
    }
  }

  async function setPersonalizationStatus(
    order: OrderView,
    item: OrderItemView,
    status: "accepted" | "rejected",
  ) {
    if (itemBusyOrderId === order.id) return;
    setItemBusyOrderId(order.id);

    try {
      const { data } = await axios.patch<OrderItemUpdateResponse>(
        `/api/manager/orders/${order.id}/items/${item.id}/personalization-status`,
        { status },
      );
      if (data.order) {
        applyOrderItemUpdate(order.id, data.order, {
          id: item.id,
          extraCharges: data.item?.extraCharges,
          personalizationStatus: data.item?.personalizationStatus ?? status,
        });
      }
      toast.success(
        status === "accepted"
          ? tm("personalizationAccepted")
          : tm("personalizationRejected"),
      );
    } catch (err) {
      toast.error(getApiErrorMessage(err, tm("personalizationStatusFailed")));
    } finally {
      setItemBusyOrderId(null);
    }
  }

  async function confirmRemoveItem() {
    if (!removeTarget) return;

    const { order, item } = removeTarget;
    const isLastItem = order.items.length <= 1;
    setRemovingItem(true);
    setItemBusyOrderId(order.id);

    try {
      const { data } = await axios.delete<OrderItemUpdateResponse>(
        `/api/manager/orders/${order.id}/items/${item.id}`,
      );

      if (data.orderDeleted) {
        setOrders((prev) => prev.filter((entry) => entry.id !== order.id));
        toast.success(tm("orderDeleted"));
      } else if (data.order) {
        applyOrderItemUpdate(order.id, data.order, undefined, item.id);
        toast.success(tm("itemUpdated"));
      }
      setRemoveTarget(null);
    } catch (err) {
      toast.error(
        getApiErrorMessage(
          err,
          isLastItem ? tm("orderDeleteFailed") : tm("itemUpdateFailed"),
        ),
      );
    } finally {
      setRemovingItem(false);
      setItemBusyOrderId(null);
    }
  }

  /* Approving cancels the order in the same call, so the card takes both the
     new order status and the answered request from the answer. */
  async function answerCancelRequest(
    order: OrderView,
    answer: "approved" | "rejected",
    refund?: boolean,
  ) {
    setDeciding(true);
    setDecisionError(null);

    try {
      const { data } = await axios.patch<{
        ok: true;
        order: { id: string; orderNumber: string; orderStatus: OrderStatus };
        cancelRequest: {
          id: string;
          status: "approved" | "rejected";
          decidedAt: string | null;
        };
        orderRefunded?: boolean;
      }>(`/api/manager/orders/${order.id}/cancel-request`, {
        decision: answer,
        ...(answer === "approved" ? { refund: refund === true } : {}),
      });

      if (answer === "approved" && data.orderRefunded) {
        setOrders((prev) => prev.filter((item) => item.id !== order.id));
      } else {
        setOrders((prev) =>
          prev.map((item) =>
            item.id === order.id
              ? {
                  ...item,
                  orderStatus: data.order.orderStatus,
                  cancelRequest: item.cancelRequest
                    ? {
                        ...item.cancelRequest,
                        status: data.cancelRequest.status,
                        decidedAt: data.cancelRequest.decidedAt,
                      }
                    : null,
                }
              : item,
          ),
        );
      }

      setDecisionOrder(null);
      setDecision(null);
      setRefundOrder(null);
    } catch (err) {
      setDecisionOrder(null);
      setDecision(null);
      setRefundOrder(null);
      const message = getApiErrorMessage(err, tm("decisionFailed"));
      setDecisionError(message);
      toast.error(message);
    } finally {
      setDeciding(false);
    }
  }

  useEffect(() => {
    const apply = () => setSearch(debouncedSearch.trim());
    apply();
  }, [debouncedSearch]);

  const runSearch = () => {
    setSearch(searchInput.trim());
  };

  const hasActiveFilters = searchInput.length > 0;

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
  };

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setLoading(true);
      setError(null);

      try {
        const { data } = await axios.get<OrdersResponse>("/api/manager/orders");
        if (cancelled) return;
        setOrders(data.orders);
      } catch (err) {
        if (cancelled) return;

        const status = axios.isAxiosError(err) ? err.response?.status : null;
        if (status === 401) {
          router.push(
            `/login?callbackUrl=${encodeURIComponent("/manager/orders")}`,
          );
          return;
        }

        setError(getApiErrorMessage(err, tm("loadFailed")));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [reloadKey, router, tm]);

  const isSearching = search.trim().length > 0;
  const matchingOrders = isSearching
    ? orders.filter((order) => matchesOrderContact(order, search))
    : [];
  const otherOrders = isSearching
    ? orders.filter((order) => !matchesOrderContact(order, search))
    : [];

  const renderOrderCard = (order: OrderView) => (
    <ManagerOrderCard
      key={order.id}
      order={order}
      onOpenStatus={(picked) => {
        setStatusError(null);
        setStatusOrder(picked);
      }}
      onMarkPaidOffline={(picked) => setOfflineOrder(picked)}
      markingOffline={markingOffline && offlineOrder?.id === order.id}
      onDecideCancel={(picked, answer) => {
        setDecisionError(null);
        if (answer === "approved" && picked.paymentStatus === "paid") {
          setRefundOrder(picked);
        } else {
          setDecision(answer);
          setDecisionOrder(picked);
        }
      }}
      itemBusy={itemBusyOrderId === order.id}
      onSaveItemQuantity={(pickedOrder, pickedItem, quantity) =>
        updateItemQuantity(pickedOrder, pickedItem, quantity)
      }
      onRemoveItem={(pickedOrder, pickedItem) => {
        setRemoveTarget({ order: pickedOrder, item: pickedItem });
      }}
      onOpenExtraCharge={openExtraCharge}
      onSetPersonalizationStatus={setPersonalizationStatus}
    />
  );

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <SectionEyebrow>{tm("eyebrow")}</SectionEyebrow>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
              {tm("title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:text-base">
              {tm("subtitle")}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden
            />
            {tm("refresh")}
          </button>
        </div>

        <SectionDivider className="my-6" size={11} />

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
                placeholder={tm("searchPlaceholder")}
                aria-label={tm("searchAria")}
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 py-2 pr-20 pl-9 text-xs text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 transition-colors focus:border-rose-300 dark:focus:border-rose-500/40 focus:outline-none focus:ring-1 focus:ring-rose-300 dark:focus:ring-rose-500/40"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput("")}
                  aria-label={tm("clearSearch")}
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
                label={tm("searchAria")}
                title={tm("searchTitle")}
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
                {tm("clearFilters")}
              </button>
            )}
          </div>
        </div>

        <SectionDivider className="my-6" size={11} />

        {decisionError && (
          <p className="mb-4 flex items-start gap-1.5 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {decisionError}
          </p>
        )}

        {loading ? (
          <CustomLoader fullScreen={false} label={tm("loading")} />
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
        ) : isSearching ? (
          <>
            {matchingOrders.length > 0 ? (
              <div className="space-y-4">
                {matchingOrders.map(renderOrderCard)}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-10 text-center backdrop-blur-sm sm:rounded-3xl">
                <p className="text-sm text-stone-600 dark:text-stone-300">
                  {tm("noMatches")}
                </p>
              </div>
            )}
            {otherOrders.length > 0 && (
              <>
                <SectionDivider className="my-6" size={11} />
                <div className="space-y-4">
                  {otherOrders.map(renderOrderCard)}
                </div>
              </>
            )}
          </>
        ) : (
          <div className="space-y-4">{orders.map(renderOrderCard)}</div>
        )}

        <StatusPickerModal
          order={statusOrder}
          saving={savingStatus}
          error={statusError}
          onClose={() => {
            if (savingStatus) return;
            setStatusOrder(null);
          }}
          onPick={(order, nextStatus) => {
            void changeStatus(order, nextStatus);
          }}
        />

        <ConfirmDialog
          open={offlineOrder !== null}
          title={tm("offlineConfirmTitle")}
          description={
            <div className="w-full rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 px-4 py-3 text-center">
              <p className="text-[10px] font-semibold tracking-wider text-stone-500 dark:text-stone-400 uppercase">
                {tm("offlineConfirmAmountLabel")}
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-stone-900 dark:text-stone-100">
                {formatCurrency(offlineOrder?.grandTotalFeeIncluded ?? 0)}
              </p>
              <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">
                {tm("offlineConfirmAmountHint")}
              </p>
            </div>
          }
          confirmLabel={tm("offlineConfirmYes")}
          cancelLabel={tm("offlineConfirmNo")}
          tone="neutral"
          hideHeader
          loading={markingOffline}
          onConfirm={() => {
            void markPaidOffline();
          }}
          onClose={() => {
            if (markingOffline) return;
            setOfflineOrder(null);
          }}
        />

        <ConfirmDialog
          open={decisionOrder !== null}
          title={
            decision === "approved"
              ? tm("approveCancelTitle")
              : tm("rejectCancelTitle")
          }
          description={
            decision === "approved"
              ? tm("approveCancelBody", {
                  orderNumber: decisionOrder?.orderNumber ?? "",
                })
              : tm("rejectCancelBody", {
                  orderNumber: decisionOrder?.orderNumber ?? "",
                })
          }
          confirmLabel={
            decision === "approved" ? tm("approveCancel") : tm("rejectCancel")
          }
          cancelLabel={tm("cancelDecision")}
          tone={decision === "approved" ? "danger" : "neutral"}
          loading={deciding}
          onConfirm={() => {
            if (decisionOrder && decision) {
              void answerCancelRequest(
                decisionOrder,
                decision,
                decision === "approved" ? false : undefined,
              );
            }
          }}
          onClose={() => {
            if (deciding) return;
            setDecisionOrder(null);
            setDecision(null);
          }}
        />

        <ConfirmDialog
          open={removeTarget !== null}
          title={
            removeTarget
              ? tm("removeItemTitle", {
                  product: removeTarget.item.productName,
                })
              : ""
          }
          description={
            removeTarget
              ? removeTarget.order.items.length <= 1
                ? tm("removeLastItemBody", {
                    orderNumber: removeTarget.order.orderNumber,
                  })
                : tm("removeItemBody")
              : undefined
          }
          confirmLabel={
            removeTarget && removeTarget.order.items.length <= 1
              ? tm("confirmRemoveOrder")
              : tm("confirmRemove")
          }
          cancelLabel={tm("keepItem")}
          tone="danger"
          loading={removingItem}
          onConfirm={() => {
            void confirmRemoveItem();
          }}
          onClose={() => {
            if (removingItem) return;
            setRemoveTarget(null);
          }}
        />

        <StudioModal
          open={extraChargeTarget !== null}
          busy={savingExtraCharge}
          onClose={() => {
            if (savingExtraCharge) return;
            setExtraChargeTarget(null);
            setExtraChargeError(null);
          }}
          title={tm("extraChargeTitle")}
          subtitle={
            extraChargeTarget
              ? tm("extraChargeSubtitle", {
                  product: extraChargeTarget.item.productName,
                })
              : undefined
          }
          footer={
            <>
              <button
                type="button"
                onClick={() => {
                  if (savingExtraCharge) return;
                  setExtraChargeTarget(null);
                  setExtraChargeError(null);
                }}
                disabled={savingExtraCharge}
                className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {tm("cancelEdit")}
              </button>
              <button
                type="submit"
                form="extra-charge-form"
                disabled={savingExtraCharge}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingExtraCharge ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                  <Check className="h-3.5 w-3.5" aria-hidden />
                )}
                {tm("extraChargeSave")}
              </button>
            </>
          }
        >
          <form
            id="extra-charge-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void saveExtraCharge();
            }}
            className="space-y-3"
          >
            <div>
              <label
                htmlFor="extra-charge-amount"
                className="text-xs font-semibold text-stone-700 dark:text-stone-200"
              >
                {tm("extraChargeLabel")}
              </label>
              <div className="relative mt-1.5">
                <IndianRupee
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400 dark:text-stone-500"
                  aria-hidden
                />
                <input
                  id="extra-charge-amount"
                  type="number"
                  min={0}
                  max={100000}
                  step="0.01"
                  inputMode="decimal"
                  autoFocus
                  value={extraChargeDraft}
                  disabled={savingExtraCharge}
                  onChange={(event) => {
                    setExtraChargeDraft(event.target.value);
                    if (extraChargeError) setExtraChargeError(null);
                  }}
                  placeholder="0"
                  className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 py-2 pr-3 pl-8 text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100 transition-colors focus:border-rose-300 dark:focus:border-rose-500/40 focus:ring-2 focus:ring-rose-100 dark:focus:ring-rose-500/20 focus:outline-none disabled:opacity-60"
                />
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed whitespace-pre-line text-stone-500 dark:text-stone-400">
                {tm("extraChargeHint")}
              </p>
            </div>
            {extraChargeError && (
              <p className="flex items-start gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                <AlertCircle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  aria-hidden
                />
                <span>{extraChargeError}</span>
              </p>
            )}
          </form>
        </StudioModal>

        <StudioModal
          open={refundOrder !== null}
          busy={deciding}
          onClose={() => {
            if (deciding) return;
            setRefundOrder(null);
          }}
          title={tm("refundChoiceTitle")}
          subtitle={
            refundOrder
              ? tm("refundChoiceBody", { orderNumber: refundOrder.orderNumber })
              : undefined
          }
          footer={
            <>
              <button
                type="button"
                onClick={() => setRefundOrder(null)}
                disabled={deciding}
                className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {tm("cancelDecision")}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (refundOrder) {
                    void answerCancelRequest(refundOrder, "approved", false);
                  }
                }}
                disabled={deciding}
                className="cursor-pointer rounded-full border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {tm("cancelWithoutRefund")}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (refundOrder) {
                    void answerCancelRequest(refundOrder, "approved", true);
                  }
                }}
                disabled={deciding}
                className="cursor-pointer rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {tm("refundUser")}
              </button>
            </>
          }
        >
          <p className="text-xs leading-relaxed text-stone-600 dark:text-stone-300">
            {tm("refundChoiceNote")}
          </p>
        </StudioModal>
      </div>
    </PageWrapper>
  );
}

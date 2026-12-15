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
  Flower2,
  MapPin,
  Package,
  Phone,
  RefreshCw,
} from "lucide-react";

import StudioModal from "./StudioModal";
import ConfirmDialog from "../../utils/ConfirmDialog";
import OrderInvoiceButton from "../../utils/OrderInvoiceButton";
import CustomLoader from "../../CustomLoader";
import PageWrapper from "../../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import { formatCurrency } from "../../../../utils/Formator/formatCurrency.util";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import type {
  OrderItemView,
  OrderStatus,
  OrdersResponse,
  OrderView,
} from "../../../../types/Order/Order.types";
import {
  CANCEL_REQUEST_ORDER_STATUSES,
  ORDER_STATUSES,
  ORDER_STATUS_TEXT_STYLES,
  type OrderStatusInfo,
} from "../../../../utils/Order/orderStatus.util";
import { getOrderStatusChangeRuleViolation } from "../../../../utils/Order/orderStatusRules.util";

/* ------------------------------------------------------------------ */
/*  Status styling                                                     */
/* ------------------------------------------------------------------ */

/** The picture for the order's current status, from the shared lifecycle list. */
const STATUS_IMAGES = Object.fromEntries(
  ORDER_STATUSES.map((info) => [info.status, info.image]),
) as Record<OrderStatus, (typeof ORDER_STATUSES)[number]["image"]>;

/** The numbered run, in order. Slight delay and cancellation are side exits. */
const RUN_STATUSES: readonly OrderStatus[] = [
  "pending",
  "accepted",
  "crafting_in_progress",
  "almost_done",
  "shipped",
  "delivered",
];

/** Statuses outside the numbered run. They show under Extra options, with no step. */
const SIDE_STATUSES: readonly OrderStatus[] = ["slight_delay", "cancelled"];

/* ------------------------------------------------------------------ */
/*  One line                                                           */
/* ------------------------------------------------------------------ */

function OrderItemRow({ item }: { item: OrderItemView }) {
  const t = useTranslations("dashboard.orders");

  const body = (
    <>
      <div className="relative h-18 w-18 shrink-0 overflow-hidden rounded-xl border border-stone-100 bg-linear-to-br from-rose-50 via-white to-amber-50 sm:h-20 sm:w-20">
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
            <Flower2 className="h-7 w-7 text-rose-300" />
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm leading-snug font-semibold wrap-break-word text-stone-900">
              {item.productName}
            </p>
            {item.variantName?.trim() && (
              <p className="text-[11px] wrap-break-word text-stone-500">
                {item.variantName}
              </p>
            )}
            <p className="mt-0.5 text-[10px] text-stone-400">
              SKU:{" "}
              <span className="font-medium text-stone-500">{item.sku}</span>
            </p>

            {item.state !== "available" && (
              <p className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-stone-200 bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-600">
                <AlertCircle className="h-3 w-3" />
                {item.state === "deleted"
                  ? t("itemDeleted")
                  : t("itemUnavailable")}
              </p>
            )}
          </div>

          <div className="shrink-0 text-right">
            <p className="text-sm font-semibold tabular-nums text-stone-900">
              {formatCurrency(item.total)}
            </p>
            <p className="text-[11px] tabular-nums text-stone-400">
              {t("qty", { count: item.quantity })} ×{" "}
              {formatCurrency(item.price)}
            </p>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <li>
      {item.href ? (
        <Link
          href={item.href}
          className="flex gap-3 px-4 py-3.5 transition-colors hover:bg-rose-50/50 sm:gap-4 sm:px-5"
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

function OrderCard({
  order,
  onOpenStatus,
  onDecideCancel,
}: {
  order: OrderView;
  onOpenStatus: (order: OrderView) => void;
  onDecideCancel: (
    order: OrderView,
    decision: "approved" | "rejected",
  ) => void;
}) {
  const t = useTranslations("dashboard.orders");
  const tm = useTranslations("manager.orders");
  const { shipping } = order;
  const payable = Number((order.total + order.invoice.razorpay_fee).toFixed(2));

  /* A request can only be decided while the order is still in a requestable
     status. */
  const requestable = (
    CANCEL_REQUEST_ORDER_STATUSES as readonly OrderStatus[]
  ).includes(order.orderStatus);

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
    <article className="overflow-hidden rounded-2xl border border-rose-100 bg-white/90 backdrop-blur-sm sm:rounded-3xl">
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
          <div className="absolute inset-0 bg-linear-to-r from-white via-white/50 to-transparent" />
        </div>

        {/* pr reserves the picture's width, so no text runs under it. */}
        <div className="relative p-4 pr-[42%] sm:p-5 sm:pr-80">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] text-stone-500">
                <span className="font-semibold text-stone-700">
                  {t("orderId")}:{" "}
                </span>
                <span className="font-mono break-all text-stone-600">
                  {order.orderNumber}
                </span>
              </p>
              <p className="text-[11px] text-stone-500">
                <span className="font-semibold text-stone-700">
                  {t("orderedAt")}:{" "}
                </span>
                {formatDateTime(order.placedAt, { format: "long" })}
              </p>
            </div>
          </div>

          <h2 className="mt-4 text-lg leading-snug font-semibold tracking-tight text-stone-900 sm:text-xl">
            {t("shipTo", { name: shipping.name })}
          </h2>

          <p className="mt-1 flex items-start gap-1.5 text-sm leading-relaxed text-stone-600">
            <MapPin
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400"
              aria-hidden
            />
            <span className="min-w-0 flex-1">{addressText}</span>
          </p>

          {shipping.phone && (
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-stone-600">
              <Phone
                className="h-3.5 w-3.5 shrink-0 text-stone-400"
                aria-hidden
              />
              {shipping.phone}
            </p>
          )}

          <div className="mt-3 space-y-1">
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold tracking-wider text-stone-400 uppercase">
                {t("orderStatus")}:{" "}
              </span>
              <span
                className={`text-xs font-semibold ${ORDER_STATUS_TEXT_STYLES[order.orderStatus]}`}
              >
                {t(`status.${order.orderStatus}`)}
              </span>
              <button
                type="button"
                onClick={() => onOpenStatus(order)}
                aria-label={tm("changeStatus")}
                className="inline-flex cursor-pointer items-center gap-0.5 text-[10px] font-semibold text-rose-600 transition-colors hover:text-rose-700"
              >
                {tm("changeStatus")}
                <ChevronDown className="h-3 w-3" aria-hidden />
              </button>
            </p>
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold tracking-wider text-stone-400 uppercase">
                {t("orderPayment")}:{" "}
              </span>
              <span
                className={`text-xs font-semibold ${
                  order.paymentStatus === "paid"
                    ? ORDER_STATUS_TEXT_STYLES.accepted
                    : "text-stone-700"
                }`}
              >
                {t(`payment.${order.paymentStatus}`)}
              </span>
            </p>
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold tracking-wider text-stone-400 uppercase">
                {t("totalAmount")}:{" "}
              </span>
              <span className="text-xs font-semibold tabular-nums text-stone-700">
                {formatCurrency(payable)}
              </span>
            </p>

            <div className="pt-1.5">
              <OrderInvoiceButton order={order} />
            </div>
          </div>
        </div>
      </div>

      {/* The shopper asked to cancel a started order: one answer closes it. */}
      {order.cancelRequest?.status === "pending" && (
        <div className="border-t border-stone-200 bg-white px-4 py-3 sm:px-5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-600">
            <Clock className="h-3.5 w-3.5" aria-hidden />
            {tm("cancelRequestTitle")}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-stone-600">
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
          <p className="mt-0.5 text-[10px] text-stone-400">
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
              onClick={() => onDecideCancel(order, "approved")}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600"
            >
              {tm("approveCancel")}
            </button>
            <button
              type="button"
              onClick={() => onDecideCancel(order, "rejected")}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-[11px] font-semibold text-stone-600 transition-colors hover:bg-stone-50"
            >
              {tm("rejectCancel")}
            </button>
            </div>
          ) : null}
        </div>
      )}

      <ul className="divide-y divide-stone-100 border-t border-stone-100">
        {order.items.map((item) => (
          <OrderItemRow key={item.id} item={item} />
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
    <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-rose-200 bg-white/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
      <span className="flex h-14 w-14 items-center justify-center rounded-full border border-rose-200/70 bg-rose-50 text-rose-400">
        <Package aria-hidden className="h-6 w-6" strokeWidth={1.5} />
      </span>
      <h3 className="text-base font-semibold text-stone-900">
        {tm("emptyTitle")}
      </h3>
      <p className="max-w-xs text-sm leading-relaxed text-stone-500">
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
      { paymentStatus: order.paymentStatus },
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
    const isPassed =
      !isCurrent && !isSide && passedRunIndex > runIndex;

    return (
      <li key={info.status}>
        <button
          type="button"
          disabled={locked}
          aria-current={isCurrent ? "step" : undefined}
          onClick={() => onPick(order, info.status)}
          className={`relative flex w-full items-stretch overflow-hidden rounded-2xl border text-left transition-colors ${
            isCurrent
              ? "border-rose-300 bg-white ring-2 ring-rose-200"
              : isPassed
                ? "border-rose-200 bg-linear-to-r from-rose-100 via-white to-white"
                : "border-stone-200 bg-white hover:border-rose-200"
          } ${locked ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-3 p-2.5 sm:p-3">
            {hasStep && (
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                  isCurrent
                    ? "bg-rose-500 text-white"
                    : isPassed
                      ? "bg-rose-100 text-rose-600"
                      : "bg-stone-100 text-stone-500"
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
                <span className="text-sm font-semibold text-stone-900">
                  {t(`status.${info.status}`)}
                </span>
                {isCurrent && (
                  <CircleCheck
                    role="img"
                    aria-label={tm("currentStatus")}
                    className="h-5 w-5 shrink-0 text-rose-600"
                  />
                )}
              </span>
              {(hasStep || isSaving || blockedByRule) && (
                <span className="mt-0.5 block text-[10px] text-stone-400">
                  {isSaving
                    ? tm("statusSaving")
                    : blockedByRule
                      ? tm("paidCannotPending")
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
            <div className="pointer-events-none absolute inset-0 bg-linear-to-r from-white via-white/50 to-transparent" />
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
          {tm("statusModalHint")}{" "}
          <span className="font-mono font-semibold text-stone-900">
            {order.orderNumber}
          </span>
        </>
      }
    >
      {error && (
        <p className="mb-3 flex items-start gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      {/* The main run. Slight delay and cancellation are side exits, shown below. */}
      <ol className="space-y-2">
        {ORDER_STATUSES.filter(
          (info) => !SIDE_STATUSES.includes(info.status),
        ).map(renderRow)}
      </ol>

      <div className="mt-4 border-t border-stone-100 pt-3">
        <p className="mb-2 px-1 text-[11px] font-semibold tracking-wider text-stone-400 uppercase">
          {tm("extraSectionTitle")}
        </p>
        <ol className="space-y-2">
          {ORDER_STATUSES.filter((info) =>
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

  const [statusOrder, setStatusOrder] = useState<OrderView | null>(null);
  const [savingStatus, setSavingStatus] = useState<OrderStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [decisionOrder, setDecisionOrder] = useState<OrderView | null>(null);
  const [decision, setDecision] = useState<"approved" | "rejected" | null>(
    null,
  );
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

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
      setStatusError(getApiErrorMessage(err, tm("statusChangeFailed")));
    } finally {
      setSavingStatus(null);
    }
  }

  /* Approving cancels the order in the same call, so the card takes both the
     new order status and the answered request from the answer. */
  async function answerCancelRequest(
    order: OrderView,
    answer: "approved" | "rejected",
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
      }>(`/api/manager/orders/${order.id}/cancel-request`, {
        decision: answer,
      });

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

      setDecisionOrder(null);
      setDecision(null);
    } catch (err) {
      setDecisionOrder(null);
      setDecision(null);
      setDecisionError(getApiErrorMessage(err, tm("decisionFailed")));
    } finally {
      setDeciding(false);
    }
  }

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

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <SectionEyebrow>{tm("eyebrow")}</SectionEyebrow>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl md:text-4xl">
              {tm("title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 sm:text-base">
              {tm("subtitle")}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200/70 bg-white/70 px-3.5 py-2 text-xs font-semibold text-rose-600 backdrop-blur-sm transition-colors hover:border-rose-300 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden
            />
            {tm("refresh")}
          </button>
        </div>

        <SectionDivider className="my-6" size={11} />

        {decisionError && (
          <p className="mb-4 flex items-start gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {decisionError}
          </p>
        )}

        {loading ? (
          <CustomLoader fullScreen={false} label={tm("loading")} />
        ) : error ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-rose-200/70 bg-white/85 px-6 py-12 text-center backdrop-blur-sm sm:rounded-3xl">
            <AlertCircle className="h-6 w-6 text-rose-400" aria-hidden />
            <p className="mt-3 text-sm text-stone-600">{error}</p>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-200/70 bg-white px-4 py-2 text-xs font-semibold text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50"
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
                onOpenStatus={(picked) => {
                  setStatusError(null);
                  setStatusOrder(picked);
                }}
                onDecideCancel={(picked, answer) => {
                  setDecisionError(null);
                  setDecision(answer);
                  setDecisionOrder(picked);
                }}
              />
            ))}
          </div>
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
              void answerCancelRequest(decisionOrder, decision);
            }
          }}
          onClose={() => {
            if (deciding) return;
            setDecisionOrder(null);
            setDecision(null);
          }}
        />
      </div>
    </PageWrapper>
  );
}

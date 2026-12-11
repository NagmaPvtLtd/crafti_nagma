"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import axios from "axios";
import {
  AlertCircle,
  Clock,
  Download,
  Flower2,
  Info,
  MapPin,
  Package,
  Phone,
  ShoppingBag,
  X,
} from "lucide-react";

import ConfirmDialog from "../../utils/ConfirmDialog";
import CustomLoader from "../../CustomLoader";
import PageWrapper from "../../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import { formatCurrency } from "../../../../utils/Formator/formatCurrency.util";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import type {
  OrderCancelRequestView,
  OrderItemView,
  OrderStatus,
  OrdersResponse,
  OrderView,
} from "../../../../types/Order/Order.types";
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

  /* A live piece opens its product page with this version already selected;
     a deleted or switched-off one stays plain text. */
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

  const request = order.cancelRequest;
  /* Pending is cancelled on the spot. A started order needs the studio's yes.
     An order that already carries a request is never cancelled straight here,
     so the two paths cannot fight over the same order. */
  const canCancelNow =
    order.orderStatus === "pending" && request === null;
  const canAskCancel =
    (CANCEL_REQUEST_ORDER_STATUSES as readonly OrderStatus[]).includes(
      order.orderStatus,
    ) &&
    request === null;

  /* After a pending order is cancelled the card updates from the answer, so the
     list keeps its place. */
  async function handleCancel() {
    setCancelling(true);
    setCancelError(null);

    try {
      await axios.post(`/api/user/orders/${order.id}/cancel`);
      onChange(order.id, { orderStatus: "cancelled" });
      setConfirmOpen(false);
    } catch (err) {
      /* Close the dialog first, so the message on the card stays readable. */
      setConfirmOpen(false);
      setCancelError(getApiErrorMessage(err, t("cancelFailed")));
    } finally {
      setCancelling(false);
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
    <article className="overflow-hidden rounded-2xl border border-rose-100 bg-white/90 backdrop-blur-sm sm:rounded-3xl">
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
          <div className="absolute inset-0 bg-linear-to-r from-white via-white/50 to-transparent" />
        </div>

        {/* pr reserves the picture's width, so no text runs under it. */}
        <div className="relative p-4 pr-[42%] sm:p-5 sm:pr-80">
          {/* Order ID, ordered-at — one line on desktop. */}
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

          {/* Ship to — the name reads large, then the rest of the address. */}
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

          {/* Status, payment and total, under the address. An unpaid accepted
            order shows Pay Now; after payment it shows Download Invoice,
            enabled only when an invoice exists. */}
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
            </p>
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold tracking-wider text-stone-400 uppercase">
                {t("orderPayment")}:{" "}
              </span>
              <span className="text-xs font-semibold text-stone-700">
                {t(`payment.${order.paymentStatus}`)}
              </span>
            </p>
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold tracking-wider text-stone-400 uppercase">
                {t("totalAmount")}:{" "}
              </span>
              <span className="text-xs font-semibold tabular-nums text-stone-700">
                {formatCurrency(order.total)}
              </span>
            </p>

            {/* Pay Now only while the order is accepted and unpaid. */}
            {order.paymentStatus !== "paid" ? (
              order.orderStatus === "accepted" && (
                /* TODO(payments): no payment gateway is wired yet. Wire the
                 button to the gateway, then refresh the orders list so this
                 flips to Download Invoice on its own. */
                <button
                  type="button"
                  disabled
                  title={t("paySoon")}
                  aria-label={t("paySoon")}
                  className="mt-1.5 inline-flex cursor-not-allowed items-center gap-1.5 rounded-full bg-green-600 px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-sm shadow-green-600/25 opacity-60"
                >
                  {t("payNow")}
                </button>
              )
            ) : (
              /* TODO (invoice): enable this only when the order has an invoice.
               There is no invoices table or download API yet (see
               src/assets/TODO/Brainstorming/smart-invoice-storage-saving-idea.md),
               so OrderView has no invoice flag today. When the schema lands,
               add `hasInvoice: boolean` to OrderView (src/types/Order/Order.types.ts),
               fill it in src/utils/Order/orders.util.ts from the invoices row,
               and use it here: disabled={!order.hasInvoice}. */
              <button
                type="button"
                disabled
                title={t("downloadSoon")}
                aria-label={t("downloadSoon")}
                className="mt-1.5 inline-flex cursor-not-allowed items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-[11px] font-semibold text-stone-400 opacity-70"
              >
                <Download className="h-3.5 w-3.5" aria-hidden />
                {t("downloadInvoice")}
              </button>
            )}

            {/* A pending order is cancelled on the spot. Once the studio has
                it, the shopper can only ask — and a refusal ends the matter.
                Both share one row, so later actions can join it. */}
            {(canCancelNow || (canAskCancel && !request)) && (
              <div className="mt-4  flex flex-wrap items-center justify-start gap-2">
                {canCancelNow && (
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    disabled={cancelling}
                    className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-full border border-red-200 bg-white px-3.5 py-1.5 text-[11px] font-semibold text-red-600 transition-colors hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                    {cancelling ? t("cancelling") : t("cancelOrder")}
                  </button>
                )}

                {canAskCancel && !request && (
                  <button
                    type="button"
                    onClick={() => setRequestOpen(true)}
                    disabled={requesting}
                    className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-full border border-red-200 bg-white px-3.5 py-1.5 text-[11px] font-semibold text-red-600 transition-colors hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                    {requesting ? t("requestSending") : t("requestCancel")}
                  </button>
                )}
              </div>
            )}

            {request?.status === "pending" && (
              <p className="mt-1.5 inline-flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-700">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                {t("requestPending")}
              </p>
            )}

            {request?.status === "rejected" && (
              <p className="mt-1.5 inline-flex items-start gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-[11px] font-semibold text-stone-600">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                {t("requestRejected")}
              </p>
            )}

            {cancelError && (
              <p className="mt-1.5 text-[11px] text-red-600">{cancelError}</p>
            )}
          </div>
        </div>
      </div>

      {/* The pieces, exactly as they were bought. */}
      <ul className="divide-y divide-stone-100 border-t border-stone-100">
        {order.items.map((item) => (
          <OrderItemRow key={item.id} item={item} />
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

      {/* The ask for a started order, with a place to say why. */}
      <ConfirmDialog
        open={requestOpen}
        title={t("requestTitle")}
        description={
          <>
            <p>{t("requestBody")}</p>
            <label className="mt-3 block">
              <span className="mb-1 block font-semibold text-stone-600">
                {t("requestReason")}
              </span>
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                maxLength={500}
                placeholder={t("requestReasonPlaceholder")}
                className="w-full resize-none rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-800 outline-none focus:border-rose-300 focus-visible:ring-2 focus-visible:ring-rose-200"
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
    <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-rose-200 bg-white/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
      <span className="flex h-14 w-14 items-center justify-center rounded-full border border-rose-200/70 bg-rose-50 text-rose-400">
        <Package aria-hidden className="h-6 w-6" strokeWidth={1.5} />
      </span>
      <h3 className="text-base font-semibold text-stone-900">
        {t("emptyTitle")}
      </h3>
      <p className="max-w-xs text-sm leading-relaxed text-stone-500">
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
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl md:text-4xl">
              {t("title")}
            </h1>
          </div>

          <Link
            href="/collections"
            className="inline-flex items-center gap-2 rounded-full border border-rose-200/70 bg-white/70 px-3.5 py-2 text-xs font-semibold text-rose-600 backdrop-blur-sm transition-colors hover:border-rose-300 hover:bg-rose-50"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            {t("browse")}
          </Link>
        </div>

        <SectionDivider className="my-6" size={11} />

        {loading ? (
          <CustomLoader fullScreen={false} label={t("loading")} />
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

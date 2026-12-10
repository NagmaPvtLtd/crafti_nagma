"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import axios from "axios";
import {
  AlertCircle,
  Download,
  Flower2,
  MapPin,
  Package,
  Phone,
  ShoppingBag,
} from "lucide-react";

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

/* ------------------------------------------------------------------ */
/*  Status styling                                                     */
/* ------------------------------------------------------------------ */

/* Status is plain coloured text next to its label — no chip, no icon. */
const STATUS_TEXT_STYLES: Record<OrderStatus, string> = {
  pending: "text-amber-600",
  accepted: "text-sky-600",
  crafting_in_progress: "text-rose-600",
  slight_delay: "text-orange-600",
  almost_done: "text-violet-600",
  shipped: "text-sky-600",
  delivered: "text-green-600",
  cancelled: "text-stone-500",
};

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
        <div className="flex gap-3 px-4 py-3.5 sm:gap-4 sm:px-5">
          {body}
        </div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ */
/*  One order card                                                     */
/* ------------------------------------------------------------------ */

function OrderCard({ order }: { order: OrderView }) {
  const t = useTranslations("dashboard.orders");
  const { shipping } = order;

  const addressLines = [
    shipping.addressLine1,
    shipping.addressLine2,
    shipping.landmark,
    [shipping.city, shipping.state, shipping.postalCode]
      .filter(Boolean)
      .join(", "),
    shipping.country,
  ].filter((line) => line && line.trim() !== "");

  return (
    <article className="overflow-hidden rounded-2xl border border-rose-100 bg-white/90 backdrop-blur-sm sm:rounded-3xl">
      <div className="p-4 sm:p-5">
        {/* Order ID, ordered-at and the actions, one line on desktop. */}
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

          <div className="flex flex-wrap items-center gap-2">
            {/* Payments are not wired yet: a pending order shows the button
                disabled, so it reads as "this is where you pay" without
                promising an action that does nothing. */}
            <button
              type="button"
              disabled={order.paymentStatus === "pending"}
              className="inline-flex items-center gap-1.5 rounded-full bg-green-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm shadow-green-600/25 transition-colors hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {t("payAmount", { amount: formatCurrency(order.total) })}
            </button>
            <button
              type="button"
              disabled
              title={t("downloadSoon")}
              aria-label={t("downloadSoon")}
              className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-stone-400 opacity-70"
            >
              <Download className="h-3.5 w-3.5" aria-hidden />
              {t("invoice")}
            </button>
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
          <span>{addressLines.join(", ")}</span>
        </p>

        {shipping.phone && (
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-stone-700">
            <Phone
              className="h-3.5 w-3.5 shrink-0 text-stone-400"
              aria-hidden
            />
            {shipping.phone}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold tracking-wider text-stone-400 uppercase">
            {t("orderStatus")}:
          </span>
          <span
            className={`text-xs font-semibold ${STATUS_TEXT_STYLES[order.orderStatus]}`}
          >
            {t(`status.${order.orderStatus}`)}
          </span>
        </div>
      </div>

      {/* The pieces, exactly as they were bought. */}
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
              <OrderCard key={order.id} order={order} />
            ))}
          </div>
        )}
      </div>
    </PageWrapper>
  );
}

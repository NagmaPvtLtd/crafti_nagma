"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import axios from "axios";
import { useTranslations } from "next-intl";
import {
  AlertCircle,
  ArrowRight,
  Flower2,
  Loader2,
  Minus,
  PackageCheck,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import toast from "react-hot-toast";

import CustomLoader from "../CustomLoader";
import CheckoutProfileModal from "./CheckoutProfileModal";
import ConfirmAddressModal from "./ConfirmAddressModal";
import ErrorState from "../utils/ErrorState";
import OrderPersonalization from "../utils/OrderPersonalization";
import PageWrapper from "../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../utils/SectionDiv";
import getApiErrorMessage from "../../../utils/Auth/Auth.axiosErrorHelper.util";
import { formatCurrency } from "../../../utils/Formator/formatCurrency.util";
import {
  BULK_AVAILABILITY_NOTICE,
  needsAvailabilityNotice,
} from "../../../utils/Cart/cartNotice.util";
import { MAX_CART_QUANTITY } from "../../../utils/Cart/cartLimit.util";
import type {
  CartItemView,
  CartResponse,
  CartSummary,
} from "../../../types/Cart.types";
import type {
  PlaceOrderResponse,
  ProfileIncompleteResponse,
  RazorpayFeeResponse,
} from "../../../types/Order/Order.types";
import type { ProfileResponse } from "../../../types/User/ProfileClient.types";
import {
  missingCheckoutProfileFields,
  type CheckoutProfileField,
} from "../../../utils/Profile/profileCheckout.util";
import { Link } from "../../../i18n/routing";

/* -------------------------------------------------------------------------- */
/*  /cart — login-first, so the proxy guarantees a signed-in user here        */
/* -------------------------------------------------------------------------- */

/** What the panel shows once the cart has become an order. */
const emptySummary: CartSummary = { itemCount: 0, quantity: 0, subtotal: 0 };

export default function CartClient() {
  const t = useTranslations("cart");
  const [cart, setCart] = useState<CartResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyVariantId, setBusyVariantId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [placing, setPlacing] = useState(false);
  /** Order number just placed — shows the thank-you card instead of the empty cart. */
  const [placedOrder, setPlacedOrder] = useState<string | null>(null);
  /* Set when the order API reports a missing profile: the modal asks only for
     the fields in `missing`, then the order is retried. */
  const [profileGate, setProfileGate] = useState<{
    missing: CheckoutProfileField[];
    profile: ProfileResponse;
  } | null>(null);
  /* Set when the saved profile already carries a complete checkout address:
     the confirmation popup reads it back, and only "Yes, it is correct"
     places the order. */
  const [confirmAddress, setConfirmAddress] = useState<ProfileResponse | null>(
    null,
  );
  /** Gateway fee for the summary, from `/api/user/checkout/razorpay-fee`, kept
   *  with the pre-fee total it belongs to so a stale quote is never shown. */
  const [feeQuote, setFeeQuote] = useState<{
    totalBeforeFee: number;
    fee: number;
  } | null>(null);
  /* Coupons are not live yet: the code box only answers with a notice. */
  const [couponOpen, setCouponOpen] = useState(false);
  const [couponCode, setCouponCode] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await axios.get<CartResponse>("/api/user/cart");
      setCart(res.data);
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t("loadError")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    let cancelled = false;

    async function loadCart() {
      try {
        const res = await axios.get<CartResponse>("/api/user/cart");
        if (cancelled) return;
        setCart(res.data);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(getApiErrorMessage(err, t("loadError")));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadCart();
    return () => {
      cancelled = true;
    };
  }, [t]);

  function retry() {
    setLoading(true);
    setError(null);
    void load();
  }

  /** Every mutation returns the whole cart, so one setter keeps it in sync. */
  async function mutate(
    variantId: string,
    work: () => Promise<CartResponse>,
    fallback: string,
  ): Promise<void> {
    setBusyVariantId(variantId);

    try {
      const next = await work();
      setCart(next);
      window.dispatchEvent(new CustomEvent("cart:updated"));
    } catch (err) {
      toast.error(getApiErrorMessage(err, fallback));
    } finally {
      setBusyVariantId(null);
    }
  }

  async function updateQuantity(item: CartItemView, quantity: number) {
    /* Only the variant's own order limits bound a line — stock never does, and
       the shared cart ceiling applies when the maker set no maximum. */
    const minimum = item.minOrderQty ?? 1;
    const maximum = Math.min(
      item.maxOrderQty ?? MAX_CART_QUANTITY,
      MAX_CART_QUANTITY,
    );
    const next = Math.min(Math.max(quantity, minimum), maximum);
    if (next === item.quantity) return;

    await mutate(
      item.variantId,
      async () => {
        const res = await axios.patch<CartResponse>(
          `/api/user/cart/items/${encodeURIComponent(item.variantId)}`,
          { quantity: next },
        );
        return res.data;
      },
      t("updateError"),
    );
  }

  async function removeItem(item: CartItemView) {
    await mutate(
      item.variantId,
      async () => {
        const res = await axios.delete<CartResponse>(
          `/api/user/cart/items/${encodeURIComponent(item.variantId)}`,
        );
        return res.data;
      },
      t("removeError"),
    );
  }

  async function clearCart() {
    setClearing(true);

    try {
      const res = await axios.delete<CartResponse>("/api/user/cart");
      setCart(res.data);
      window.dispatchEvent(new CustomEvent("cart:updated"));
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("clearError")));
    } finally {
      setClearing(false);
    }
  }

  /**
   * Places the whole cart as one order. A missing profile is not an error the
   * shopper has to solve elsewhere: the API names the empty fields, this opens
   * the checkout modal, and the save retries the same call.
   */
  async function submitOrder() {
    if (placing) return;
    setPlacing(true);

    try {
      const { data } = await axios.post<PlaceOrderResponse>("/api/user/orders");

      setCart({ ok: true, items: [], summary: emptySummary });
      setPlacedOrder(data.orderNumber);
      window.dispatchEvent(new CustomEvent("cart:updated"));
      toast.success(t("orderPlaced", { number: data.orderNumber }));
    } catch (err) {
      const payload = axios.isAxiosError(err)
        ? (err.response?.data as Partial<ProfileIncompleteResponse> | undefined)
        : undefined;

      if (payload?.code === "PROFILE_INCOMPLETE") {
        try {
          const { data } =
            await axios.get<ProfileResponse>("/api/auth/profile");
          setProfileGate({ missing: payload.missing ?? [], profile: data });
        } catch (profileErr) {
          toast.error(getApiErrorMessage(profileErr, t("orderFailed")));
        }
        return;
      }

      toast.error(getApiErrorMessage(err, t("orderFailed")));
    } finally {
      setPlacing(false);
    }
  }

  /**
   * The place-order entry point. The saved profile is checked first: while a
   * checkout field is empty the order API's `PROFILE_INCOMPLETE` gate opens
   * the fill-in modal; once the address is complete, the confirmation popup
   * reads it back and only "Yes, it is correct" calls the order API.
   */
  async function placeOrder() {
    if (placing || confirmAddress) return;
    setPlacing(true);

    try {
      const { data } = await axios.get<ProfileResponse>("/api/auth/profile");

      if (missingCheckoutProfileFields(data).length > 0) {
        await submitOrder();
        return;
      }

      setConfirmAddress(data);
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("checkout.profileLoadFailed")));
    } finally {
      setPlacing(false);
    }
  }

  const items = cart?.items ?? [];
  const summary = cart?.summary ?? { itemCount: 0, quantity: 0, subtotal: 0 };

  /* The order charges delivery once, at the highest variant rate among the
     buyable lines — unavailable lines are excluded from the subtotal too. */
  const deliveryCharges = Number(
    Math.max(
      0,
      ...items
        .filter((item) => item.available)
        .map((item) => item.deliveryCharges),
    ).toFixed(2),
  );
  const goodsTotal = Number((summary.subtotal + deliveryCharges).toFixed(2));

  /* The summary fee is display-only. Placing the order recalculates it on the
     server from the order lines. The fee base is goods + delivery, before the
     fee itself is added. */
  useEffect(() => {
    if (goodsTotal <= 0) return;

    let cancelled = false;

    const load = async () => {
      try {
        const { data } = await axios.post<RazorpayFeeResponse>(
          "/api/user/checkout/razorpay-fee",
          { totalBeforeFee: goodsTotal },
        );
        if (!cancelled) {
          setFeeQuote({ totalBeforeFee: goodsTotal, fee: data.razorpay_fee });
        }
      } catch {
        /* The summary still adds up without the fee; it just shows 0. */
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [goodsTotal]);

  const razorpayFee =
    feeQuote && feeQuote.totalBeforeFee === goodsTotal ? feeQuote.fee : 0;
  const grandTotal = Number((goodsTotal + razorpayFee).toFixed(2));
  /** A line large enough that Crafti Nagma has to confirm it can be made. */
  const availabilityNotice = needsAvailabilityNotice(items);

  return (
    <PageWrapper variant="form">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="min-w-0">
          <SectionEyebrow>{t("eyebrow")}</SectionEyebrow>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
            {t("yourCart")}
          </h1>
        </div>

        <SectionDivider className="my-6" size={11} />

        {loading ? (
          <CustomLoader fullScreen={false} label={t("loadingCart")} />
        ) : error ? (
          <ErrorState
            title={t("unavailableTitle")}
            message={error}
            onRetry={retry}
          />
        ) : placedOrder ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-emerald-200/70 dark:border-emerald-500/30 bg-white/85 dark:bg-stone-900/85 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <PackageCheck className="h-5 w-5" />
            </div>
            <p className="mt-3 max-w-md text-base font-medium text-stone-800 dark:text-stone-100 sm:text-lg">
              {t("orderThanks")}
            </p>
            <Link
              href="/dashboard/orders"
              className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600"
            >
              {t("seeMyOrders")}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
              <ShoppingBag className="h-5 w-5" />
            </div>
            <h2 className="mt-3 text-base font-semibold text-stone-900 dark:text-stone-100">
              {t("emptyTitle")}
            </h2>
            <p className="mt-1 max-w-sm text-sm text-stone-600 dark:text-stone-300">
              {t("emptyBody")}
            </p>
            <Link
              href="/collections"
              className="mt-4 inline-flex items-center gap-1 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-600"
            >
              {t("browseCollections")}
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
            <ul className="divide-y divide-stone-100 dark:divide-stone-800 overflow-hidden rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white/85 dark:bg-stone-900/85 backdrop-blur-sm sm:rounded-3xl">
              {items.map((item) => (
                <CartRow
                  key={item.variantId}
                  item={item}
                  busy={busyVariantId === item.variantId}
                  onQuantity={(quantity) => void updateQuantity(item, quantity)}
                  onRemove={() => void removeItem(item)}
                />
              ))}
            </ul>

            <aside className="rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white/90 dark:bg-stone-900/90 p-5 backdrop-blur-sm sm:rounded-3xl lg:sticky lg:top-20">
              <h2 className="text-lg font-semibold tracking-tight text-stone-900 dark:text-stone-100">
                {t("orderSummary")}
              </h2>

              {availabilityNotice && (
                <p className="mt-3 flex items-start gap-1.5 rounded-xl border border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                  <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>{BULK_AVAILABILITY_NOTICE}</span>
                </p>
              )}

              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-stone-500 dark:text-stone-400">{t("items")}</dt>
                  <dd className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                    {summary.itemCount}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-stone-500 dark:text-stone-400">{t("quantity")}</dt>
                  <dd className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                    {summary.quantity}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-stone-100 dark:border-stone-800 pt-2.5">
                  <dt className="text-stone-500 dark:text-stone-400">{t("subtotal")}</dt>
                  <dd className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                    {formatCurrency(summary.subtotal)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-stone-500 dark:text-stone-400">{t("deliveryCharges")}</dt>
                  <dd className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                    {formatCurrency(deliveryCharges)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-stone-500 dark:text-stone-400">{t("razorpayFee")}</dt>
                  <dd className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                    {formatCurrency(razorpayFee, {
                      maximumFractionDigits: 2,
                      minimumFractionDigits: 2,
                    })}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-stone-100 dark:border-stone-800 pt-2.5">
                  <dt className="font-semibold text-stone-700 dark:text-stone-200">
                    {t("grandTotal")}
                  </dt>
                  <dd className="text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                    {formatCurrency(grandTotal, {
                      maximumFractionDigits: 2,
                      minimumFractionDigits: 2,
                    })}
                  </dd>
                </div>
              </dl>

              <div className="mt-2.5">
                <button
                  type="button"
                  onClick={() => setCouponOpen((open) => !open)}
                  className="cursor-pointer text-[11px] font-semibold"
                >
                  <span className="text-stone-500 dark:text-stone-400">{t("couponHave")}</span>{" "}
                  <span className="text-rose-600 dark:text-rose-400">{t("couponApply")}</span>
                </button>

                {couponOpen && (
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="text"
                      value={couponCode}
                      onChange={(event) => setCouponCode(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          toast(t("couponComingSoon"));
                        }
                      }}
                      placeholder={t("couponPlaceholder")}
                      className="min-w-0 flex-1 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2 text-xs text-stone-800 dark:text-stone-100 outline-none focus:border-rose-300 dark:focus:border-rose-500/40 focus-visible:ring-2 focus-visible:ring-rose-200 dark:focus-visible:ring-rose-500/30"
                    />
                    <button
                      type="button"
                      onClick={() => toast(t("couponComingSoon"))}
                      className="shrink-0 cursor-pointer rounded-xl bg-rose-500 px-3 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600"
                    >
                      {t("couponApply")}
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void placeOrder()}
                disabled={placing || summary.itemCount === 0}
                className="mt-4 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-rose-500 px-3 py-2.5 text-sm font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {placing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PackageCheck className="h-4 w-4" />
                )}
                {placing ? t("placingOrder") : t("placeOrder")}
              </button>

              <Link
                href="/collections"
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2.5 text-sm font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
              >
                {t("continueShopping")}
                <ArrowRight className="h-4 w-4" />
              </Link>

              <button
                type="button"
                onClick={() => void clearCart()}
                disabled={clearing}
                className="mt-2 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {clearing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                {t("clearCart")}
              </button>
            </aside>
          </div>
        )}
      </div>

      {profileGate && (
        <CheckoutProfileModal
          missing={profileGate.missing}
          profile={profileGate.profile}
          onClose={() => setProfileGate(null)}
          onComplete={() => {
            setProfileGate(null);
            void placeOrder();
          }}
        />
      )}

      {confirmAddress && (
        <ConfirmAddressModal
          profile={confirmAddress}
          onClose={() => setConfirmAddress(null)}
          onConfirm={() => {
            setConfirmAddress(null);
            void submitOrder();
          }}
        />
      )}
    </PageWrapper>
  );
}

/* -------------------------------------------------------------------------- */
/*  One cart line                                                             */
/* -------------------------------------------------------------------------- */

function CartRow({
  item,
  busy,
  onQuantity,
  onRemove,
}: {
  item: CartItemView;
  busy: boolean;
  onQuantity: (quantity: number) => void;
  onRemove: () => void;
}) {
  const compareAt = item.compareAtPrice;
  const discount =
    compareAt !== null && compareAt > item.price
      ? Math.round((1 - item.price / compareAt) * 100)
      : null;
  const cartT = useTranslations("cart");
  const reason = item.available
    ? null
    : item.status === "inactive"
      ? cartT("noLongerAvailable")
      : cartT("outOfStock");

  return (
    <li
      className={`flex gap-3 p-3.5 sm:gap-4 sm:p-4 ${
        item.available ? "" : "opacity-60"
      }`}
    >
      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-stone-100 dark:border-stone-800 bg-linear-to-br from-rose-50 dark:from-rose-500/10 via-white dark:via-stone-950 to-amber-50 dark:to-amber-500/10 sm:h-24 sm:w-24">
        {item.imageUrl ? (
          <Image
            src={item.imageUrl}
            alt={item.name}
            fill
            sizes="96px"
            loading={"eager"}
            className="object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Flower2 className="h-7 w-7 text-rose-300" />
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <Link
              href={item.href}
              className="text-sm leading-snug font-semibold wrap-break-word text-stone-900 dark:text-stone-100 transition-colors hover:text-rose-600 dark:hover:text-rose-400"
            >
              {item.name}
            </Link>
            {item.name !== item.productName && (
              <p className="text-[11px] wrap-break-word text-stone-500 dark:text-stone-400">
                {item.productName}
              </p>
            )}
            <p className="mt-0.5 text-[10px] text-stone-400 dark:text-stone-500">
              {cartT("productId")}:{" "}
              <span className="font-medium text-stone-500 dark:text-stone-400">{item.sku}</span>
            </p>

            {reason && (
              <p className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 px-2 py-0.5 text-[10px] font-semibold text-stone-600 dark:text-stone-300">
                <AlertCircle className="h-3 w-3" />
                {cartT("reasonNote", { reason })}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onRemove}
            disabled={busy}
            aria-label={cartT("removeItem", { name: item.name })}
            title={cartT("remove")}
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-500 dark:text-stone-400 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <X className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100">
              {formatCurrency(item.price)}
            </p>
            {compareAt !== null && discount !== null && (
              <p className="text-[11px] text-stone-400 dark:text-stone-500">
                <span className="line-through tabular-nums">
                  {formatCurrency(compareAt)}
                </span>{" "}
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {cartT("savePercent", { percent: discount })}
                </span>
              </p>
            )}
          </div>

          <div className="inline-flex items-center rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900">
            <button
              type="button"
              onClick={() => onQuantity(item.quantity - 1)}
              disabled={
                busy ||
                !item.available ||
                item.quantity <= (item.minOrderQty ?? 1)
              }
              aria-label={cartT("decreaseQuantity")}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-l-xl text-stone-600 dark:text-stone-300 transition-colors hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="inline-flex h-8 w-8 items-center justify-center border-x border-stone-100 dark:border-stone-800 text-xs font-semibold tabular-nums text-stone-900 dark:text-stone-100">
              {item.quantity}
            </span>
            <button
              type="button"
              onClick={() => onQuantity(item.quantity + 1)}
              disabled={
                busy ||
                !item.available ||
                item.quantity >=
                  Math.min(
                    item.maxOrderQty ?? MAX_CART_QUANTITY,
                    MAX_CART_QUANTITY,
                  )
              }
              aria-label={cartT("increaseQuantity")}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-r-xl text-stone-600 dark:text-stone-300 transition-colors hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          <div className="text-right">
            <p className="text-[10px] text-stone-400 dark:text-stone-500">{cartT("lineTotal")}</p>
            <p
              className={`text-sm font-semibold tabular-nums ${
                item.available
                  ? "text-stone-900 dark:text-stone-100"
                  : "text-stone-400 dark:text-stone-500 line-through"
              }`}
            >
              {formatCurrency(item.lineTotal)}
            </p>
          </div>
        </div>

        {item.personalizationData && (
          <OrderPersonalization data={item.personalizationData} />
        )}
      </div>
    </li>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import axios from "axios";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Flower2,
  Heart,
  Loader2,
  ShoppingBag,
  X,
} from "lucide-react";
import toast from "react-hot-toast";

import CustomLoader from "../../CustomLoader";
import PageWrapper from "../../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import { formatCurrency } from "../../../../utils/Formator/formatCurrency.util";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import {
  removeFromWishlist,
  setWishlistIds,
} from "../../../../utils/Wishlist/wishlistStore";
import type {
  WishlistItemView,
  WishlistResponse,
} from "../../../../types/Wishlist.types";

/** The move answer, plus the one extra flag the route adds when it added nothing. */
type MoveToCartResponse = WishlistResponse & { alreadyInCart?: boolean };

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/**
 * Drops one row locally so a removal paints before the server answers.
 *
 * The summary and the id list are rebuilt from the remaining rows, never
 * patched by hand, so the optimistic state keeps the same invariants as the
 * server's own payload.
 */
function withoutItem(
  current: WishlistResponse,
  variantId: string,
): WishlistResponse {
  const items = current.items.filter((item) => item.variantId !== variantId);
  const availableCount = items.filter(
    (item) => item.availability === "available",
  ).length;

  return {
    ...current,
    items,
    summary: {
      itemCount: items.length,
      availableCount,
      unavailableCount: items.length - availableCount,
    },
    variantIds: current.variantIds.filter((id) => id !== variantId),
  };
}

function discountOf(item: WishlistItemView): number {
  return item.compareAtPrice !== null && item.compareAtPrice > item.price
    ? Math.round(
        ((item.compareAtPrice - item.price) / item.compareAtPrice) * 100,
      )
    : 0;
}

/** `Red / M` when the studio defined options, else the variant's own name, else SKU. */
function variantLabel(item: WishlistItemView): string {
  return item.optionLabel || item.variantName?.trim() || item.sku;
}

/* ------------------------------------------------------------------ */
/*  Main                                                               */
/* ------------------------------------------------------------------ */

export default function WishlistClient() {
  const t = useTranslations("dashboard.wishlist");
  const router = useRouter();

  const [payload, setPayload] = useState<WishlistResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noticeOpen, setNoticeOpen] = useState(false);

  /* One GET on mount. The store is seeded from the same payload, so the heart
     on any card the shopper opens next already knows what is saved. */
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const { data } =
          await axios.get<WishlistResponse>("/api/user/wishlist");
        if (cancelled) return;
        setPayload(data);
        setWishlistIds(data.variantIds);
      } catch (err) {
        if (cancelled) return;

        const status = axios.isAxiosError(err) ? err.response?.status : null;
        if (status === 401) {
          router.push(
            `/login?callbackUrl=${encodeURIComponent("/dashboard/wishlist")}`,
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
  }, [router, t]);

  /**
   * Removes one saved version.
   *
   * Goes through the store on purpose: it empties every heart in this tab and
   * tells the other tabs to refetch, while this page keeps its own copy of the
   * whole list. A `404 NOT_SAVED` means another tab already removed it, so the
   * optimistic removal stands; any other failure puts the row back.
   */
  async function removeItem(item: WishlistItemView) {
    if (!payload || busyId) return;

    const before = payload;
    setBusyId(item.variantId);
    setPayload(withoutItem(before, item.variantId));

    const result = await removeFromWishlist(item.variantId);

    if (result.ok) {
      setPayload(result.payload);
      toast.success(t("removed"));
    } else if (result.status === 404 && result.code === "NOT_SAVED") {
      /* Already gone - the optimistic removal was right. */
      toast.success(t("removed"));
    } else if (result.status === 401) {
      router.push(
        `/login?callbackUrl=${encodeURIComponent("/dashboard/wishlist")}`,
      );
    } else {
      setPayload(before);
      toast.error(getApiErrorMessage(result.error));
    }

    setBusyId(null);
  }

  /**
   * Moves one saved version into the cart.
   *
   * The row stays saved on purpose - moving a piece to the cart is not the same
   * as giving up on it - so only the server's payload (and a fresh cart badge)
   * change. `cart:updated` is what the navbar listens for.
   *
   * `alreadyInCart` is a stale tab, not a failure: the refreshed payload shows the
   * truth (the card moves to its "in your cart" state) and the toast says so
   * instead of claiming a move that changed nothing.
   */
  async function moveToCart(item: WishlistItemView) {
    if (busyId) return;

    setBusyId(item.variantId);

    try {
      const { data } = await axios.post<MoveToCartResponse>(
        `/api/user/wishlist/${encodeURIComponent(item.variantId)}/move-to-cart`,
      );
      setPayload({
        ok: data.ok,
        items: data.items,
        summary: data.summary,
        variantIds: data.variantIds,
      });
      setWishlistIds(data.variantIds);
      window.dispatchEvent(new CustomEvent("cart:updated"));
      toast.success(
        data.alreadyInCart
          ? t("alreadyInCart", { name: item.productName })
          : t("moved", { name: item.productName }),
      );
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : null;

      if (status === 401) {
        router.push(
          `/login?callbackUrl=${encodeURIComponent("/dashboard/wishlist")}`,
        );
        return;
      }

      toast.error(getApiErrorMessage(err, t("moveFailed")));
    } finally {
      setBusyId(null);
    }
  }

  const items = payload?.items ?? [];
  const available = items.filter((item) => item.availability === "available");
  const unavailable = items.filter((item) => item.availability !== "available");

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
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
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
            <p className="mt-3 text-sm text-stone-600 dark:text-stone-300">{error}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
            >
              {t("tryAgain")}
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Unavailable rows live here, not in the grid: they keep their
                name so the shopper knows exactly what to let go of. */}
            {unavailable.length > 0 && (
              <div className="rounded-2xl border border-amber-200/70 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 px-4 py-3">
                <button
                  type="button"
                  onClick={() => setNoticeOpen((open) => !open)}
                  aria-expanded={noticeOpen}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 text-left"
                >
                  <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="truncate">
                      {t("unavailableBanner")}
                    </span>
                  </span>
                  <ChevronDown
                    aria-hidden
                    className={`h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300 transition-transform ${
                      noticeOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {noticeOpen && (
                  <ul className="mt-2.5 space-y-1.5 border-t border-amber-200/70 dark:border-amber-500/30 pt-2.5">
                    {unavailable.map((item) => (
                      <li
                        key={item.variantId}
                        className="flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="min-w-0 truncate">
                          <span className="font-medium text-stone-800 dark:text-stone-100">
                            {item.productName}
                          </span>
                          <span className="text-stone-500 dark:text-stone-400">
                            {" · "}
                            {variantLabel(item)}
                          </span>
                          <span className="text-stone-400 dark:text-stone-500">
                            {" — "}
                            {item.unavailableReason}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void removeItem(item)}
                          disabled={busyId !== null}
                          aria-label={`${t("removeAria")} — ${item.productName}`}
                          title={t("removeTitle")}
                          className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-amber-700 dark:text-amber-300 transition-colors hover:bg-amber-100 dark:hover:bg-amber-500/15 disabled:cursor-wait disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {available.length === 0 ? (
              <EmptyState hasItems={items.length > 0} />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {available.map((item) => (
                  <WishlistCard
                    key={item.variantId}
                    item={item}
                    busy={busyId === item.variantId}
                    locked={busyId !== null}
                    onRemove={removeItem}
                    onMoveToCart={moveToCart}
                  />
                ))}
              </div>
            )}

            <div className="flex items-start gap-2.5 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-4 py-3 text-xs leading-relaxed text-stone-500 dark:text-stone-400 backdrop-blur-sm sm:rounded-3xl">
              <Heart className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              <p>
                {t("note")}
              </p>
            </div>
          </div>
        )}
      </div>
    </PageWrapper>
  );
}

/* ------------------------------------------------------------------ */
/*  Wishlist card — one per variant                                    */
/* ------------------------------------------------------------------ */

function WishlistCard({
  item,
  busy,
  locked,
  onRemove,
  onMoveToCart,
}: {
  item: WishlistItemView;
  busy: boolean;
  /* Another row is mid-request: every action waits, so none is silently ignored. */
  locked: boolean;
  onRemove: (item: WishlistItemView) => void;
  onMoveToCart: (item: WishlistItemView) => void;
}) {
  const t = useTranslations("dashboard.wishlist");
  const discount = discountOf(item);
  const label = variantLabel(item);

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-(--card-radius) border border-rose-100 dark:border-rose-500/20 bg-white dark:bg-stone-900 transition-all [--card-radius:1rem] hover:-translate-y-0.5 hover:border-rose-200 dark:hover:border-rose-500/30 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:[--card-radius:1.5rem]">
      {/* Card-wide link sits under the buttons. */}
      <Link
        href={item.href}
        aria-label={t("viewAria", { name: item.productName, label })}
        className="absolute inset-0 z-10"
      />

      <div className="relative overflow-hidden bg-linear-to-br from-rose-50 dark:from-rose-500/10 via-white dark:via-stone-950 to-amber-50 dark:to-amber-500/10">
        <div className="relative aspect-square w-full">
          {item.imageUrl ? (
            <Image
              src={item.imageUrl}
              alt={item.productName}
              fill
              loading="eager"
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
              className="card-photo object-cover transition-transform duration-300 group-hover:scale-103"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <Flower2 className="h-12 w-12 text-rose-300" />
            </div>
          )}
        </div>

        {discount > 0 && (
          <span className="absolute top-3 left-3 z-20 rounded-md bg-white/95 dark:bg-stone-900/95 px-2 py-1 text-[9px] leading-none font-bold tracking-[0.14em] text-rose-600 dark:text-rose-400 uppercase shadow-sm ring-1 ring-rose-100 dark:ring-rose-500/20">
            {t("off", { discount })}
          </span>
        )}

        <button
          type="button"
          onClick={() => onRemove(item)}
          disabled={busy || locked}
          aria-label={`${t("removeAria")} — ${item.productName}`}
          title={t("removeTitle")}
          className="absolute top-2.5 right-2.5 z-20 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/90 dark:bg-stone-900/90 text-rose-500 dark:text-rose-400 shadow-sm ring-1 ring-stone-200/70 dark:ring-stone-700/70 transition-colors hover:bg-rose-500 hover:text-white hover:ring-rose-200 dark:hover:ring-rose-500/30 disabled:cursor-wait disabled:opacity-60"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Heart className="h-4 w-4 fill-current" />
          )}
        </button>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <p className="truncate text-[10px] font-semibold tracking-wider text-rose-400 uppercase">
          {label}
        </p>

        <h3 className="mt-1 line-clamp-2 text-base leading-snug font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-lg">
          {item.productName}
        </h3>

        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400 sm:text-xs">
          {item.variantName?.trim() && item.variantName.trim() !== label
            ? item.variantName
            : t("savedAt", {
                time: formatDateTime(item.addedAt, { format: "relative" }),
              })}
        </p>

        {/* The stamp is "last moved", so a second move for the same piece keeps
            its own date instead of hiding behind the save date. */}
        {item.movedToCartAt && (
          <p className="mt-1 text-[10px] leading-relaxed text-emerald-600 dark:text-emerald-400">
            {t("movedLast", {
              time: formatDateTime(item.movedToCartAt, { format: "relative" }),
            })}
          </p>
        )}

        <div className="mt-3 flex items-baseline gap-2">
          <span className="text-base font-semibold tabular-nums text-stone-900 dark:text-stone-100">
            {formatCurrency(item.price)}
          </span>
          {item.compareAtPrice !== null && item.compareAtPrice > item.price && (
            <span className="text-xs text-stone-400 dark:text-stone-500 line-through tabular-nums">
              {formatCurrency(item.compareAtPrice)}
            </span>
          )}
        </div>

        {/* Already in the cart: the move cannot do anything, so offer the honest
            state and a way to see it instead of a button that would be a no-op. */}
        {item.inCartQuantity > 0 ? (
          <Link
            href="/cart"
            className="relative z-20 mt-4 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 transition-colors hover:border-emerald-300 dark:hover:border-emerald-500/40 hover:bg-emerald-100 dark:hover:bg-emerald-500/15"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {item.inCartQuantity === 1
              ? t("inCart")
              : t("inCartCount", { count: item.inCartQuantity })}
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => onMoveToCart(item)}
            disabled={busy || locked}
            className="relative z-20 mt-4 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-rose-500 px-3 py-2 text-[11px] font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-wait disabled:opacity-60"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShoppingBag className="h-3.5 w-3.5" />
            )}
            {t("moveToCart")}
          </button>
        )}
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/*  Empty state                                                        */
/* ------------------------------------------------------------------ */

function EmptyState({ hasItems }: { hasItems: boolean }) {
  const t = useTranslations("dashboard.wishlist");
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-6 py-12 text-center backdrop-blur-sm sm:rounded-3xl sm:py-16">
      <span className="flex h-14 w-14 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-400">
        <Heart aria-hidden className="h-6 w-6" strokeWidth={1.5} />
      </span>

      <h3 className="mt-4 text-base font-semibold text-stone-900 dark:text-stone-100">
        {hasItems ? t("emptyUnavailable") : t("emptyTitle")}
      </h3>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-stone-600 dark:text-stone-300">
        {hasItems ? t("emptyUnavailableBody") : t("emptyBody")}
      </p>

      <Link
        href="/collections"
        className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-medium text-white shadow-sm shadow-rose-500/25 transition hover:bg-rose-600 active:scale-[0.98]"
      >
        <ShoppingBag className="h-3.5 w-3.5" />
        {t("browseAll")}
      </Link>
    </div>
  );
}

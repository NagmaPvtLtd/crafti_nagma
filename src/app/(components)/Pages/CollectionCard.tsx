"use client";

import { useState } from "react";
import Image from "next/image";
import axios from "axios";
import { useTranslations } from "next-intl";
import {
  Flower2,
  Loader2,
  ShoppingBag,
  Star,
  TrendingDown,
} from "lucide-react";
import toast from "react-hot-toast";

import type {
  CollectionProduct,
  CollectionProductResponse,
} from "../../../types/Collection.types";
import { formatCurrency } from "../../../utils/Formator/formatCurrency.util";
import { formatRating } from "../../../utils/Review/formatRating.util";
import getApiErrorMessage from "../../../utils/Auth/Auth.axiosErrorHelper.util";
import { showAddedToCartToast } from "../utils/AddedToCartToast";
import { Link, useRouter } from "../../../i18n/routing";

/* -------------------------------------------------------------------------- */
/*  Price label — single price or a range across variants                     */
/* -------------------------------------------------------------------------- */

export function productPriceLabel(
  product: CollectionProduct,
  /** Translated label for products whose price is not public yet. */
  priceOnRequestLabel = "Price on request",
): string {
  if (product.priceFrom === null) return priceOnRequestLabel;
  if (product.priceTo !== null && product.priceTo > product.priceFrom) {
    return `${formatCurrency(product.priceFrom)} – ${formatCurrency(
      product.priceTo,
    )}`;
  }
  return formatCurrency(product.priceFrom);
}

/* -------------------------------------------------------------------------- */
/*  Stars — combined across every variant of the base product                  */
/* -------------------------------------------------------------------------- */

export function ProductStars({
  average,
  count,
  className = "",
}: {
  average: number;
  count: number;
  className?: string;
}) {
  const rounded = Math.round(average);

  return (
    <span
      className={`inline-flex items-center gap-1 ${className}`}
      aria-label={
        count > 0
          ? `${formatRating(average)} out of 5 from ${count} reviews`
          : "No reviews yet"
      }
    >
      <span className="flex items-center gap-0.5" aria-hidden>
        {[1, 2, 3, 4, 5].map((step) => (
          <Star
            key={step}
            className={`h-3 w-3 ${
              count > 0 && step <= rounded
                ? "fill-amber-400 text-amber-400"
                : "text-stone-300"
            }`}
          />
        ))}
      </span>
      <span className="text-[10px] font-medium text-stone-500">
        {count > 0 ? `${formatRating(average)} (${count})` : "No reviews"}
      </span>
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*  Product card — shared by /collections, search, and category pages         */
/*  Layout: badge + heart over the photo, then title, copy, rating, and a      */
/*  price / Add to Cart footer. The whole card still opens the product.       */
/* -------------------------------------------------------------------------- */

const LOGIN_PATH = "/login";

/** Renders a currency amount with only the `.XX` part at half size. */
function PriceWithSmallDecimals({ value }: { value: number }) {
  const text = formatCurrency(value);
  const dotIndex = text.lastIndexOf(".");

  if (dotIndex === -1) return <>{text}</>;

  return (
    <>
      {text.slice(0, dotIndex)}
      <span className="text-[0.5em]">{text.slice(dotIndex)}</span>
    </>
  );
}

/** Single price, range or "price on request", with optional small decimals. */
function ProductPrice({
  product,
  priceOnRequestLabel,
  smallDecimals,
}: {
  product: CollectionProduct;
  priceOnRequestLabel: string;
  smallDecimals: boolean;
}) {
  if (product.priceFrom === null) return <>{priceOnRequestLabel}</>;

  if (!smallDecimals) {
    return <>{productPriceLabel(product, priceOnRequestLabel)}</>;
  }

  if (product.priceTo !== null && product.priceTo > product.priceFrom) {
    return (
      <>
        <PriceWithSmallDecimals value={product.priceFrom} /> –{" "}
        <PriceWithSmallDecimals value={product.priceTo} />
      </>
    );
  }

  return <PriceWithSmallDecimals value={product.priceFrom} />;
}

export default function CollectionCard({
  product,
  eager = false,
  smallPriceDecimals = false,
}: {
  product: CollectionProduct;
  /** Above-the-fold cards load eagerly so the first photo is not LCP-warned;
      everything below the fold stays lazy. */
  eager?: boolean;
  /** Show only the currency `.XX` part at half size (collections page). */
  smallPriceDecimals?: boolean;
}) {
  const router = useRouter();
  const t = useTranslations("card");
  const [adding, setAdding] = useState(false);
  /* The photo area shows a spinner until the image is actually painted. */
  const [photoLoaded, setPhotoLoaded] = useState(false);

  const comparePrice = product.compareAtPrice;
  const savings =
    comparePrice !== null &&
    product.priceFrom !== null &&
    comparePrice > product.priceFrom
      ? comparePrice - product.priceFrom
      : 0;
  const percentOff =
    savings > 0 && comparePrice !== null
      ? Math.round((savings / comparePrice) * 100)
      : 0;

  /**
   * `totalStock` is the sum of the active variants' stock and already leaves
   * out versions the manager switched off or hid the stock of, so zero means
   * nothing on this product can be bought. A product with no active variant
   * has no displayed price either. Both cases drop the button - a cart add
   * could only fail - and the footer reads "Out of stock" instead.
   */
  const soldOut = product.totalStock <= 0 || product.priceFrom === null;

  function goToLogin(callbackUrl: string) {
    router.push(`${LOGIN_PATH}?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  }

  /**
   * Adds the product's first buyable version. `buyable=1` makes the server pick
   * one that is active with visible stock, so a switched-off or sold-out default
   * never blocks a product that still has stock elsewhere. A guest's 401 is
   * turned into the product page's `addCart` round-trip, so the item is added
   * right after they sign in with Google.
   */
  async function handleAddToCart() {
    if (adding || soldOut) return;
    setAdding(true);

    try {
      const res = await axios.get<CollectionProductResponse>(
        "/api/public/collections/product",
        { params: { code: product.code, buyable: "1" } },
      );

      const variant = res.data.variant;
      if (!variant || variant.status !== "active" || variant.stock <= 0) {
        toast.error(t("notAvailableRightNow"));
        return;
      }

      try {
        await axios.post("/api/user/cart/items", {
          variantId: variant.id,
          quantity: 1,
        });
        window.dispatchEvent(new CustomEvent("cart:updated"));

        showAddedToCartToast({
          message: t("addedToCart"),
          viewCartLabel: t("viewCart"),
          onViewCart: () => router.push("/cart"),
        });
      } catch (err) {
        const status = axios.isAxiosError(err) ? err.response?.status : null;

        if (status === 401) {
          const params = new URLSearchParams({
            variant: variant.sku,
            addCart: variant.id,
            qty: "1",
          });
          goToLogin(`${product.href}?${params.toString()}`);
          return;
        }

        throw err;
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("couldNotAdd")));
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="group relative flex h-full flex-col rounded-(--card-radius) border border-rose-100 bg-white transition-all duration-300 [--card-radius:1rem] hover:scale-[1.02] hover:border-rose-200 hover:shadow-lg hover:shadow-rose-100/60">
      {/* Card-wide link sits under the two buttons. */}
      <Link
        href={product.href}
        aria-label={t("viewProduct", { name: product.name })}
        className="absolute inset-0 z-10"
      />

      <div className="relative overflow-hidden rounded-t-(--card-radius) bg-linear-to-b from-rose-100 via-rose-50 to-white">
        <div className="relative aspect-square w-full">
          {product.imageUrl ? (
            <>
              {!photoLoaded && (
                <div
                  aria-hidden
                  className="absolute inset-0 flex items-center justify-center"
                >
                  <Loader2 className="h-5 w-5 animate-spin text-rose-300" />
                </div>
              )}
              <Image
                src={product.imageUrl}
                alt={product.name}
                fill
                loading={eager ? "eager" : "lazy"}
                sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                onLoad={() => setPhotoLoaded(true)}
                className={`card-photo object-cover transition-opacity duration-300 ${
                  photoLoaded ? "opacity-100" : "opacity-0"
                }`}
              />
            </>
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <Flower2 className="h-8 w-8 text-rose-300 sm:h-10 sm:w-10" />
            </div>
          )}
        </div>

        {product.isFeatured && (
          <span className="absolute top-2 left-2 z-20 rounded-md bg-white/95 px-1.5 py-0.5 text-[8px] leading-none font-bold tracking-[0.14em] text-rose-600 uppercase shadow-sm ring-1 ring-rose-100">
            {t("bestSeller")}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-2.5 sm:p-3">
        <h3 className="line-clamp-2 text-xs leading-snug font-semibold tracking-tight text-stone-900 sm:text-sm">
          {product.name}
        </h3>

        <p className="mt-1 line-clamp-1 text-[10px] leading-relaxed text-stone-500 sm:text-[11px]">
          {product.briefDescription ?? t("defaultBrief")}
        </p>

        <span
          className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-stone-500 sm:text-[11px]"
          aria-label={
            product.reviews.count > 0
              ? `${formatRating(product.reviews.average)} out of 5 from ${
                  product.reviews.count
                } reviews`
              : "No reviews yet"
          }
        >
          <Star
            className="mb-0.5 h-3 w-3 fill-amber-400 text-amber-400"
            aria-hidden
          />
          {product.reviews.count > 0
            ? `${formatRating(product.reviews.average)} (${product.reviews.count})`
            : t("noReviewsYet")}
        </span>

        <div className="mt-auto flex items-end justify-between gap-2 pt-2.5 sm:pt-3">
          <div className="min-w-0">
            <p className="text-sm leading-none font-bold tracking-tight text-stone-900 tabular-nums sm:text-base">
              <ProductPrice
                product={product}
                priceOnRequestLabel={t("priceOnRequest")}
                smallDecimals={smallPriceDecimals}
              />
            </p>

            {comparePrice !== null && savings > 0 && (
              <div className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-1">
                <span className="text-[10px] leading-none font-medium text-stone-400 line-through tabular-nums">
                  {formatCurrency(comparePrice)}
                </span>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-1.5 py-0.5 text-[8px] leading-none font-bold text-rose-600 tabular-nums">
                  <TrendingDown className="h-2.5 w-2.5" aria-hidden />
                  {t("percentOff", { percent: percentOff })}
                </span>
              </div>
            )}
          </div>

          {soldOut ? (
            /* Not a button: there is nothing to add, and a control that can
               only fail is worse than plain text. */
            <span
              title={t("soldOutTitle")}
              className="inline-flex shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-stone-50 px-2 py-1.5 text-[10px] font-semibold text-stone-500"
            >
              {t("soldOut")}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void handleAddToCart()}
              disabled={adding}
              className="relative z-20 inline-flex shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg bg-rose-500 px-2 py-1.5 text-[10px] font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60 sm:gap-1.5 sm:px-2.5 sm:text-[11px]"
            >
              {adding ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <ShoppingBag className="h-3 w-3" />
              )}
              {t("addToCart")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

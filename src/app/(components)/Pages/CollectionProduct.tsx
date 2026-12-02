"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import axios from "axios";
import useEmblaCarousel from "embla-carousel-react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Heart,
  Loader2,
  Maximize2,
  Flower2,
  Minus,
  Plus,
  Share2,
  ShoppingBag,
  Star,
} from "lucide-react";
import toast from "react-hot-toast";

import CustomLoader from "../CustomLoader";
import PhotoViewer from "../utils/PhotoViewer";
import PageWrapper from "../utils/PageWrapper";
import { SectionDivider } from "../utils/SectionDiv";
import { WhatsAppIcon } from "../utils/SocialIcons";
import { whatsappNumberLink } from "../../../utils/main.util";
import getApiErrorMessage from "../../../utils/Auth/Auth.axiosErrorHelper.util";
import { formatCurrency } from "../../../utils/Formator/formatCurrency.util";
import { formatCompactCount } from "../../../utils/Formator/formatCompactCount.util";
import { MAX_CART_QUANTITY } from "../../../utils/Cart/cartLimit.util";
import { useWishlist } from "../utils/Hooks/useWishlist";
import {
  addToWishlist,
  removeFromWishlist,
} from "../../../utils/Wishlist/wishlistStore";
import type {
  CollectionOption,
  CollectionProductDetail,
  CollectionProductResponse,
  CollectionVariant,
  CollectionVariantRef,
} from "../../../types/Collection.types";
import { Link, usePathname, useRouter } from "../../../i18n/routing";

/* -------------------------------------------------------------------------- */
/*  Star row — Amazon-style rating under the title                            */
/* -------------------------------------------------------------------------- */

function ReviewStars({
  average,
  count,
  oneReview = "· 1 review",
  manyReviews = "· # reviews",
  noReviewsYet = "No reviews yet",
}: {
  average: number;
  count: number;
  oneReview?: string;
  /** ICU string with `#` for the count — resolved by the caller. */
  manyReviews?: string;
  noReviewsYet?: string;
}) {
  const rounded = Math.round(average);

  return (
    <div className="mt-1.5 flex flex-wrap items-center justify-start gap-1.5">
      <div className="flex items-center gap-0.5 self-center" aria-hidden>
        {[1, 2, 3, 4, 5].map((step) => (
          <Star
            key={step}
            className={`h-3.5 w-3.5 ${
              count > 0 && step <= rounded
                ? "fill-amber-400 text-amber-400"
                : "text-stone-300"
            }`}
          />
        ))}
      </div>
      {count > 0 ? (
        <>
          <span className="text-xs font-semibold text-stone-700">
            {average.toFixed(1)}
          </span>
          <span className="text-[11px] text-stone-500">
            {(count === 1 ? oneReview : manyReviews).replace(
              "#",
              String(count),
            )}
          </span>
        </>
      ) : (
        <span className="flex items-center self-center text-[11px] leading-none text-stone-500">
          {noReviewsYet}
        </span>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Heart — one control, three states: saved, savable, locked                  */
/* -------------------------------------------------------------------------- */

/**
 * The wishlist heart.
 *
 * Locked (disabled) while the ids are still loading, while a write is in
 * flight, or while no version is on screen: a heart that guesses is worse
 * than a heart that waits. Saved state is colour plus a filled glyph plus
 * `aria-pressed`, so it never relies on colour alone.
 */
function WishlistHeart({
  saved,
  locked,
  onClick,
  large = false,
  saveLabel = "Save to wishlist",
  removeLabel = "Remove from wishlist",
}: {
  saved: boolean;
  locked: boolean;
  onClick: () => void;
  large?: boolean;
  saveLabel?: string;
  removeLabel?: string;
}) {
  const label = saved ? removeLabel : saveLabel;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={locked}
      aria-pressed={saved}
      aria-label={label}
      title={label}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center border transition-colors disabled:cursor-wait disabled:opacity-40 ${
        large ? "h-11 w-12 rounded-xl sm:h-10 sm:w-10" : "h-8 w-8 rounded-full"
      } ${
        saved
          ? "border-rose-200 bg-rose-50 text-rose-600"
          : "border-stone-200 bg-white text-stone-500 hover:border-rose-200 hover:bg-rose-50/60 hover:text-rose-600"
      }`}
    >
      <Heart
        className={`h-4 w-4 ${saved ? "fill-rose-500 text-rose-500" : ""}`}
      />
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/*  Small detail card used for features, care and gift contents               */
/* -------------------------------------------------------------------------- */

function SpecRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-stone-100 py-1.5">
      <dt className="text-stone-500">{label}</dt>
      <dd className="text-right font-semibold text-stone-800">{value}</dd>
    </div>
  );
}

function DetailList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;

  return (
    <div className="rounded-2xl border border-rose-100 bg-white/85 p-5 backdrop-blur-sm sm:rounded-3xl">
      <h2 className="text-xl font-semibold tracking-tight text-stone-900 sm:text-2xl">
        {title}
      </h2>
      <ul className="mt-2.5 space-y-2">
        {items.map((item, index) => (
          <li
            key={`${title}-${index}`}
            className="flex items-center gap-2 text-sm leading-snug text-stone-600"
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Stock wording — urgency rises as the count drops                           */
/* -------------------------------------------------------------------------- */

/**
 * 15 or more  → "Only 20 left in stock!"
 * 5 – 14      → "Only a few left in stock!"
 * under 5     → "Low stock! Hurry up!"
 *
 * The wording is translated by the caller. The "only N left" string is an ICU
 * message, so the caller passes the count straight into `t()` — next-intl fills
 * `{stock}` in and this helper just returns the finished sentence.
 */
function stockLabel(
  stock: number | null,
  labels: {
    inStock: string;
    lowStock: string;
    fewLeft: string;
    onlyN: string;
  },
): string {
  if (stock === null) return labels.inStock;
  if (stock < 5) return labels.lowStock;
  if (stock < 10) return labels.fewLeft;
  return labels.onlyN;
}

/* -------------------------------------------------------------------------- */
/*  Variant matching — works on the SKU skeleton, not the full variant        */
/* -------------------------------------------------------------------------- */

/** A variant fits a selection when it carries every value currently picked. */
function matchesSelection(
  variant: CollectionVariantRef,
  selection: Record<string, string>,
): boolean {
  return Object.values(selection).every((valueId) =>
    variant.optionValueIds.includes(valueId),
  );
}

function selectionForVariant(
  options: CollectionOption[],
  variant: CollectionVariant | null,
): Record<string, string> {
  if (!variant) return {};

  const next: Record<string, string> = {};
  for (const option of options) {
    const value = option.values.find((item) =>
      variant.optionValueIds.includes(item.id),
    );
    if (value) next[option.id] = value.id;
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/*  /collections/[category]/[subcategory]/[product code]?variant=[sku]        */
/*  One variant per request: the URL's SKU picks what the server sends, so a  */
/*  shared link reopens exactly the variant it was copied from.               */
/* -------------------------------------------------------------------------- */

export default function CollectionProduct({ code }: { code: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const t = useTranslations("product");
  const requestedSku = searchParams.get("variant") ?? "";

  const [product, setProduct] = useState<CollectionProductDetail | null>(null);
  const [variant, setVariant] = useState<CollectionVariant | null>(null);
  const [variantRefs, setVariantRefs] = useState<CollectionVariantRef[]>([]);
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [imageIndex, setImageIndex] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);
  const [wishlistBusy, setWishlistBusy] = useState(false);

  /** Saved ids for this tab; `unknown` keeps every heart locked until they land. */
  const { status: wishlistStatus, isSaved } = useWishlist();

  /** `code|sku` already on screen — keeps the URL normalisation from refetching. */
  const loadedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const key = `${code}|${requestedSku}`;
    if (loadedKeyRef.current === key) return;

    let cancelled = false;

    async function load() {
      const sameProduct =
        loadedKeyRef.current !== null &&
        loadedKeyRef.current.split("|")[0] === code;

      if (sameProduct) {
        setSwitching(true);
      } else {
        setProduct(null);
        setVariant(null);
        setVariantRefs([]);
        setLoading(true);
      }
      setError(null);

      try {
        const res = await axios.get<CollectionProductResponse>(
          "/api/public/collections/product",
          {
            params: {
              code,
              ...(requestedSku ? { variant: requestedSku } : {}),
            },
          },
        );
        if (cancelled) return;

        const loaded = res.data;
        setProduct(loaded.product);
        setVariantRefs(loaded.variants);
        setVariant(loaded.variant);
        setSelection(
          selectionForVariant(loaded.product.options, loaded.variant),
        );
        setImageIndex(0);

        loadedKeyRef.current = loaded.variant
          ? `${code}|${loaded.variant.sku}`
          : key;

        /* Keep the address bar on the actual variant, so copy-link shares it. */
        if (loaded.variant && loaded.variant.sku !== requestedSku) {
          router.replace(
            `${pathname}?variant=${encodeURIComponent(loaded.variant.sku)}`,
            { scroll: false },
          );
        }
      } catch (err) {
        if (cancelled) return;
        loadedKeyRef.current = null;
        const status = axios.isAxiosError(err) ? err.response?.status : null;
        setError(status === 404 ? t("notFoundError") : t("loadError"));
      } finally {
        if (!cancelled) {
          setLoading(false);
          setSwitching(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [code, requestedSku, pathname, router, t]);

  /** `addCart`/`qty` are written by the login round-trip — used once, then cleaned. */
  const autoAddRef = useRef<string | null>(null);

  useEffect(() => {
    const variantId = searchParams.get("addCart");
    if (!variantId || autoAddRef.current === variantId) return;
    autoAddRef.current = variantId;

    const requested = Number.parseInt(searchParams.get("qty") ?? "", 10);
    const quantityToAdd = Number.isFinite(requested)
      ? Math.min(Math.max(requested, 1), MAX_CART_QUANTITY)
      : 1;

    void (async () => {
      try {
        await axios.post("/api/user/cart/items", {
          variantId,
          quantity: quantityToAdd,
        });
        window.dispatchEvent(new CustomEvent("cart:updated"));
        toast.success(t("addedToCart"));
      } catch (err) {
        toast.error(getApiErrorMessage(err, t("couldNotAdd")));
      } finally {
        /* Whatever the product effect put in the URL stays; only the two
           cart params are dropped, so a refresh cannot add twice. */
        const live = new URLSearchParams(window.location.search);
        live.delete("addCart");
        live.delete("qty");
        const clean = live.toString();
        router.replace(
          clean
            ? `${window.location.pathname}?${clean}`
            : window.location.pathname,
          { scroll: false },
        );
      }
    })();
  }, [router, searchParams, t]);

  const options = product?.options ?? [];

  const selectedValueLabels = options
    .map(
      (option) =>
        option.values.find((value) => value.id === selection[option.id])?.value,
    )
    .filter((value): value is string => Boolean(value));

  const gallery = useMemo(() => {
    if (!product) return [];
    if (variant && variant.images.length > 0) return variant.images;
    return product.images;
  }, [product, variant]);

  /* Main slider + its thumbnail strip, both Embla. Dragging the main slider
     updates the active thumbnail; tapping a thumbnail scrolls the main one. */
  const [emblaRef, emblaApi] = useEmblaCarousel({
    loop: gallery.length > 1,
    align: "start",
  });
  const [thumbsRef, thumbsApi] = useEmblaCarousel({
    containScroll: "keepSnaps",
    dragFree: true,
    align: "start",
  });

  useEffect(() => {
    if (!emblaApi) return;

    const onSelect = () => {
      const next = emblaApi.selectedScrollSnap();
      setImageIndex(next);
      thumbsApi?.scrollTo(next);
    };

    emblaApi.on("select", onSelect);
    return () => {
      emblaApi.off("select", onSelect);
    };
  }, [emblaApi, thumbsApi]);

  /* The gallery is replaced when the variant changes, so re-measure and go
     back to the first photo. */
  useEffect(() => {
    const reset = () => {
      emblaApi?.reInit();
      thumbsApi?.reInit();
      emblaApi?.scrollTo(0, true);
    };
    reset();
  }, [gallery, emblaApi, thumbsApi]);

  const activeImage = gallery[imageIndex] ?? gallery[0] ?? null;

  const price = variant?.price ?? null;
  const compareAt = variant?.compareAtPrice ?? null;
  const stock = variant?.stock ?? null;
  const soldOut = stock !== null && stock <= 0;
  const savedToWishlist = isSaved(variant?.id);
  const wishlistLocked =
    wishlistStatus === "unknown" || wishlistBusy || !variant;
  /** Minimum the maker accepts for this piece; 1 unless the manager set more. */
  const minOrder = Math.max(1, variant?.minOrderQty ?? 1);
  /**
   * Maximum the maker accepts; `null` means unlimited, bounded only by the
   * database's own quantity ceiling. Stock never caps the stepper.
   */
  const maxOrder =
    variant?.maxOrderQty == null
      ? null
      : Math.min(variant.maxOrderQty, MAX_CART_QUANTITY);
  const quantityCeiling = maxOrder ?? MAX_CART_QUANTITY;
  const effectiveQuantity = Math.min(
    Math.max(quantity, minOrder),
    quantityCeiling,
  );
  /** Above 99 pieces the bulk note explains the terms; it limits nothing. */
  const bulkNotice = !soldOut && effectiveQuantity > 99;

  const description =
    variant?.description?.trim() || product?.description || null;
  const brief =
    variant?.briefDescription?.trim() || product?.briefDescription || null;

  /** A variant may carry its own features / care instructions. */
  const features =
    variant && variant.features.length > 0
      ? variant.features
      : (product?.features ?? []);
  const careInstructions =
    variant && variant.careInstructions.length > 0
      ? variant.careInstructions
      : (product?.careInstructions ?? []);
  /* Only the selected variant's own snapshot is shown. No fallback to the
     base product — when the variant has no measurements the label is hidden. */
  const dimensions = variant?.dimensions ?? null;

  const dimensionLabel = dimensions
    ? [
        dimensions.length !== null ? `L ${dimensions.length}` : null,
        dimensions.width !== null ? `W ${dimensions.width}` : null,
        dimensions.height !== null ? `H ${dimensions.height}` : null,
      ]
        .filter((part): part is string => Boolean(part))
        .join(" × ")
    : "";

  const dimensionUnit = dimensions?.dimensionUnit ?? "";

  /**
   * Uses the device's own share sheet (Android / iOS / supported desktop
   * browsers) for the current product + variant link, and falls back to copying
   * the link when the browser has no Web Share support.
   */
  async function shareProduct() {
    if (!product) return;

    const url = window.location.href;
    const shareData = {
      title: product.name,
      text: product.briefDescription ?? undefined,
      url,
    };

    try {
      if (typeof navigator.share === "function") {
        await navigator.share(shareData);
        return;
      }

      await navigator.clipboard.writeText(url);
      toast.success(t("linkCopied"));
    } catch (err) {
      /* Closing the native share sheet is not an error. */
      if (err instanceof DOMException && err.name === "AbortError") return;
      toast.error(t("shareError"));
    }
  }

  /**
   * Saves or removes the version on screen.
   *
   * A guest is sent to the login page and comes back here, with the same
   * version still selected because it is in the URL. A signed-in shopper gets
   * an optimistic heart that the server confirms or corrects; `409
   * ALREADY_SAVED` and `404 NOT_SAVED` are not errors - another tab settled
   * it first, and the optimistic state was already right.
   */
  async function toggleWishlist() {
    if (!variant || wishlistLocked) return;

    const back = `${window.location.pathname}${window.location.search}`;

    if (wishlistStatus === "guest") {
      router.push(`/login?callbackUrl=${encodeURIComponent(back)}`);
      return;
    }

    setWishlistBusy(true);

    try {
      const result = savedToWishlist
        ? await removeFromWishlist(variant.id)
        : await addToWishlist(variant.id);

      if (result.ok) {
        toast.success(
          savedToWishlist ? t("removedFromWishlist") : t("savedToWishlist"),
        );
        return;
      }

      if (result.code === "ALREADY_SAVED" || result.code === "NOT_SAVED")
        return;

      if (result.status === 401) {
        router.push(`/login?callbackUrl=${encodeURIComponent(back)}`);
        return;
      }

      toast.error(getApiErrorMessage(result.error));
    } finally {
      setWishlistBusy(false);
    }
  }

  /**
   * Only a version that is still on sale can be picked: a switched-off variant
   * keeps its chip struck through and disabled, so the page never requests its
   * data - the API refuses to serve one anyway. A sold-out (or stock-hidden)
   * active variant stays selectable; the page just prints "Out of stock".
   */
  function isValueAvailable(optionId: string, valueId: string): boolean {
    if (!product) return false;
    if (selection[optionId] === valueId) return true;

    const next = { ...selection, [optionId]: valueId };
    return variantRefs.some(
      (item) => item.status === "active" && matchesSelection(item, next),
    );
  }

  /**
   * True when every version that would answer this pick is out of stock. The
   * chip stays clickable - a shopper still wants the price and the photos -
   * but it says so up front instead of waiting for the buy box to explain.
   */
  function isChoiceSoldOut(optionId: string, valueId: string): boolean {
    if (!product) return false;
    const next = { ...selection, [optionId]: valueId };
    const matches = variantRefs.filter(
      (item) => item.status === "active" && matchesSelection(item, next),
    );
    return matches.length > 0 && matches.every((item) => item.soldOut);
  }

  /**
   * Picking a value resolves the matching variant's SKU and puts it in the
   * URL; the effect above then asks the backend for that variant's data.
   */
  function chooseValue(optionId: string, valueId: string) {
    if (!product || switching) return;

    const next = { ...selection, [optionId]: valueId };
    const candidates = variantRefs.filter(
      (item) => item.status === "active" && matchesSelection(item, next),
    );
    if (candidates.length === 0) return;

    /* Prefer the variant that fills every option, then the first match. */
    const chosen =
      candidates.find((item) =>
        product.options.every(
          (option) =>
            !next[option.id] || item.optionValueIds.includes(next[option.id]),
        ),
      ) ?? candidates[0];

    setSelection(next);
    setImageIndex(0);

    if (chosen.id === variant?.id) return;

    setSwitching(true);
    router.replace(`${pathname}?variant=${encodeURIComponent(chosen.sku)}`, {
      scroll: false,
    });
  }

  const discount =
    compareAt !== null && price !== null && compareAt > price
      ? Math.round((1 - price / compareAt) * 100)
      : null;

  const displayName = variant?.name?.trim() || product?.name || code;

  /* The WhatsApp opener gets the locale's greeting; the product name and id
     stay as the manager wrote them. */
  const whatsappMessage = `${t("whatsappIntro")}

${t("whatsappName")}: ${displayName}
${t("whatsappId")}: ${variant?.sku ?? product?.code ?? code}`;

  const whatsappUrl = `${whatsappNumberLink}?text=${encodeURIComponent(
    whatsappMessage,
  )}`;

  /**
   * Quantity stays between the variant's minimum order and its maximum order,
   * and is unlimited past the minimum when no maximum is set. Stock is not a
   * bound: a shopper may order past it, and the maker reviews every order first.
   */
  function changeQuantity(delta: -1 | 1) {
    setQuantity((current) => {
      /* A variant switch can leave the stored value outside the new bounds. */
      const from = Math.min(Math.max(current, minOrder), quantityCeiling);
      const next = from + delta;

      if (next > quantityCeiling) return quantityCeiling;
      if (next < minOrder) return minOrder;
      return next;
    });
  }

  /**
   * Login-first add. A guest gets a 401 from the proxy-backed API; the item is
   * remembered in the URL and added the moment they return signed in.
   */
  async function addToCart() {
    if (!variant || variant.status !== "active" || soldOut || adding) return;

    setAdding(true);

    try {
      await axios.post("/api/user/cart/items", {
        variantId: variant.id,
        quantity: effectiveQuantity,
      });
      window.dispatchEvent(new CustomEvent("cart:updated"));

      toast.custom(
        /* `toastApi` — the translator `t` is taken in this component. */
        (toastApi) => (
          <div className="flex items-center gap-3 rounded-2xl border border-rose-100 bg-white px-4 py-3 shadow-lg shadow-rose-100/50">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
            <span className="text-sm font-medium text-stone-800">
              {t("addedToCart")}
            </span>
            <button
              type="button"
              onClick={() => {
                toast.dismiss(toastApi.id);
                router.push("/cart");
              }}
              className="cursor-pointer rounded-full bg-rose-500 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-rose-600"
            >
              {t("viewCart")}
            </button>
          </div>
        ),
        { duration: 5000 },
      );
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : null;

      if (status === 401) {
        /* Sign in, then land back here with the item still queued. */
        const next = new URLSearchParams(searchParams.toString());
        next.delete("addCart");
        next.delete("qty");
        next.set("addCart", variant.id);
        next.set("qty", String(effectiveQuantity));
        const back = `${pathname}?${next.toString()}`;

        router.push(`/login?callbackUrl=${encodeURIComponent(back)}`);
        return;
      }

      toast.error(
        getApiErrorMessage(err, "Could not add this item to your cart"),
      );
    } finally {
      setAdding(false);
    }
  }

  return (
    <PageWrapper variant="hero" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <nav className="flex flex-wrap items-center gap-1 text-[11px] text-stone-500">
          <Link href="/" className="hover:text-rose-600">
            {t("home")}
          </Link>
          <ChevronRight className="h-3 w-3 text-stone-300" />
          <Link href="/collections" className="hover:text-rose-600">
            {t("collections")}
          </Link>
          {product?.category && (
            <>
              <ChevronRight className="h-3 w-3 text-stone-300" />
              <Link
                href={`/collections/${product.category.slug}`}
                className="hover:text-rose-600"
              >
                {product.category.name}
              </Link>
            </>
          )}
          {product?.subcategory && (
            <>
              <ChevronRight className="h-3 w-3 text-stone-300" />
              <Link
                href={`/collections/${product.category?.slug ?? "all"}/${product.subcategory.slug}`}
                className="hover:text-rose-600"
              >
                {product.subcategory.name}
              </Link>
            </>
          )}
          <ChevronRight className="h-3 w-3 text-stone-300" />
          <span className="font-semibold text-stone-700">{displayName}</span>
        </nav>
        <SectionDivider className="my-6" size={11} />

        {loading ? (
          <CustomLoader fullScreen={false} label={t("loadingProduct")} />
        ) : error || !product ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 bg-white/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-200 bg-rose-50 text-rose-500">
              <AlertCircle className="h-5 w-5" />
            </div>
            <h1 className="mt-3 text-base font-semibold text-stone-900">
              {t("unavailableHeading")}
            </h1>
            <p className="mt-1 max-w-sm text-sm text-stone-600">{error}</p>
            <Link
              href="/collections"
              className="mt-4 inline-flex items-center gap-1 rounded-full bg-stone-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-stone-800"
            >
              <ArrowLeft className="h-3 w-3" />
              {t("backToCollections")}
            </Link>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* ---------------- Gallery — selected variant's photos ---------------- */}
              <div>
                <div className="relative overflow-hidden rounded-2xl border border-rose-100 bg-linear-to-br from-rose-100 via-rose-50 to-amber-50 sm:rounded-3xl">
                  {gallery.length === 0 ? (
                    <div className="flex aspect-square items-center justify-center">
                      <Flower2 className="h-14 w-14 text-rose-300" />
                    </div>
                  ) : (
                    <div className="overflow-hidden" ref={emblaRef}>
                      <div className="flex touch-pan-y select-none">
                        {gallery.map((image, index) => (
                          <div
                            key={image.id}
                            className="relative aspect-square min-w-0 shrink-0 grow-0 basis-full"
                          >
                            <button
                              type="button"
                              onClick={() => setViewerOpen(true)}
                              aria-label={t("viewPhotoFull", {
                                index: index + 1,
                              })}
                              className="absolute inset-0 cursor-zoom-in"
                            >
                              <Image
                                src={image.url}
                                alt={image.altText ?? product.name}
                                fill
                                loading={"eager"}
                                sizes="(max-width: 1024px) 100vw, 50vw"
                                className="object-cover"
                                draggable={false}
                                priority={index === 0}
                              />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeImage && (
                    <button
                      type="button"
                      onClick={() => setViewerOpen(true)}
                      aria-label={t("viewPhotoFullSingle")}
                      className="absolute top-3 right-3 z-10 cursor-pointer rounded-full bg-white/90 p-1.5 text-stone-700 shadow-md ring-1 ring-stone-200/60 transition-colors hover:bg-white"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {gallery.length > 1 && (
                    <>
                      <button
                        type="button"
                        aria-label={t("previousImage")}
                        onClick={() => emblaApi?.scrollPrev()}
                        className="absolute top-1/2 left-2 z-10 -translate-y-1/2 cursor-pointer rounded-full bg-white/90 p-1.5 text-stone-700 shadow-md transition-colors hover:bg-white"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={t("nextImage")}
                        onClick={() => emblaApi?.scrollNext()}
                        className="absolute top-1/2 right-2 z-10 -translate-y-1/2 cursor-pointer rounded-full bg-white/90 p-1.5 text-stone-700 shadow-md transition-colors hover:bg-white"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                      <span className="absolute right-2 bottom-2 z-10 rounded-full bg-stone-900/70 px-2 py-0.5 text-[10px] font-semibold text-white">
                        {imageIndex + 1} / {gallery.length}
                      </span>
                    </>
                  )}
                </div>

                {gallery.length > 1 && (
                  <div className="mt-2 overflow-hidden" ref={thumbsRef}>
                    <div className="flex touch-pan-y gap-2 pb-1">
                      {gallery.map((image, index) => (
                        <button
                          key={image.id}
                          type="button"
                          onClick={() => {
                            emblaApi?.scrollTo(index);
                            thumbsApi?.scrollTo(index);
                          }}
                          aria-label={t("showPhoto", { index: index + 1 })}
                          aria-pressed={index === imageIndex}
                          className={`relative h-16 w-16 shrink-0 cursor-pointer overflow-hidden rounded-xl border-2 transition-colors ${
                            index === imageIndex
                              ? "border-rose-400"
                              : "border-transparent hover:border-rose-200"
                          }`}
                        >
                          <Image
                            src={image.url}
                            alt={image.altText ?? product.name}
                            fill
                            loading={"eager"}
                            sizes="64px"
                            className="object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* ---------------- Details ---------------- */}
              <div
                aria-busy={switching}
                className={`rounded-2xl border border-rose-100 bg-white/85 p-4 backdrop-blur-sm transition-opacity sm:rounded-3xl sm:p-5 ${
                  switching ? "opacity-70" : ""
                }`}
              >
                <div className="mt-2 flex items-start justify-between gap-3">
                  <h1 className="min-w-0 text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">
                    {displayName}
                  </h1>

                  {/* Mobile: the two controls stack in the top-right corner so
                      the title keeps the full row width. sm and up: side by
                      side, as before. */}
                  <div className="flex shrink-0 flex-col items-center gap-1.5 sm:flex-row sm:items-center">
                    <button
                      type="button"
                      onClick={() => void shareProduct()}
                      aria-label={t("shareProduct")}
                      title={t("shareProduct")}
                      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-stone-200 bg-white text-stone-500 transition-colors hover:border-rose-200 hover:bg-rose-50/60 hover:text-rose-600"
                    >
                      <Share2 className="h-4 w-4" />
                    </button>
                    {/* Sold out shows the big heart in the action row instead —
                        two hearts on one screen would be noise. */}
                    {!soldOut && (
                      <WishlistHeart
                        saved={savedToWishlist}
                        locked={wishlistLocked}
                        onClick={() => void toggleWishlist()}
                        saveLabel={t("saveToWishlist")}
                        removeLabel={t("removeFromWishlist")}
                      />
                    )}
                  </div>
                </div>

                <ReviewStars
                  average={product.reviews.average}
                  count={product.reviews.count}
                  oneReview={t("oneReview")}
                  manyReviews={t("manyReviews")}
                  noReviewsYet={t("noReviewsYet")}
                />

                {/* Public social proof: compact on screen, exact on the tooltip. */}
                {product.wishlistCount > 0 && (
                  <p
                    className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-stone-500"
                    title={t("wishlistCountTitle", {
                      count: product.wishlistCount,
                    })}
                  >
                    <Heart
                      className="h-3 w-3 shrink-0 fill-rose-400 text-rose-400"
                      aria-hidden
                    />
                    <span>
                      {t("wishlistCount", {
                        count: product.wishlistCount,
                        compactCount: formatCompactCount(product.wishlistCount),
                      })}
                    </span>
                  </p>
                )}

                {product.isFeatured && (
                  <span className="mt-2 inline-block rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-600">
                    {t("featured")}
                  </span>
                )}

                {brief && (
                  <p className="mt-3 text-sm leading-relaxed text-stone-600">
                    {brief}
                  </p>
                )}

                {/* Price */}
                <div className="mt-4 flex flex-wrap items-end gap-2">
                  <p className="text-3xl font-semibold tabular-nums text-emerald-700">
                    {price === null
                      ? t("priceOnRequest")
                      : formatCurrency(price)}
                  </p>
                  {compareAt !== null && compareAt > (price ?? 0) && (
                    <p className="text-sm text-stone-400 line-through tabular-nums">
                      {formatCurrency(compareAt)}
                    </p>
                  )}
                  {discount !== null && (
                    <span className="text-[11px] font-semibold text-emerald-600">
                      {t("savePercent", { percent: discount })}
                    </span>
                  )}
                </div>

                {/* Availability */}
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                  <span
                    className={`rounded-full px-2 py-0.5 font-semibold ${
                      variant && !soldOut && variant.status === "active"
                        ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border border-stone-200 bg-stone-100 text-stone-500"
                    }`}
                  >
                    {!variant
                      ? t("unavailable")
                      : variant.status === "inactive"
                        ? t("unavailable")
                        : soldOut
                          ? t("outOfStock")
                          : stockLabel(stock, {
                              inStock: t("inStock"),
                              lowStock: t("lowStock"),
                              fewLeft: t("fewLeft"),
                              onlyN: t("onlyNLeft", { stock: stock ?? 0 }),
                            })}
                  </span>
                  {variant?.isFeatured && (
                    <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-600">
                      {t("bestseller")}
                    </span>
                  )}
                </div>

                {/* Options — pick values, the chosen variant is fetched by SKU */}
                {options.length > 0 && (
                  <div className="mt-4 space-y-3 border-t border-stone-100 pt-4">
                    {options.map((option) => {
                      const selectedValueId = selection[option.id];

                      return (
                        <div key={option.id}>
                          <p className="text-[11px] text-stone-500">
                            <span className="font-semibold tracking-wide text-stone-700 capitalize">
                              Choose {option.name}:
                            </span>
                          </p>

                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {option.values.map((value) => {
                              const active = value.id === selectedValueId;
                              const soldOutChoice = isChoiceSoldOut(
                                option.id,
                                value.id,
                              );
                              const available = isValueAvailable(
                                option.id,
                                value.id,
                              );

                              return (
                                <button
                                  key={value.id}
                                  type="button"
                                  onClick={() =>
                                    chooseValue(option.id, value.id)
                                  }
                                  disabled={!available || switching}
                                  aria-pressed={active}
                                  className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                                    active
                                      ? "border-rose-200 bg-rose-50 text-rose-600 "
                                      : available
                                        ? "cursor-pointer border-stone-200 bg-white text-stone-600 hover:border-rose-100 hover:text-stone-900"
                                        : "cursor-not-allowed border-stone-100 bg-stone-50 text-stone-300 line-through"
                                  }`}
                                >
                                  {value.value}
                                  {soldOutChoice && (
                                    <span className="ml-1 text-[9px] font-normal text-stone-400">
                                      · {t("soldOutChip")}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-4 border-t border-stone-100 pt-4">
                  {/* Mobile, in stock: quantity with WhatsApp at its right,
                      cart button full width below both. Mobile, sold out:
                      no stepper, so everything sits on one line — heart |
                      Out of stock | WhatsApp. sm and up: always one row. */}
                  <div
                    className={`flex items-stretch gap-2 ${
                      soldOut ? "" : "flex-col gap-2.5 sm:flex-row sm:gap-2"
                    }`}
                  >
                    <div className="flex items-stretch gap-2 sm:contents">
                      {soldOut ? (
                        <WishlistHeart
                          saved={savedToWishlist}
                          locked={wishlistLocked}
                          onClick={() => void toggleWishlist()}
                          large
                          saveLabel={t("saveToWishlist")}
                          removeLabel={t("removeFromWishlist")}
                        />
                      ) : (
                        <div className="flex min-w-0 flex-1 items-center justify-between rounded-xl border border-stone-200 bg-white sm:w-auto sm:flex-none">
                          <button
                            type="button"
                            onClick={() => changeQuantity(-1)}
                            disabled={effectiveQuantity <= minOrder}
                            aria-label={t("decreaseQuantity")}
                            className="inline-flex h-11 w-12 cursor-pointer items-center justify-center rounded-l-xl text-stone-600 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 sm:h-10 sm:w-9"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="inline-flex h-11 flex-1 items-center justify-center border-x border-stone-100 text-sm font-semibold tabular-nums text-stone-900 sm:h-10 sm:w-9 sm:flex-none">
                            {effectiveQuantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => changeQuantity(1)}
                            disabled={effectiveQuantity >= quantityCeiling}
                            aria-label={t("increaseQuantity")}
                            className="inline-flex h-11 w-12 cursor-pointer items-center justify-center rounded-r-xl text-stone-600 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 sm:h-10 sm:w-9"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}

                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={t("askOnWhatsApp")}
                        title={t("askOnWhatsApp")}
                        className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-600 transition-colors hover:border-emerald-300 hover:bg-emerald-100 sm:order-3 sm:h-10 sm:w-10"
                      >
                        <WhatsAppIcon className="h-4 w-4" />
                      </a>
                    </div>

                    <button
                      type="button"
                      onClick={() => void addToCart()}
                      disabled={
                        !variant ||
                        variant.status !== "active" ||
                        soldOut ||
                        adding
                      }
                      className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-rose-500 px-3 py-2.5 text-sm font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60 ${
                        soldOut
                          ? "min-w-0 flex-1"
                          : "w-full sm:order-2 sm:w-auto sm:min-w-0 sm:flex-1"
                      } sm:py-2`}
                    >
                      {adding ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                      ) : (
                        <ShoppingBag className="h-4 w-4 shrink-0" />
                      )}
                      <span className="truncate">
                        {!variant || variant.status !== "active"
                          ? t("unavailable")
                          : soldOut
                            ? t("outOfStock")
                            : t("addToCart")}
                      </span>
                    </button>
                  </div>

                  {!soldOut && (minOrder > 1 || maxOrder !== null) && (
                    <p className="mt-2 text-[11px] leading-relaxed text-stone-500">
                      {maxOrder === null
                        ? t("minOrderNote", { min: minOrder })
                        : minOrder > 1
                          ? t("rangeOrderNote", {
                              min: minOrder,
                              max: maxOrder,
                            })
                          : t("maxOrderNote", { max: maxOrder })}
                    </p>
                  )}

                  {bulkNotice && (
                    <p className="mt-2 flex items-start gap-1.5 rounded-xl border border-amber-200/70 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
                      <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                      {t("bulkNote")}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {(description || variant) && (
              <>
                <SectionDivider className="mx-auto max-w-7xl py-8" />
                <div className="rounded-2xl border border-rose-100 bg-white/85 p-5 backdrop-blur-sm sm:rounded-3xl">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-xl font-semibold tracking-tight text-stone-900 sm:text-2xl">
                      {t("aboutItem")}
                    </h2>
                    {variant?.description?.trim() &&
                      selectedValueLabels.length > 0 && (
                        <span className="text-[11px] font-medium text-stone-500">
                          {selectedValueLabels.join(" / ")}
                        </span>
                      )}
                  </div>
                  {description && (
                    <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-stone-600">
                      {description}
                    </p>
                  )}

                  {/* Quiet identifier for people who come looking for it. */}
                  {variant && (
                    <p className="mt-4 border-t border-stone-100 pt-3 text-[10px] text-stone-400">
                      {t("productId")}:{" "}
                      <span className="font-medium text-stone-500">
                        {variant.sku}
                      </span>
                    </p>
                  )}
                </div>
              </>
            )}

            {/* ---------------- Features / care / gift / specs ---------------- */}
            {(features.length > 0 ||
              careInstructions.length > 0 ||
              product.giftIncluded.length > 0) && (
              <>
                <SectionDivider className="mx-auto max-w-7xl py-8" />
                <div className="space-y-3">
                  <div
                    className={`grid grid-cols-1 gap-3 ${
                      features.length > 0 && careInstructions.length > 0
                        ? "lg:grid-cols-2"
                        : ""
                    }`}
                  >
                    <DetailList
                      title={t("features")}
                      items={features.map((feature) => feature.text)}
                    />
                    <DetailList
                      title={t("careInstructions")}
                      items={careInstructions.map((care) => care.text)}
                    />
                  </div>
                  <DetailList
                    title={t("giftIncludes")}
                    items={product.giftIncluded.map((gift) => gift.text)}
                  />
                </div>
              </>
            )}

            {/* ---------------- Specifications ---------------- */}
            <div className="mt-3 rounded-2xl border border-rose-100 bg-white/85 p-5 backdrop-blur-sm sm:rounded-3xl">
              <h2 className="text-lg font-semibold tracking-tight text-stone-900 sm:text-xl">
                Specifications
              </h2>

              <dl className="mt-2.5 grid grid-cols-1 gap-x-6 gap-y-1.5 text-[12px] sm:grid-cols-2">
                {options.length > 0 && (
                  <SpecRow
                    label={options.map((option) => option.name).join(" / ")}
                    value={selectedValueLabels.join(" / ") || "—"}
                  />
                )}
                <SpecRow
                  label={t("specCategory")}
                  value={product.category?.name ?? "—"}
                />
                <SpecRow
                  label={t("specSubcategory")}
                  value={product.subcategory?.name ?? "—"}
                />
                <SpecRow
                  label={t("specWeight")}
                  value={
                    variant?.weight !== null && variant?.weight !== undefined
                      ? `${variant.weight} g`
                      : "—"
                  }
                />
                {dimensionLabel && (
                  <SpecRow
                    label={t("specDimensions")}
                    value={`${dimensionLabel} ${dimensionUnit}`.trim()}
                  />
                )}
                <SpecRow
                  label={t("specProcessingTime")}
                  value={
                    variant?.processingTime || product.processingTime || "—"
                  }
                />
              </dl>
            </div>

            {/* ---------------------------------------------------------------- */}
            {/* TODO(reviews): replace this placeholder with the real reviews      */}
            {/* module — paginated approved reviews from `product_reviews`, a      */}
            {/* rating breakdown, helpful votes and a submit form. The summary     */}
            {/* above already comes from the live review average.                  */}
            {/* ---------------------------------------------------------------- */}
            <SectionDivider className="mx-auto max-w-7xl py-8" />

            <section
              id="reviews"
              className="rounded-2xl border border-dashed border-rose-200 bg-white/70 p-5 backdrop-blur-sm sm:rounded-3xl"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-semibold tracking-widest text-rose-500/80 uppercase">
                    {t("reviewsEyebrow")}
                  </p>
                  <h2 className="mt-1 text-lg font-semibold text-stone-900">
                    {t("reviewsHeading")}
                  </h2>
                </div>

                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-700 uppercase">
                  {t("reviewsComingSoon")}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3">
                <ReviewStars
                  average={product.reviews.average}
                  count={product.reviews.count}
                  oneReview={t("oneReview")}
                  manyReviews={t("manyReviews")}
                  noReviewsYet={t("noReviewsYet")}
                />
                <p className="text-[11px] text-stone-500">
                  {t("reviewsComingSoonBody")}
                </p>
              </div>
            </section>

            <div className="mt-8 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-100 bg-white/80 px-4 py-3 text-[11px] text-stone-500 backdrop-blur-sm">
              <Link
                href={
                  product.category
                    ? `/collections/${product.category.slug}`
                    : "/collections"
                }
                className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:text-rose-700"
              >
                <ArrowLeft className="h-3 w-3" />
                {product.category?.name
                  ? t("backTo", { name: product.category.name })
                  : t("backToCollections")}
              </Link>
              <Link
                href="/collections"
                className="font-semibold text-stone-600 hover:text-stone-900"
              >
                {t("allCollections")}
              </Link>
            </div>
          </>
        )}

        <PhotoViewer
          open={viewerOpen}
          onClose={() => setViewerOpen(false)}
          images={gallery}
          index={imageIndex}
          onIndexChange={(next) => {
            setImageIndex(next);
            emblaApi?.scrollTo(next);
          }}
          title={product?.name}
        />
      </div>
    </PageWrapper>
  );
}

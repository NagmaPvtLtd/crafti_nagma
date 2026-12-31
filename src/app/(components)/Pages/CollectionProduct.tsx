"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import axios from "axios";
import useEmblaCarousel, {
  type UseEmblaCarouselType,
} from "embla-carousel-react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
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
  Palette,
  Star,
  X,
} from "lucide-react";
import toast from "react-hot-toast";

import CustomLoader from "../CustomLoader";
import ProductReviews from "./Reviews/ProductReviews";
import PhotoViewer from "../utils/PhotoViewer";
import PageWrapper from "../utils/PageWrapper";
import { SectionDivider } from "../utils/SectionDiv";
import { WhatsAppIcon } from "../utils/SocialIcons";
import { websiteLink, whatsappNumberLink } from "../../../utils/main.util";
import { localePath } from "../../../utils/Seo/seo.util";
import {
  getCategoryPath,
  getProductPath,
  getSubCategoryPath,
  getVariantPath,
} from "../../../utils/Url/url.util";
import getApiErrorMessage from "../../../utils/Auth/Auth.axiosErrorHelper.util";
import { formatCurrency } from "../../../utils/Formator/formatCurrency.util";
import { formatCompactCount } from "../../../utils/Formator/formatCompactCount.util";
import { MAX_CART_QUANTITY } from "../../../utils/Cart/cartLimit.util";
import { formatRating } from "../../../utils/Review/formatRating.util";
import { showAddedToCartToast } from "../utils/AddedToCartToast";
import { useWishlist } from "../utils/Hooks/useWishlist";
import {
  addToWishlist,
  removeFromWishlist,
} from "../../../utils/Wishlist/wishlistStore";
import {
  isPersonalizationComplete,
  PERSONALIZATION_TEXT_MAX,
} from "../../../utils/Order/personalization.util";
import type {
  CollectionOption,
  CollectionPersonalization,
  CollectionProductDetail,
  CollectionProductImage,
  CollectionProductResponse,
  CollectionVariant,
  CollectionVariantRef,
} from "../../../types/Collection.types";
import type { PersonalizationData } from "../../../types/Order/Order.types";
import { Link, usePathname, useRouter } from "../../../i18n/routing";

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
                : "text-stone-300 dark:text-stone-500"
            }`}
          />
        ))}
      </div>
      {count > 0 ? (
        <>
          <span className="text-xs font-semibold text-stone-700 dark:text-stone-200">
            {formatRating(average)}
          </span>
          <span className="text-[11px] text-stone-500 dark:text-stone-400">
            {(count === 1 ? oneReview : manyReviews).replace(
              "#",
              String(count),
            )}
          </span>
        </>
      ) : (
        <span className="flex items-center self-center text-[11px] leading-none text-stone-500 dark:text-stone-400">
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
  wide = false,
  saveLabel = "Save to wishlist",
  removeLabel = "Remove from wishlist",
}: {
  saved: boolean;
  locked: boolean;
  onClick: () => void;
  large?: boolean;
  /**
   * Sold-out mobile buy row: the heart shares the line 50/50 with WhatsApp
   * instead of floating as a lone square at the far left.
   */
  wide?: boolean;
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
      className={`inline-flex cursor-pointer items-center justify-center border transition-colors disabled:cursor-wait disabled:opacity-40 ${
        wide
          ? "h-11 flex-1 rounded-xl sm:h-10 md:w-10 md:flex-none"
          : large
            ? "h-11 w-12 shrink-0 rounded-xl sm:h-10 sm:w-10"
            : "h-8 w-8 shrink-0 rounded-full"
      } ${
        saved
          ? "border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400"
          : "border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-500 dark:text-stone-400 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
      }`}
    >
      <Heart
        className={`h-4 w-4 ${saved ? "fill-rose-500 text-rose-500 dark:text-rose-400" : ""}`}
      />
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/*  Small detail card used for features, care and gift contents               */
/* -------------------------------------------------------------------------- */

function SpecRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-stone-100 dark:border-stone-800 py-1.5">
      <dt className="text-stone-500 dark:text-stone-400">{label}</dt>
      <dd className="text-right font-semibold text-stone-800 dark:text-stone-100">
        {value}
      </dd>
    </div>
  );
}

function DetailList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;

  return (
    <div className="rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white/85 dark:bg-stone-900/85 p-5 backdrop-blur-sm sm:rounded-3xl">
      <h2 className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
        {title}
      </h2>
      <ul className="mt-2.5 space-y-2">
        {items.map((item, index) => (
          <li
            key={`${title}-${index}`}
            className="flex items-center gap-2 text-sm leading-snug text-stone-600 dark:text-stone-300"
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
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
 * Urgency wording — the badge only appears once the shelf is nearly empty, and
 * it never carries a number: the exact unit count is the maker's business, and
 * "only 3 left" is both a stock-level leak and a promise the shop may not keep.
 * Every low band shares one generic line instead.
 *
 * below 15  → the urgency line, translated by the caller
 * 15 or more → `null`: a normally stocked piece shows no stock badge at all
 * unknown    → `null`: nothing public to warn about
 */
function stockLabel(stock: number | null, label: string): string | null {
  if (stock === null) return null;
  return stock < 15 ? label : null;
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

/**
 * Rewrites the URL to the canonical product or variant path without a server
 * round-trip, keeping any locale prefix and dropping `?variant=`.
 */
function replaceVariantPath(
  productSlug: string,
  categorySlug: string,
  subcategorySlug: string,
  sku: string,
  includeVariant: boolean,
) {
  const url = new URL(window.location.href);
  url.searchParams.delete("variant");
  const segments = url.pathname.split("/");
  const collectionsIndex = segments.indexOf("collections");
  const prefix =
    collectionsIndex > 0 ? segments.slice(0, collectionsIndex).join("/") : "";
  const path = includeVariant
    ? getVariantPath(categorySlug, subcategorySlug, productSlug, sku)
    : getProductPath(categorySlug, subcategorySlug, productSlug);
  window.history.replaceState(
    null,
    "",
    `${prefix}${path}${url.search}${url.hash}`,
  );
}

/** Embla's slider API, exactly as `useEmblaCarousel` hands it back. */
type GallerySlider = NonNullable<UseEmblaCarouselType[1]>;
/** Every stacked square's slider, keyed by slot, so one call moves them all. */
type SquareSliders = RefObject<Map<number, GallerySlider>>;

/* -------------------------------------------------------------------------- */
/*  One square of the stacked gallery (phones and tablets).                    */
/*  Its own Embla slider, always parked on one photo of the run; dragging it   */
/*  reports where it landed and the page slides every other square by the same */
/*  amount, so the squares show consecutive photos and never repeat one.       */
/* -------------------------------------------------------------------------- */

function GallerySquare({
  photos,
  slot,
  index,
  maxBase,
  registry,
  alt,
  sizes,
  label,
  onSlide,
  onOpen,
}: {
  photos: CollectionProductImage[];
  /** Place in the stack: 1 is the square just under the big photo. */
  slot: number;
  /** The page's list of squares, so it can move them without re-rendering. */
  registry: SquareSliders;
  /** The photo this square must show right now. */
  index: number;
  /** Furthest photo the first square may sit on, so the stack never runs dry. */
  maxBase: number;
  alt: string;
  sizes: string;
  label: (position: number) => string;
  onSlide: (base: number) => void;
  onOpen: (position: number) => void;
}) {
  /* Read once at mount so a moving `index` never re-initialises the slider
     mid-glide (it would snap), and so the square opens on its own photo. */
  const [startIndex] = useState(index);
  const [viewportRef, emblaApi] = useEmblaCarousel({
    loop: false,
    align: "start",
    startIndex,
    /* Embla's default tween is 25 frames and reads as a snap; a longer one
       glides, which is what a linked row of squares needs to move as one. */
    duration: 40,
  });

  /* Publish ourselves: the page moves every square in one tick so the whole
     run glides together, instead of each square waiting for a re-render. */
  useEffect(() => {
    if (!emblaApi) return;
    const squares = registry.current;
    squares.set(slot, emblaApi);
    return () => {
      squares.delete(slot);
    };
  }, [emblaApi, registry, slot]);

  /* Ride along with the rest of the run — gliding, never jumping. */
  useEffect(() => {
    if (!emblaApi) return;
    if (emblaApi.selectedScrollSnap() !== index) emblaApi.scrollTo(index);
  }, [emblaApi, index]);

  /* Hand a drag back to the page, and spring back when there is no photo left
     for this square to move onto. */
  useEffect(() => {
    if (!emblaApi) return;

    const onSelect = () => {
      const landed = emblaApi.selectedScrollSnap();
      if (landed === index) return;

      const base = Math.min(Math.max(landed - slot, 0), maxBase);
      const target = base + slot;
      if (target !== landed) emblaApi.scrollTo(target, true);
      onSlide(base);
    };

    emblaApi.on("select", onSelect);
    return () => {
      emblaApi.off("select", onSelect);
    };
  }, [emblaApi, index, maxBase, onSlide, slot]);

  return (
    <div className="relative aspect-square w-full shrink-0 overflow-hidden rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-linear-to-br from-rose-100 dark:from-rose-500/15 via-rose-50 dark:via-rose-500/10 to-amber-50 dark:to-amber-500/10 sm:rounded-3xl">
      <div className="h-full overflow-hidden" ref={viewportRef}>
        <div className="flex h-full touch-pan-y select-none will-change-transform">
          {photos.map((photo, position) => (
            <div
              key={photo.id}
              className="relative h-full min-w-0 shrink-0 grow-0 basis-full"
            >
              <button
                type="button"
                tabIndex={position === index ? 0 : -1}
                onClick={() => onOpen(position)}
                aria-label={label(position)}
                className="absolute inset-0 cursor-zoom-in"
              >
                <Image
                  src={photo.url}
                  alt={photo.altText ?? alt}
                  fill
                  loading="lazy"
                  sizes={sizes}
                  className="object-cover"
                  draggable={false}
                />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Used when a variant carries no personalization settings (old cached payloads). */
const NO_PERSONALIZATION: CollectionPersonalization = {
  enabled: false,
  textEnabled: false,
  dateEnabled: false,
  required: false,
};

/** `datetime-local` value in the shopper's local time for a saved ISO date-time. */
function toLocalDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/* -------------------------------------------------------------------------- */
/*  /collections/[category]/[subcategory]/[product code]?variant=[sku]        */
/*  One variant per request: the URL's SKU picks what the server sends, so a  */
/*  shared link reopens exactly the variant it was copied from.               */
/* -------------------------------------------------------------------------- */

export default function CollectionProduct({
  code,
  initialData,
}: {
  code: string;
  initialData: CollectionProductResponse;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const locale = useLocale();
  const t = useTranslations("product");
  const productCode = initialData.product.code;
  const [product, setProduct] = useState<CollectionProductDetail | null>(
    initialData.product,
  );
  const [variant, setVariant] = useState<CollectionVariant | null>(
    initialData.variant,
  );
  const [variantRefs, setVariantRefs] = useState<CollectionVariantRef[]>(
    initialData.variants,
  );
  const [selection, setSelection] = useState<Record<string, string>>(() =>
    selectionForVariant(initialData.product.options, initialData.variant),
  );
  const [imageIndex, setImageIndex] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  /** Photo the full-screen viewer opened on — a square can differ from the run. */
  const [viewerIndex, setViewerIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);
  const [wishlistBusy, setWishlistBusy] = useState(false);
  /** In-memory personalization drafts per variant id — lost on refresh by design. */
  const [personalizationDrafts, setPersonalizationDrafts] = useState<
    Record<string, PersonalizationData | null>
  >({});
  const [personalizationOpen, setPersonalizationOpen] = useState(false);
  const [personalizationText, setPersonalizationText] = useState("");
  const [personalizationDate, setPersonalizationDate] = useState("");
  const [personalizationError, setPersonalizationError] = useState<
    string | null
  >(null);

  /** Saved ids for this tab; `unknown` keeps every heart locked until they land. */
  const { status: wishlistStatus, isSaved } = useWishlist();

  /** SKU on screen; changing it asks the API for that variant's data. */
  const [activeSku, setActiveSku] = useState(initialData.variant?.sku ?? "");
  /** `productCode|sku` already on screen — keeps a settled load from refetching. */
  const loadedKeyRef = useRef(
    `${productCode}|${initialData.variant?.sku ?? ""}`,
  );
  const initialRouteSyncedRef = useRef(false);

  useEffect(() => {
    if (!activeSku) return;
    const key = `${productCode}|${activeSku}`;
    if (loadedKeyRef.current === key) return;

    let cancelled = false;

    async function load() {
      setSwitching(true);
      setError(null);

      try {
        const res = await axios.get<CollectionProductResponse>(
          "/api/public/collections/product",
          { params: { code: productCode, variant: activeSku } },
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
          ? `${productCode}|${loaded.variant.sku}`
          : key;

        if (loaded.variant) {
          if (loaded.variant.sku !== activeSku) {
            setActiveSku(loaded.variant.sku);
          }
          replaceVariantPath(
            loaded.product.slug,
            loaded.product.category?.slug ?? "all",
            loaded.product.subcategory?.slug ?? "all",
            loaded.variant.sku,
            true,
          );
        }
      } catch (err) {
        if (cancelled) return;
        loadedKeyRef.current = `${productCode}|${variant?.sku ?? activeSku}`;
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
  }, [activeSku, productCode, t, variant?.sku]);

  /* The server already rendered the variant, so no fetch is needed on mount.
     Always put the shown variant's SKU in the address bar, so a shared link
     reopens this exact variant even if the featured variant changes later. */
  useEffect(() => {
    if (initialRouteSyncedRef.current) return;
    initialRouteSyncedRef.current = true;

    const sku = initialData.variant?.sku;
    if (!sku) return;

    replaceVariantPath(
      initialData.product.slug,
      initialData.product.category?.slug ?? "all",
      initialData.product.subcategory?.slug ?? "all",
      sku,
      true,
    );
  }, [initialData.product, initialData.variant]);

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

  /* Escape closes the personalization dialog, like the other popups. */
  useEffect(() => {
    if (!personalizationOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPersonalizationOpen(false);
        setPersonalizationError(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [personalizationOpen]);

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

  /* Narrow screens put the square photo beside a much taller data card, which
     leaves a long empty column. The rest of the variant's photos are stacked
     into it, so `photoSlots` counts the squares that actually fit — measured
     from the card, never guessed, so it holds for any product and any font. */
  const [photoSlots, setPhotoSlots] = useState(1);
  const galleryColumnRef = useRef<HTMLDivElement | null>(null);
  const detailsCardRef = useRef<HTMLDivElement | null>(null);
  const detailsFillerRef = useRef<HTMLDivElement | null>(null);
  const galleryStripRef = useRef<HTMLDivElement | null>(null);
  const buyRowRef = useRef<HTMLDivElement | null>(null);
  /** Read inside the slider's own listener, so it never re-binds. */
  const maxBaseRef = useRef(0);

  /* Main slider + its thumbnail strip, both Embla. Dragging the main slider
     updates the active thumbnail; tapping a thumbnail scrolls the main one. */
  const [emblaRef, emblaApi] = useEmblaCarousel({
    /* The squares under the photo ride along with this slider, so it must stop
       at the end of the run instead of looping back to the first photo. */
    loop: gallery.length > 1 && photoSlots < 2,
    align: "start",
    /* Matched to the stacked squares so one swipe moves every photo in step. */
    duration: 40,
  });
  const [thumbsRef, thumbsApi] = useEmblaCarousel({
    containScroll: "keepSnaps",
    dragFree: true,
    align: "start",
    duration: 40,
  });

  /** Every stacked square's slider, so one call moves the whole run. */
  const squareApisRef = useRef<Map<number, GallerySlider>>(new Map());

  /** Slide the stacked squares to the photos that belong with `base`.
   *
   *  This is called straight from the slider handlers — synchronously, before
   *  React re-renders — because the page is heavy enough that a re-render
   *  lands several frames later. Waiting for it made the big photo start
   *  gliding while the squares stood still and then jumped after it. */
  const moveSquares = useCallback(
    (base: number) => {
      const last = gallery.length - 1;
      squareApisRef.current.forEach((api, slot) => {
        const target = Math.min(base + slot, last);
        if (api.selectedScrollSnap() !== target) api.scrollTo(target);
      });
    },
    [gallery.length],
  );

  useEffect(() => {
    if (!emblaApi) return;

    const onSelect = () => {
      const next = emblaApi.selectedScrollSnap();

      /* Every square under the photo needs a photo of its own, so the run
         stops before the shortest one would run out. */
      if (next > maxBaseRef.current) {
        emblaApi.scrollTo(maxBaseRef.current);
        return;
      }

      moveSquares(next);
      setImageIndex(next);
      thumbsApi?.scrollTo(next);
    };

    emblaApi.on("select", onSelect);
    return () => {
      emblaApi.off("select", onSelect);
    };
  }, [emblaApi, moveSquares, thumbsApi]);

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

  /* How many squares fit beside the card. The details end where the filler
     starts and the buy row is pinned under it, so together they give the
     card's own bottom — a line that does not move when the photo column
     grows. The strip is reserved first: it always closes the column. */
  useEffect(() => {
    const column = galleryColumnRef.current;
    const card = detailsCardRef.current;
    const filler = detailsFillerRef.current;
    const buyRow = buyRowRef.current;
    const strip = galleryStripRef.current;
    if (!column || !card) return;

    const gap = 8; // mt-2 / gap-2 between the squares

    const measure = () => {
      const box = column.getBoundingClientRect();
      if (!box.width) return;

      /* Only the phone/tablet split stacks photos; the stacked and the wide
         layouts keep the one big slider. */
      const compact = window.matchMedia(
        "(min-width: 360px) and (max-width: 1023px)",
      ).matches;
      if (!compact) {
        setPhotoSlots(1);
        return;
      }

      const contentEnd = filler
        ? filler.getBoundingClientRect().top +
          (buyRow?.getBoundingClientRect().height ?? 0) +
          (Number.parseFloat(getComputedStyle(card).paddingBottom) || 0)
        : card.getBoundingClientRect().bottom;

      const stripBlock = strip ? strip.getBoundingClientRect().height + gap : 0;
      const available = contentEnd - box.top - stripBlock;
      const fits = Math.floor((available + gap) / (box.width + gap));
      const slots = Math.max(1, Math.min(gallery.length, fits));

      setPhotoSlots(slots);

      /* A narrower layout leaves fewer squares, so the run has to move back
         far enough that every square still has a photo. */
      const limit = Math.max(0, gallery.length - slots);
      if (emblaApi && emblaApi.selectedScrollSnap() > limit) {
        emblaApi.scrollTo(limit, true);
      }
    };

    const frame = window.requestAnimationFrame(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    observer.observe(card);
    window.addEventListener("resize", measure);

    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [gallery, emblaApi]);

  /* The squares show a run of consecutive photos, so the big slider may only
     travel far enough to keep the last one busy. */
  const maxBase = Math.max(0, gallery.length - Math.max(photoSlots, 1));
  const galleryBase = Math.min(imageIndex, maxBase);

  useEffect(() => {
    maxBaseRef.current = maxBase;
  }, [maxBase]);

  /** Move the whole run to `base`, clamped so no square ever runs dry. */
  const goTo = (base: number) => {
    const next = Math.min(Math.max(base, 0), maxBase);

    /* Every slider is told in the same tick, squares first, so they all start
       gliding together; state comes last because it is the slow part. */
    moveSquares(next);
    if (emblaApi && emblaApi.selectedScrollSnap() !== next) {
      emblaApi.scrollTo(next);
    }
    setImageIndex(next);
  };

  const openViewer = (position: number) => {
    setViewerIndex(Math.min(Math.max(position, 0), gallery.length - 1));
    setViewerOpen(true);
  };

  const activeImage = gallery[imageIndex] ?? gallery[0] ?? null;

  const price = variant?.price ?? null;
  const compareAt = variant?.compareAtPrice ?? null;
  const stock = variant?.stock ?? null;
  const soldOut = stock !== null && stock <= 0;
  /**
   * The availability pill is urgency-only: a normally stocked piece renders no
   * badge, so the row disappears instead of boasting "In stock". Unavailable and
   * sold-out states always show, because there is something the shopper must not
   * miss. `null` means "render nothing".
   */
  const availability =
    !variant || variant.status !== "active"
      ? t("unavailable")
      : soldOut
        ? t("outOfStock")
        : stockLabel(stock, t("lowStock"));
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

    setPersonalizationOpen(false);
    setPersonalizationError(null);
    setSwitching(true);
    setActiveSku(chosen.sku);
    replaceVariantPath(
      product.slug,
      product.category?.slug ?? "all",
      product.subcategory?.slug ?? "all",
      chosen.sku,
      true,
    );
  }

  const discount =
    compareAt !== null && price !== null && compareAt > price
      ? Math.round((1 - price / compareAt) * 100)
      : null;

  const displayName = variant?.name?.trim() || product?.name || code;

  const whatsappCategorySlug =
    product?.category?.slug ?? initialData.product.category?.slug ?? "all";
  const whatsappSubcategorySlug =
    product?.subcategory?.slug ??
    initialData.product.subcategory?.slug ??
    "all";
  const whatsappProductSlug = product?.slug ?? initialData.product.slug;
  const whatsappPath = variant
    ? getVariantPath(
        whatsappCategorySlug,
        whatsappSubcategorySlug,
        whatsappProductSlug,
        variant.sku,
      )
    : getProductPath(
        whatsappCategorySlug,
        whatsappSubcategorySlug,
        whatsappProductSlug,
      );
  const whatsappProductUrl = `${websiteLink}${localePath(locale, whatsappPath)}`;

  /* The WhatsApp opener gets the locale's greeting; the product name and id
     stay as the manager wrote them. */
  const whatsappMessage = `${t("whatsappIntro")}

${t("whatsappName")}: ${displayName}
${t("whatsappId")}: ${variant?.sku ?? product?.code ?? code}
${whatsappProductUrl}`;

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

  const personalizationConfig = variant?.personalization ?? NO_PERSONALIZATION;
  const personalizationAvailable = Boolean(
    variant && variant.status === "active" && personalizationConfig.enabled,
  );
  const personalizationDraft = variant
    ? (personalizationDrafts[variant.id] ?? null)
    : null;
  const hasPersonalizationDraft = Boolean(
    personalizationDraft &&
    (personalizationDraft.text || personalizationDraft.date),
  );

  function openPersonalizationModal() {
    if (!variant) return;
    const config = variant.personalization ?? NO_PERSONALIZATION;
    const saved = personalizationDrafts[variant.id] ?? null;
    setPersonalizationText(config.textEnabled ? (saved?.text ?? "") : "");
    setPersonalizationDate(
      config.dateEnabled ? toLocalDateTimeInput(saved?.date) : "",
    );
    setPersonalizationError(null);
    setPersonalizationOpen(true);
  }

  function closePersonalizationModal() {
    setPersonalizationOpen(false);
    setPersonalizationError(null);
  }

  function savePersonalization() {
    if (!variant) return;
    const text = personalizationConfig.textEnabled
      ? personalizationText.trim()
      : "";
    const rawDate = personalizationConfig.dateEnabled
      ? personalizationDate.trim()
      : "";

    if (text.length > PERSONALIZATION_TEXT_MAX) {
      setPersonalizationError(t("personalizeTextTooLong"));
      return;
    }

    if (personalizationConfig.required) {
      if (personalizationConfig.textEnabled && !text) {
        setPersonalizationError(t("personalizeTextRequiredError"));
        return;
      }
      if (personalizationConfig.dateEnabled && !rawDate) {
        setPersonalizationError(t("personalizeDateRequiredError"));
        return;
      }
    }

    let dateIso: string | null = null;
    if (rawDate) {
      const parsed = new Date(rawDate);
      if (Number.isNaN(parsed.getTime())) {
        setPersonalizationError(t("personalizeInvalidDate"));
        return;
      }
      dateIso = parsed.toISOString();
    }

    const next: PersonalizationData | null =
      text || dateIso ? { text: text || null, date: dateIso } : null;

    if (personalizationConfig.required && !next) {
      setPersonalizationError(t("personalizeRequiredError"));
      return;
    }

    setPersonalizationDrafts((prev) => {
      const copy = { ...prev };
      if (next) copy[variant.id] = next;
      else delete copy[variant.id];
      return copy;
    });
    setPersonalizationOpen(false);
    setPersonalizationError(null);
  }

  /**
   * Login-first add. A guest gets a 401 from the proxy-backed API; the item is
   * remembered in the URL and added the moment they return signed in. When the
   * variant requires personalization, Add to Cart opens the customization
   * modal first and the server rejects any add without a valid value.
   */
  async function addToCart() {
    if (!variant || variant.status !== "active" || soldOut || adding) return;

    const currentVariant = variant;
    const config = currentVariant.personalization ?? NO_PERSONALIZATION;
    const draft = personalizationDrafts[currentVariant.id] ?? null;

    if (
      config.enabled &&
      config.required &&
      !isPersonalizationComplete(draft, config)
    ) {
      openPersonalizationModal();
      return;
    }

    setAdding(true);

    try {
      await axios.post("/api/user/cart/items", {
        variantId: currentVariant.id,
        quantity: effectiveQuantity,
        ...(config.enabled && draft ? { personalization: draft } : {}),
      });

      /* The draft was used for this add; the next add asks for a new one. */
      setPersonalizationDrafts((prev) => {
        if (!(currentVariant.id in prev)) return prev;
        const next = { ...prev };
        delete next[currentVariant.id];
        return next;
      });
      window.dispatchEvent(new CustomEvent("cart:updated"));

      showAddedToCartToast({
        message: t("addedToCart"),
        viewCartLabel: t("viewCart"),
        onViewCart: () => router.push("/cart"),
      });
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : null;
      const code = axios.isAxiosError(err)
        ? (err.response?.data as { code?: string } | undefined)?.code
        : undefined;

      if (
        code === "PERSONALIZATION_REQUIRED" ||
        code === "PERSONALIZATION_INVALID"
      ) {
        openPersonalizationModal();
        toast.error(getApiErrorMessage(err, t("couldNotAdd")));
        return;
      }

      if (status === 401) {
        /* Sign in, then land back here with the item still queued. */
        const next = new URLSearchParams(searchParams.toString());
        next.delete("addCart");
        next.delete("qty");
        next.set("addCart", currentVariant.id);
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

  /* After signing in from the review CTA, come back to the variant on screen. */
  const reviewLoginCallbackUrl = variant
    ? getVariantPath(
        product?.category?.slug ?? initialData.product.category?.slug ?? "all",
        product?.subcategory?.slug ??
          initialData.product.subcategory?.slug ??
          "all",
        product?.slug ?? initialData.product.slug,
        variant.sku,
      )
    : pathname;

  return (
    <PageWrapper variant="hero" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <nav className="flex flex-wrap items-center gap-1 text-[11px] text-stone-500 dark:text-stone-400">
          <Link
            href="/"
            className="hover:text-rose-600 dark:hover:text-rose-400"
          >
            {t("home")}
          </Link>
          <ChevronRight className="h-3 w-3 text-stone-300 dark:text-stone-500" />
          <Link
            href="/collections"
            className="hover:text-rose-600 dark:hover:text-rose-400"
          >
            {t("collections")}
          </Link>
          {product?.category && (
            <>
              <ChevronRight className="h-3 w-3 text-stone-300 dark:text-stone-500" />
              <Link
                href={getCategoryPath(product.category.slug)}
                className="hover:text-rose-600 dark:hover:text-rose-400"
              >
                {product.category.name}
              </Link>
            </>
          )}
          {product?.subcategory && (
            <>
              <ChevronRight className="h-3 w-3 text-stone-300 dark:text-stone-500" />
              <Link
                href={getSubCategoryPath(
                  product.category?.slug ?? "all",
                  product.subcategory.slug,
                )}
                className="hover:text-rose-600 dark:hover:text-rose-400"
              >
                {product.subcategory.name}
              </Link>
            </>
          )}
          <ChevronRight className="h-3 w-3 text-stone-300 dark:text-stone-500" />
          <span className="font-semibold text-stone-700 dark:text-stone-200">
            {displayName}
          </span>
        </nav>
        <SectionDivider className="my-6" size={11} />

        {loading ? (
          <CustomLoader fullScreen={false} label={t("loadingProduct")} />
        ) : error || !product ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
              <AlertCircle className="h-5 w-5" />
            </div>
            <h1 className="mt-3 text-base font-semibold text-stone-900 dark:text-stone-100">
              {t("unavailableHeading")}
            </h1>
            <p className="mt-1 max-w-sm text-sm text-stone-600 dark:text-stone-300">
              {error}
            </p>
            <Link
              href="/collections"
              className="mt-4 inline-flex items-center gap-1 rounded-full bg-stone-900 dark:bg-stone-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-stone-800 dark:hover:bg-stone-600"
            >
              <ArrowLeft className="h-3 w-3" />
              {t("backToCollections")}
            </Link>
          </div>
        ) : (
          <>
            {/* Side by side from 360px up: the square photo simply keeps
                shrinking with its column, so a phone never opens on a
                full-screen photo and never needs a sideways scroll. Only
                the very narrowest screens fall back to photo-over-data,
                and then the photo is capped and centred instead of filling
                the width. */}
            <div className="grid grid-cols-1 gap-4 min-[360px]:grid-cols-[minmax(0,38%)_minmax(0,1fr)] sm:gap-5 sm:grid-cols-[minmax(0,42%)_minmax(0,1fr)] lg:grid-cols-2">
              {/* ---------------- Gallery — selected variant's photos ---------------- */}
              {/* A flex column that fills its cell: the squares run down from
                  the photo and the strip closes the column on the card's own
                  baseline. `photoSlots` (measured) says how many fit. */}
              <div
                ref={galleryColumnRef}
                className="mx-auto flex w-full min-w-0 max-w-[85%] flex-col min-[360px]:max-w-none"
              >
                <div className="relative shrink-0 overflow-hidden rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-linear-to-br from-rose-100 dark:from-rose-500/15 via-rose-50 dark:via-rose-500/10 to-amber-50 dark:to-amber-500/10 sm:rounded-3xl">
                  {gallery.length === 0 ? (
                    <div className="flex aspect-square items-center justify-center">
                      <Flower2 className="h-14 w-14 text-rose-300" />
                    </div>
                  ) : (
                    <div className="overflow-hidden" ref={emblaRef}>
                      <div className="flex touch-pan-y select-none will-change-transform">
                        {gallery.map((image, index) => (
                          <div
                            key={image.id}
                            className="relative aspect-square min-w-0 shrink-0 grow-0 basis-full"
                          >
                            <button
                              type="button"
                              onClick={() => openViewer(index)}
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
                                sizes="(min-width: 1024px) 50vw, (min-width: 640px) 42vw, (min-width: 360px) 40vw, 75vw"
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
                      onClick={() => openViewer(imageIndex)}
                      aria-label={t("viewPhotoFullSingle")}
                      className="absolute top-3 right-3 z-10 cursor-pointer rounded-full bg-white/90 dark:bg-stone-900/90 p-1.5 text-stone-700 dark:text-stone-200 shadow-md ring-1 ring-stone-200/60 dark:ring-stone-700/60 transition-colors hover:bg-white dark:hover:bg-stone-800"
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
                        className="absolute top-1/2 left-2 z-10 -translate-y-1/2 cursor-pointer rounded-full bg-white/90 dark:bg-stone-900/90 p-1.5 text-stone-700 dark:text-stone-200 shadow-md transition-colors hover:bg-white dark:hover:bg-stone-800"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={t("nextImage")}
                        onClick={() => emblaApi?.scrollNext()}
                        className="absolute top-1/2 right-2 z-10 -translate-y-1/2 cursor-pointer rounded-full bg-white/90 dark:bg-stone-900/90 p-1.5 text-stone-700 dark:text-stone-200 shadow-md transition-colors hover:bg-white dark:hover:bg-stone-800"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                      <span className="absolute right-2 bottom-2 z-10 rounded-full bg-stone-900/70 px-2 py-0.5 text-[10px] font-semibold text-white">
                        {imageIndex + 1} / {gallery.length}
                      </span>
                    </>
                  )}
                </div>

                {/* Phones and tablets: the data card runs well past the square
                    photo, so the run of photos carries on down the otherwise
                    empty column. Every square is linked to the others — slide
                    one and the rest follow — so no two ever show the same
                    photo, and a single-photo variant stacks nothing at all. */}
                {photoSlots > 1 && (
                  <div className="mt-2 flex flex-col gap-2 lg:hidden">
                    {Array.from({ length: photoSlots - 1 }, (_, offset) => {
                      const slot = offset + 1;
                      return (
                        <GallerySquare
                          key={gallery[offset]?.id ?? slot}
                          photos={gallery}
                          slot={slot}
                          index={Math.min(
                            galleryBase + slot,
                            gallery.length - 1,
                          )}
                          maxBase={maxBase}
                          registry={squareApisRef}
                          alt={product.name}
                          sizes="(min-width: 640px) 42vw, 38vw"
                          label={(position) =>
                            t("viewPhotoFull", { index: position + 1 })
                          }
                          onSlide={goTo}
                          onOpen={openViewer}
                        />
                      );
                    })}
                  </div>
                )}

                {gallery.length > 1 && (
                  <div
                    ref={(node) => {
                      galleryStripRef.current = node;
                      if (typeof thumbsRef === "function") thumbsRef(node);
                    }}
                    className={`overflow-hidden ${
                      photoSlots > 1 ? "mt-auto lg:mt-2" : "mt-2"
                    }`}
                  >
                    <div className="flex touch-pan-y gap-2 pb-1 will-change-transform">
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
                          className={`relative h-11 w-11 shrink-0 cursor-pointer overflow-hidden rounded-lg border-2 transition-colors sm:h-16 sm:w-16 sm:rounded-xl ${
                            index === imageIndex
                              ? "border-rose-400 dark:border-rose-500/50"
                              : "border-transparent hover:border-rose-200 dark:hover:border-rose-500/30"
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
                ref={detailsCardRef}
                aria-busy={switching}
                className={`flex flex-col rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white/85 dark:bg-stone-900/85 p-3 backdrop-blur-sm transition-opacity sm:rounded-3xl sm:p-5 ${
                  switching ? "opacity-70" : ""
                }`}
              >
                <div className="mt-2 flex items-start justify-between gap-3">
                  <h1 className="min-w-0 text-base font-semibold leading-snug tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl sm:leading-tight lg:text-3xl">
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
                      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-500 dark:text-stone-400 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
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
                  average={variant?.reviews.average ?? product.reviews.average}
                  count={variant?.reviews.count ?? product.reviews.count}
                  oneReview={t("oneReview")}
                  manyReviews={t("manyReviews")}
                  noReviewsYet={t("noReviewsYet")}
                />

                {/* Public social proof: compact on screen, exact on the tooltip. */}
                {product.wishlistCount > 0 && (
                  <p
                    className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400"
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
                  <span className="mt-2 inline-block self-start rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                    {t("featured")}
                  </span>
                )}

                {brief && (
                  <p className="mt-3 line-clamp-3 text-[13px] leading-relaxed text-stone-600 dark:text-stone-300 sm:line-clamp-none sm:text-sm">
                    {brief}
                  </p>
                )}

                {/* Price */}
                <div className="mt-4 flex flex-wrap items-end gap-2">
                  <p className="text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-300 sm:text-3xl">
                    {price === null ? (
                      t("priceOnRequest")
                    ) : (
                      <PriceWithSmallDecimals value={price} />
                    )}
                  </p>
                  {compareAt !== null && compareAt > (price ?? 0) && (
                    <p className="text-sm text-stone-400 dark:text-stone-500 line-through tabular-nums">
                      {formatCurrency(compareAt)}
                    </p>
                  )}
                  {discount !== null && (
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      {t("savePercent", { percent: discount })}
                    </span>
                  )}
                </div>

                {/* Availability — urgency only, nothing for a healthy shelf */}
                {(availability || variant?.isFeatured) && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                    {availability && (
                      <span
                        className={`rounded-full px-2 py-0.5 font-semibold ${
                          variant && !soldOut && variant.status === "active"
                            ? "border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : "border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400"
                        }`}
                      >
                        {availability}
                      </span>
                    )}
                    {variant?.isFeatured && (
                      <span className="rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-2 py-0.5 font-semibold text-rose-600 dark:text-rose-400">
                        {t("bestseller")}
                      </span>
                    )}
                  </div>
                )}

                {/* Options — pick values, the chosen variant is fetched by SKU */}
                {options.length > 0 && (
                  <div className="mt-4 space-y-3 border-t border-stone-100 dark:border-stone-800 pt-4">
                    {options.map((option) => {
                      const selectedValueId = selection[option.id];

                      return (
                        <div key={option.id}>
                          <p className="text-[11px] text-stone-500 dark:text-stone-400">
                            <span className="font-semibold tracking-wide text-stone-700 dark:text-stone-200 capitalize">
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
                                      ? "border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 "
                                      : available
                                        ? "cursor-pointer border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 hover:border-rose-100 dark:hover:border-rose-500/20 hover:text-stone-900 dark:hover:text-stone-100"
                                        : "cursor-not-allowed border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/60 text-stone-300 dark:text-stone-500 line-through"
                                  }`}
                                >
                                  {value.value}
                                  {soldOutChoice && (
                                    <span className="ml-1 text-[9px] font-normal text-stone-400 dark:text-stone-500">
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

                {/* Absorbs the card's leftover height, so the buy row sits at the
                    end of the div — its buttons line up with the 1:1 photo. */}
                <div ref={detailsFillerRef} className="mt-4 flex-1" />

                <div
                  ref={buyRowRef}
                  className="border-t border-stone-100 dark:border-stone-800 pt-4"
                >
                  {personalizationAvailable && variant && (
                    <button
                      type="button"
                      onClick={openPersonalizationModal}
                      className="mb-3 flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-3 py-2.5 text-left transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                    >
                      <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-stone-800 dark:text-stone-100">
                        <Palette
                          className="h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400"
                          aria-hidden
                        />
                        <span className="truncate">
                          {t("personalizeTitle")}
                        </span>
                        {personalizationConfig.required && (
                          <span className="shrink-0 rounded-full border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-rose-600 dark:text-rose-400 uppercase">
                            {t("personalizeRequired")}
                          </span>
                        )}
                      </span>
                      {hasPersonalizationDraft && (
                        <Check
                          className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                          aria-label={t("personalizeDone")}
                        />
                      )}
                    </button>
                  )}
                  {/* Narrow: heart (or stepper) and WhatsApp share one line,
                      the buy button runs full width underneath. From md up,
                      where there is a real second column: stepper | buy |
                      WhatsApp on a single line. Sold out replaces the stepper
                      with the heart, and the two squares split that line 50/50
                      so the row still reads as one full-width bar. */}
                  <div className="flex flex-col items-stretch gap-2.5 md:flex-row md:gap-2">
                    <div className="flex items-stretch justify-between gap-2 md:contents">
                      {soldOut ? (
                        <WishlistHeart
                          saved={savedToWishlist}
                          locked={wishlistLocked}
                          onClick={() => void toggleWishlist()}
                          large
                          wide
                          saveLabel={t("saveToWishlist")}
                          removeLabel={t("removeFromWishlist")}
                        />
                      ) : (
                        <div className="flex min-w-0 flex-1 items-center justify-between rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 md:w-auto md:flex-none">
                          <button
                            type="button"
                            onClick={() => changeQuantity(-1)}
                            disabled={effectiveQuantity <= minOrder}
                            aria-label={t("decreaseQuantity")}
                            className="inline-flex h-11 w-12 cursor-pointer items-center justify-center rounded-l-xl text-stone-600 dark:text-stone-300 transition-colors hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40 md:h-10 md:w-9"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="inline-flex h-11 flex-1 items-center justify-center border-x border-stone-100 dark:border-stone-800 text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100 md:h-10 md:w-9 md:flex-none">
                            {effectiveQuantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => changeQuantity(1)}
                            disabled={effectiveQuantity >= quantityCeiling}
                            aria-label={t("increaseQuantity")}
                            className="inline-flex h-11 w-12 cursor-pointer items-center justify-center rounded-r-xl text-stone-600 dark:text-stone-300 transition-colors hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40 md:h-10 md:w-9"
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
                        className={`inline-flex h-11 cursor-pointer items-center justify-center rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 transition-colors hover:border-emerald-300 dark:hover:border-emerald-500/40 hover:bg-emerald-100 dark:hover:bg-emerald-500/15 md:order-3 md:h-10 md:w-10 ${
                          soldOut ? "flex-1 md:flex-none" : "w-11 shrink-0"
                        }`}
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
                      className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-rose-500 px-3 py-2.5 text-sm font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60 md:order-2 md:w-auto md:min-w-0 md:flex-1 md:py-2"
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
                    <p className="mt-2 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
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
                    <p className="mt-2 flex items-start gap-1.5 rounded-xl border border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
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
                <div className="rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white/85 dark:bg-stone-900/85 p-5 backdrop-blur-sm sm:rounded-3xl">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
                      {t("aboutItem")}
                    </h2>
                    {variant?.description?.trim() &&
                      selectedValueLabels.length > 0 && (
                        <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
                          {selectedValueLabels.join(" / ")}
                        </span>
                      )}
                  </div>
                  {description && (
                    <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-stone-600 dark:text-stone-300">
                      {description}
                    </p>
                  )}

                  {/* Quiet identifier for people who come looking for it. */}
                  {variant && (
                    <p className="mt-4 border-t border-stone-100 dark:border-stone-800 pt-3 text-[10px] text-stone-500">
                      {t("productId")}:{" "}
                      <span className="font-medium text-stone-500 dark:text-stone-400">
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
            <div className="mt-3 rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white/85 dark:bg-stone-900/85 p-5 backdrop-blur-sm sm:rounded-3xl">
              <h2 className="text-lg font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-xl">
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
                <SpecRow
                  label={t("specDelivery")}
                  value={formatCurrency(
                    variant?.deliveryCharges ?? product.deliveryCharges,
                  )}
                />
              </dl>
            </div>

            {/* Reviews for the version on screen — summary, approved cards and the
composer, all swapped together when the shopper picks another piece. */}
            <SectionDivider className="mx-auto max-w-7xl py-8" />

            <ProductReviews
              key={variant?.id ?? "none"}
              variantId={variant?.id ?? null}
              variantName={
                selectedValueLabels.join(" / ") || variant?.name || null
              }
              canReview={variant?.status === "active"}
              loginCallbackUrl={reviewLoginCallbackUrl}
            />

            <div className="mt-8 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white/80 dark:bg-stone-900/80 px-4 py-3 text-[11px] text-stone-500 dark:text-stone-400 backdrop-blur-sm">
              <Link
                href={
                  product.category
                    ? getCategoryPath(product.category.slug)
                    : "/collections"
                }
                className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300"
              >
                <ArrowLeft className="h-3 w-3" />
                {product.category?.name
                  ? t("backTo", { name: product.category.name })
                  : t("backToCollections")}
              </Link>
              <Link
                href="/collections"
                className="font-semibold text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100"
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
          index={viewerIndex}
          onIndexChange={(next) => {
            setViewerIndex(next);
            goTo(next);
          }}
          title={product?.name}
        />

        {personalizationOpen &&
          variant &&
          personalizationAvailable &&
          typeof document !== "undefined" &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="personalization-modal-title"
              className="fixed inset-0 z-80 flex items-center justify-center bg-white/80 dark:bg-stone-900/80 p-4"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) {
                  closePersonalizationModal();
                }
              }}
            >
              <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white dark:bg-stone-900 p-5 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 dark:ring-stone-700 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2
                      id="personalization-modal-title"
                      className="flex flex-wrap items-center gap-2 text-base font-semibold text-stone-900 dark:text-stone-100"
                    >
                      {t("personalizeTitle")}
                      {personalizationConfig.required && (
                        <span className="rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-rose-600 dark:text-rose-400 uppercase">
                          {t("personalizeRequired")}
                        </span>
                      )}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
                      {personalizationConfig.required
                        ? t("personalizeRequiredIntro")
                        : t("personalizeIntro")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={closePersonalizationModal}
                    aria-label={t("personalizeCancel")}
                    className="shrink-0 cursor-pointer rounded-full p-1.5 text-stone-400 dark:text-stone-500 transition-colors hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-700 dark:hover:text-stone-200"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </div>

                <div className="mt-4 space-y-3">
                  {personalizationConfig.textEnabled && (
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="personalization-text"
                          className="text-xs font-semibold text-stone-700 dark:text-stone-200"
                        >
                          {t("personalizeTextLabel")}
                        </label>
                        <span className="text-[10px] tabular-nums text-stone-400 dark:text-stone-500">
                          {personalizationText.length}/
                          {PERSONALIZATION_TEXT_MAX}
                        </span>
                      </div>
                      <textarea
                        id="personalization-text"
                        rows={4}
                        maxLength={PERSONALIZATION_TEXT_MAX}
                        value={personalizationText}
                        onChange={(event) => {
                          setPersonalizationText(event.target.value);
                          if (personalizationError) {
                            setPersonalizationError(null);
                          }
                        }}
                        placeholder={t("personalizeTextPlaceholder")}
                        className="mt-1.5 w-full resize-y rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2 text-sm text-stone-900 dark:text-stone-100 transition-colors placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:border-rose-300 dark:focus:border-rose-500/40 focus:ring-2 focus:ring-rose-100 dark:focus:ring-rose-500/20 focus:outline-none"
                      />
                    </div>
                  )}

                  {personalizationConfig.dateEnabled && (
                    <div>
                      <label
                        htmlFor="personalization-date"
                        className="text-xs font-semibold text-stone-700 dark:text-stone-200"
                      >
                        {t("personalizeDateLabel")}
                      </label>
                      <input
                        id="personalization-date"
                        type="datetime-local"
                        value={personalizationDate}
                        onChange={(event) => {
                          setPersonalizationDate(event.target.value);
                          if (personalizationError) {
                            setPersonalizationError(null);
                          }
                        }}
                        className="mt-1.5 w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2 text-sm text-stone-900 dark:text-stone-100 transition-colors focus:border-rose-300 dark:focus:border-rose-500/40 focus:ring-2 focus:ring-rose-100 dark:focus:ring-rose-500/20 focus:outline-none"
                      />
                    </div>
                  )}

                  <p className="rounded-xl border border-dashed border-stone-200 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-800/70 px-3 py-2 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
                    {t("personalizeNote")}
                  </p>

                  {personalizationError && (
                    <p className="flex items-start gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                      <AlertCircle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                        aria-hidden
                      />
                      <span>{personalizationError}</span>
                    </p>
                  )}
                </div>

                <div className="mt-5 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={closePersonalizationModal}
                    className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60"
                  >
                    {t("personalizeCancel")}
                  </button>
                  <button
                    type="button"
                    onClick={savePersonalization}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden />
                    {t("personalizeSave")}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )}
      </div>
    </PageWrapper>
  );
}

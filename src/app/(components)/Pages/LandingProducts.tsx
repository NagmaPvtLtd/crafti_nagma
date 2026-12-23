"use client";

import { useEffect, useState } from "react";
import axios from "axios";
import useEmblaCarousel from "embla-carousel-react";
import { useTranslations } from "next-intl";
import { Flower2 } from "lucide-react";

import type {
  LandingCollectionsResponse,
  LandingProduct,
} from "../../../types/Collection.types";
import { formatRating } from "../../../utils/Review/formatRating.util";
import { LANDING_STRIP_SLOTS } from "../../../utils/Product/landingProducts.constants";
import { Link } from "../../../i18n/routing";
import { Stars } from "../utils/ReviewBits";
import HoverSlideGallery from "../utils/HoverSlideGallery";

/* -------------------------------------------------------------------------- */
/*  Landing product strip — a slow, endless loop of product photos.            */
/*                                                                            */
/*  The landing endpoint does the picking: every featured product first, then  */
/*  a random draw of non-featured products up to the 20 slots. This component  */
/*  only renders that order.                                                   */
/* -------------------------------------------------------------------------- */

/** One card's travel, in milliseconds — slow enough to read, fast enough to live. */
const CARD_INTERVAL_MS = 2600;

type StripItem = {
  id: string;
  name: string;
  briefDescription: string | null;
  imageUrl: string | null;
  imageUrls: string[];
  reviews: { average: number; count: number };
  /** Product page URL. The page opens on the same display variant by itself. */
  href: string;
};

/**
 * Builds one slide's model from a landing product. The link is `href` — the
 * clean product URL, like the collections cards. The product page picks the
 * same display variant (featured, then plain pack) on its own.
 */
function toStripItem(product: LandingProduct): StripItem {
  return {
    id: product.id,
    name: product.name,
    briefDescription: product.briefDescription,
    imageUrl: product.imageUrl,
    imageUrls: product.imageUrls ?? [],
    reviews: product.reviews,
    href: product.href,
  };
}

/*
 * The page mounts two strips (the phone one inside the hero, the desktop one
 * below the divider), and React mounts each effect twice in development. One
 * shared in-flight request means those four mounts hit the landing endpoint
 * once, and both layouts show the same random draw. It clears when settled, so
 * a later navigation still gets a fresh pick.
 */
let inFlightItems: Promise<StripItem[]> | null = null;

function loadLandingItems(): Promise<StripItem[]> {
  if (inFlightItems) return inFlightItems;

  inFlightItems = axios
    .get<LandingCollectionsResponse>(
      "/api/public/landing-page/slider-hero-products",
    )
    .then((res) =>
      res.data.products.slice(0, LANDING_STRIP_SLOTS).map(toStripItem),
    )
    .catch(() => []);

  void inFlightItems.finally(() => {
    inFlightItems = null;
  });

  return inFlightItems;
}

type LandingProductsProps = {
  /**
   * Fired once the strip knows whether it has cards to show. The desktop
   * placement on the landing page reads it to take the dividers around the
   * strip away together with the strip itself, instead of framing a gap.
   */
  onItemsChange?: (hasItems: boolean) => void;
};

/**
 * A slow, looping Embla strip of small product cards.
 *
 * The loop is carried by `loop` plus a gentle autoplay timer that advances one
 * slide at a time and pauses while the shopper presses, hovers or drags the
 * strip, so a card is never whisked away mid-tap. Photos are 56px (68px from
 * `sm`), so the strip reads as a shelf and never takes over the page.
 * Classic autoplay is used rather than Embla's Tween plugin because the repo
 * ships only `embla-carousel-react`. The API failures are silent on purpose:
 * a decorative strip that cannot load simply is not there.
 */
export default function LandingProducts({
  onItemsChange,
}: LandingProductsProps = {}) {
  const t = useTranslations("homeStrip");
  const [items, setItems] = useState<StripItem[] | null>(null);

  const [emblaRef, emblaApi] = useEmblaCarousel({
    loop: true,
    align: "start",
    containScroll: false,
    dragFree: true,
  });

  /* ------------------------------- data ------------------------------- */
  useEffect(() => {
    let cancelled = false;

    /* The endpoint already ordered and deduplicated the cards; the loader's
       slice is only a guard against a payload larger than this strip mounts. */
    void loadLandingItems().then((picked) => {
      if (!cancelled) setItems(picked);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  /* Let the page know whether there is a strip worth framing. An empty or
     failed load reports false, so the page drops the strip's dividers too. */
  useEffect(() => {
    if (!items) return;
    onItemsChange?.(items.length > 0);
  }, [items, onItemsChange]);

  /* ----------------------------- autoplay ----------------------------- */
  useEffect(() => {
    if (!emblaApi || !items || items.length < 4) return;

    const api = emblaApi;
    let timer = window.setInterval(() => {
      api.scrollNext();
    }, CARD_INTERVAL_MS);

    /* Pausing keeps a card under the shopper's finger while they browse. */
    function pause() {
      window.clearInterval(timer);
    }

    function play() {
      pause();
      timer = window.setInterval(() => {
        api.scrollNext();
      }, CARD_INTERVAL_MS);
    }

    function onVisibility() {
      if (document.hidden) pause();
      else play();
    }

    const root = api.rootNode();
    root.addEventListener("pointerenter", pause);
    root.addEventListener("pointerleave", play);
    root.addEventListener("pointerdown", pause);
    root.addEventListener("pointerup", play);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      pause();
      root.removeEventListener("pointerenter", pause);
      root.removeEventListener("pointerleave", play);
      root.removeEventListener("pointerdown", pause);
      root.removeEventListener("pointerup", play);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [emblaApi, items]);

  /* A failed or empty catalogue hides the strip instead of leaving a gap. */
  if (!items || items.length === 0) return null;

  return (
    <div className="relative">
      {/* Fade the strip into the page on both ends: white → transparent. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 z-10 w-6 bg-linear-to-r from-white dark:from-stone-900 to-transparent sm:w-20"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6 bg-linear-to-l from-white dark:from-stone-900 to-transparent sm:w-20"
      />

      <div
        className="overflow-hidden py-2"
        ref={emblaRef}
        role="region"
        aria-roledescription="carousel"
        aria-label={t("label")}
      >
        <div className="flex touch-pan-y select-none">
          {items.map((item) => (
            <div
              key={item.id}
              className="min-w-0 shrink-0 grow-0 basis-1/2 pl-2 first:pl-0 sm:basis-1/3 sm:pl-2.5 lg:basis-1/4 xl:basis-1/5"
            >
              <StripCard item={item} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * One small product card: a square photo, the name, a one-line, truncated
 * brief description and — always, so every card stacks the same way — the
 * rating underneath. A product without reviews still shows five empty stars
 * and "No reviews yet" instead of dropping the line.
 *
 * `draggable={false}` stops the browser's native image drag from taking the
 * pointer away from Embla while the shopper is swiping the strip.
 */
function StripCard({ item }: { item: StripItem }) {
  const t = useTranslations("homeStrip");
  const images =
    item.imageUrls?.length > 0
      ? item.imageUrls
      : item.imageUrl
        ? [item.imageUrl]
        : [];

  return (
    <Link
      href={item.href}
      className="group flex items-center gap-2 rounded-xl border border-rose-100 dark:border-rose-500/20 bg-white dark:bg-stone-900 p-1.5 shadow-sm transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50/40 dark:hover:bg-rose-500/10 sm:gap-2.5 sm:p-2"
    >
      <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-linear-to-b from-rose-100 dark:from-rose-500/15 via-rose-50 dark:via-rose-500/10 to-white dark:to-stone-950 sm:h-17 sm:w-17">
        {images.length > 0 ? (
          <HoverSlideGallery
            images={images}
            alt=""
            sizes="(max-width: 640px) 20vw, 88px"
            imageClassName="object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Flower2 className="h-5 w-5 text-rose-300" />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[10px] leading-snug font-semibold text-stone-900 dark:text-stone-100 sm:text-[11px]">
          {item.name}
        </p>

        {item.briefDescription && (
          <p
            title={item.briefDescription}
            className="mt-0.5 truncate text-[10px] leading-snug font-medium text-stone-500 dark:text-stone-400 sm:text-[11px]"
          >
            {item.briefDescription}
          </p>
        )}

        <span
          className="mt-1 flex min-w-0 items-center gap-1 text-[10px] font-medium text-stone-500 dark:text-stone-400 tabular-nums sm:text-[11px]"
          aria-label={
            item.reviews.count > 0
              ? t("ratingLabel", {
                  average: formatRating(item.reviews.average),
                  count: item.reviews.count,
                })
              : t("noReviews")
          }
        >
          <Stars
            value={item.reviews.average}
            size={10}
            muted={item.reviews.count === 0}
          />
          <span className="truncate">
            {item.reviews.count > 0
              ? `${formatRating(item.reviews.average)} (${item.reviews.count})`
              : t("noReviews")}
          </span>
        </span>
      </div>
    </Link>
  );
}

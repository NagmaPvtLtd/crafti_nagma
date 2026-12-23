"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "../../../i18n/routing";
import axios from "axios";
import useEmblaCarousel from "embla-carousel-react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Flower2,
  LayoutGrid,
  Search,
  Sparkles,
} from "lucide-react";

import CustomLoader from "../CustomLoader";
import PageWrapper from "../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../utils/SectionDiv";
import { inputClass } from "../utils/Form/fieldStyles";
import SearchCountdownButton from "../utils/SearchCountdownButton";
import CollectionCard from "./CollectionCard";
import CategoryCard from "./CategoryCard";
import type { CollectionsResponse } from "../../../types/Collection.types";
import { useRouter } from "../../../i18n/routing";

/* -------------------------------------------------------------------------- */
/*  /collections — featured carousel, category thumbnails, search & product    */
/*  grid that reveals the next batch as the shopper scrolls.                   */
/* -------------------------------------------------------------------------- */

const GRID_BATCH = 8;

export default function Collections({
  initialData = null,
}: {
  initialData?: CollectionsResponse | null;
}) {
  const router = useRouter();
  const t = useTranslations("collections");

  const [data, setData] = useState<CollectionsResponse | null>(initialData);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(GRID_BATCH);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const [emblaRef, emblaApi] = useEmblaCarousel({
    align: "start",
    containScroll: "trimSnaps",
    dragFree: true,
  });
  const [catRef, catApi] = useEmblaCarousel({
    align: "start",
    containScroll: "trimSnaps",
    dragFree: true,
  });

  useEffect(() => {
    if (initialData) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await axios.get<CollectionsResponse>(
          "/api/public/collections",
        );
        if (!cancelled) setData(res.data);
      } catch {
        if (!cancelled) setError(t("loadError"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [t, initialData]);

  const featured = data?.featured ?? [];
  /* A category with nothing inside it is not worth a shelf. */
  const categories = useMemo(
    () =>
      (data?.categories ?? []).filter(
        (category) => category.totalProductCount > 0,
      ),
    [data],
  );
  const products = useMemo(() => data?.products ?? [], [data]);

  useEffect(() => {
    const reset = () => setVisibleCount(GRID_BATCH);
    reset();
  }, [data]);

  /* The next batch is revealed well before the shopper reaches the end, so
     scrolling never waits on a request or a spinner. */
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        setVisibleCount((count) =>
          Math.min(count + GRID_BATCH, products.length),
        );
      },
      { rootMargin: "800px 0px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [products.length, visibleCount]);

  const scrollFeatured = useCallback(
    (direction: -1 | 1) => {
      if (!emblaApi) return;
      if (direction === -1) emblaApi.scrollPrev();
      else emblaApi.scrollNext();
    },
    [emblaApi],
  );

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    const term = query.trim();
    router.push(term ? `/search?q=${encodeURIComponent(term)}` : "/search");
  }

  /* Pausing after typing runs the search too — Enter is never required. The
     ring around the Enter key is that pause, made visible: it drains for
     SEARCH_DEBOUNCE_MS and calls this the moment it closes. */
  const runSearch = useCallback(() => {
    const term = query.trim();
    if (!term) return;
    router.push(`/search?q=${encodeURIComponent(term)}`);
  }, [query, router]);

  const visibleProducts = products.slice(0, visibleCount);

  return (
    <PageWrapper variant="hero" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <SectionEyebrow>{t("browseEyebrow")}</SectionEyebrow>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
          {t("ourCollection")}
        </h1>

        <SectionDivider className="my-6" size={11} />

        {loading ? (
          <div className="pb-16">
            <CustomLoader fullScreen={false} label={t("loadingCatalogue")} />
          </div>
        ) : error ? (
          <div className="pb-16">
            <div className="rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 px-5 py-6 text-sm text-rose-700 dark:text-rose-300">
              {error}
            </div>
          </div>
        ) : (
          <>
            {/* ---------------- 1. Featured ---------------- */}
            {featured.length > 0 && (
              <section className="relative">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-0">
                    <SectionEyebrow>{t("featuredEyebrow")}</SectionEyebrow>
                    <h2 className="mt-1 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl">
                      {t("featuredTitle")}
                    </h2>
                    <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                      {t("featuredBody")}
                    </p>
                  </div>

                  {featured.length > 1 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => scrollFeatured(-1)}
                        aria-label={t("previousFeatured")}
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollFeatured(1)}
                        aria-label={t("nextFeatured")}
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>

                <div
                  className="-mx-4 -my-7 overflow-hidden px-4 py-7"
                  ref={emblaRef}
                >
                  <div className="-ml-3 flex touch-pan-y select-none">
                    {featured.map((product, index) => (
                      <div
                        key={product.id}
                        className="min-w-0 shrink-0 grow-0 basis-[47%] pl-3 sm:basis-1/3 lg:basis-1/4 xl:basis-1/5"
                      >
                        <CollectionCard
                          product={product}
                          eager={index < 4}
                          smallPriceDecimals
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {featured.length > 0 && categories.length > 0 && (
              <SectionDivider className="my-8" size={11} />
            )}

            {/* ---------------- 2. Categories ---------------- */}
            {categories.length > 0 && (
              <section className="relative">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-0">
                    <SectionEyebrow>{t("categoriesEyebrow")}</SectionEyebrow>
                    <h2 className="mt-1 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl">
                      {t("categoriesTitle")}
                    </h2>
                    <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                      {t("categoriesBody")}
                    </p>
                  </div>

                  {categories.length > 2 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => catApi?.scrollPrev()}
                        aria-label={t("previousCategories")}
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => catApi?.scrollNext()}
                        aria-label={t("nextCategories")}
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>

                <div
                  className="-mx-4 -my-7 overflow-hidden px-4 py-7"
                  ref={catRef}
                >
                  <div className="-ml-2.5 flex touch-pan-y select-none">
                    {categories.map((category) => (
                      <div
                        key={category.id}
                        className="min-w-0 shrink-0 grow-0 basis-[44%] pl-2.5 sm:basis-[30%] md:basis-1/4 lg:basis-1/5 xl:basis-[16%]"
                      >
                        <CategoryCard category={category} />
                      </div>
                    ))}

                    {/* The last slide points at the categories-only page, so
                        every shelf stays one quiet click away. */}
                    <div
                      key="all-categories"
                      className="min-w-0 shrink-0 grow-0 basis-[44%] pl-2.5 sm:basis-[30%] md:basis-1/4 lg:basis-1/5 xl:basis-[16%]"
                    >
                      <Link
                        href="/categories"
                        className="group flex h-full flex-col rounded-(--card-radius) border border-dashed border-rose-200/80 dark:border-rose-500/30 bg-rose-50/40 dark:bg-rose-500/10 transition-colors [--card-radius:1rem] hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                      >
                        <div className="flex aspect-square flex-col items-center justify-center gap-2 rounded-t-(--card-radius) px-3 text-center">
                          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 text-rose-500 dark:text-rose-400 transition-transform group-hover:scale-105">
                            <LayoutGrid className="h-4 w-4" />
                          </span>
                          <span className="text-xs font-semibold text-stone-800 dark:text-stone-100 group-hover:text-rose-600 dark:group-hover:text-rose-400">
                            {t("allCategories")}
                          </span>
                          <span className="text-[10px] leading-relaxed text-stone-500 dark:text-stone-400">
                            {t("allCategoriesBody")}
                          </span>
                        </div>
                        <div className="p-2.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-semibold tracking-wide text-rose-600 dark:text-rose-400 uppercase">
                              {t("seeAll")}
                            </span>
                            <ArrowRight className="h-3 w-3 shrink-0 text-rose-500 dark:text-rose-400 transition-transform group-hover:translate-x-0.5" />
                          </div>
                        </div>
                      </Link>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {categories.length > 0 && (
              <SectionDivider className="my-8" size={11} />
            )}

            {/* ---------------- 3. Search + product grid ---------------- */}
            <section className="relative" id="all-products">
              <div className="mb-4">
                <SectionEyebrow>{t("allProductsEyebrow")}</SectionEyebrow>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl">
                  {t("allProductsTitle")}
                </h2>
              </div>

              <form onSubmit={submitSearch} className="relative w-full">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("searchPlaceholder")}
                  aria-label={t("searchProducts")}
                  className={`${inputClass(false)} rounded-full py-3 pr-12 pl-10 text-sm`}
                />
                <SearchCountdownButton
                  value={query}
                  active={query.trim().length > 0}
                  onComplete={runSearch}
                  label={t("search")}
                  title="Search (Enter)"
                  size={16}
                  className="absolute top-1/2 right-2 -translate-y-1/2"
                />
              </form>

              {products.length === 0 ? (
                <div className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-12 text-center backdrop-blur-sm">
                  <div className="flex h-11 w-11 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
                    <Flower2 className="h-5 w-5" />
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {t("noProductsYet")}
                  </h3>
                  <p className="mt-1 max-w-sm text-xs text-stone-600 dark:text-stone-300">
                    {t("noProductsBody")}
                  </p>
                </div>
              ) : (
                <>
                  <div className="mt-4 grid max-[359px]:grid-cols-1 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                    {visibleProducts.map((product, index) => (
                      <CollectionCard
                        key={product.id}
                        product={product}
                        eager={index < 8}
                        smallPriceDecimals
                      />
                    ))}
                  </div>

                  {visibleCount < products.length && (
                    <div
                      ref={sentinelRef}
                      className="flex items-center justify-center py-6 text-[11px] text-stone-400 dark:text-stone-500"
                    >
                      {t("loadingMore")}
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}

        <div className="pt-10">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/80 dark:bg-stone-900/80 px-4 py-3 text-[11px] text-stone-500 dark:text-stone-400 backdrop-blur-sm sm:rounded-3xl">
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3 w-3 text-rose-400" />
              {t("madeToOrder")}
            </span>
            <Link
              href="/"
              className="font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:text-rose-700 dark:hover:text-rose-300"
            >
              {t("backToHome")}
            </Link>
          </div>
        </div>
      </div>
    </PageWrapper>
  );
}

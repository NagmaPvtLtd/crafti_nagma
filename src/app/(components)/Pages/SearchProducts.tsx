"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import axios from "axios";
import { useRouter, useSearchParams } from "next/navigation";
import { Flower2, Search, SlidersHorizontal, X } from "lucide-react";

import CustomLoader from "../CustomLoader";
import PageWrapper from "../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../utils/SectionDiv";
import { inputClass } from "../utils/Form/fieldStyles";
import SearchCountdownButton from "../utils/SearchCountdownButton";
import SearchPriceModal, { type PriceRange } from "./SearchPriceModal";
import CollectionCard from "./CollectionCard";
import { SEARCH_DEBOUNCE_MS } from "../utils/Hooks/useDebouncedValue";
import { formatCurrency } from "../../../utils/Formator/formatCurrency.util";
import type { CollectionsResponse } from "../../../types/Collection.types";

/* -------------------------------------------------------------------------- */
/*  /search — query header, price filter and the matching product grid        */
/* -------------------------------------------------------------------------- */

/** Fits a chosen range into the results' own bounds; `null` means no filter. */
function normalizePrice(
  range: PriceRange,
  bounds: PriceRange,
): PriceRange | null {
  const min = Math.min(Math.max(range.min, bounds.min), bounds.max);
  const max = Math.max(Math.min(range.max, bounds.max), bounds.min);

  /* Covering every price is not a filter — drop it instead of sending one. */
  if (min <= bounds.min && max >= bounds.max) return null;
  return { min, max };
}

/** Re-bases a filter once the bounds move (a new term, a narrower search). */
function clampPrice(
  prev: PriceRange | null,
  bounds: PriceRange | null,
): PriceRange | null {
  if (!prev || !bounds) return null;

  const next = normalizePrice(prev, bounds);
  if (!next) return null;
  return next.min === prev.min && next.max === prev.max ? prev : next;
}

function sameRange(a: PriceRange | null, b: PriceRange | null): boolean {
  if (a === null || b === null) return a === b;
  return a.min === b.min && a.max === b.max;
}

export default function SearchProducts() {
  const t = useTranslations("search");
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = (searchParams.get("q") ?? "").trim();

  const [input, setInput] = useState(query);
  const [data, setData] = useState<CollectionsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /*
   * The price filter is a request parameter, never a client-side cut.
   * `price` is what the controls show, `appliedPrice` is what the last fetch
   * asked for, and the two differ only for the moment the shopper keeps
   * sliding. `null` means the whole range, so no price params are sent.
   */
  const [bounds, setBounds] = useState<PriceRange | null>(null);
  const [price, setPrice] = useState<PriceRange | null>(null);
  const [appliedPrice, setAppliedPrice] = useState<PriceRange | null>(null);
  const [priceOpen, setPriceOpen] = useState(false);

  useEffect(() => {
    const sync = () => setInput(query);
    sync();
  }, [query]);

  useEffect(() => {
    const reset = () => {
      setData(null);
      setError(null);
      setLoading(false);
    };

    if (!query) {
      reset();
      return;
    }

    let cancelled = false;
    const start = () => {
      setLoading(true);
      setError(null);
    };
    start();

    axios
      .get<CollectionsResponse>("/api/public/collections", {
        params: {
          search: query,
          ...(appliedPrice
            ? { minPrice: appliedPrice.min, maxPrice: appliedPrice.max }
            : {}),
        },
      })
      .then((res) => {
        if (cancelled) return;
        setData(res.data);

        /*
         * `filterRange` is measured by the server before the price cut, so the
         * slider keeps every price this search can show while the shopper
         * narrows it — it can always be widened again.
         */
        const range = res.data.filterRange ?? res.data.priceRange ?? null;

        const nextBounds = range && range.max > range.min ? range : null;
        setBounds(nextBounds);
        setPrice((prev) => clampPrice(prev, nextBounds));
      })
      .catch(() => {
        if (!cancelled) setError(t("loadFailed"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [query, appliedPrice, t]);

  /*
   * Price edits are server edits: wait until the shopper stops moving the
   * controls, then fetch again from those minimum and maximum prices.
   */
  useEffect(() => {
    const next = price ? { min: price.min, max: price.max } : null;

    const timer = setTimeout(() => {
      setAppliedPrice((prev) => (sameRange(prev, next) ? prev : next));
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [price]);

  const trimmedInput = input.trim();
  const products = data?.products ?? [];
  const showPriceFilter = bounds !== null;
  /* What the controls show — the full range until the shopper picks one. */
  const priceSlider = price ?? bounds;
  const filtersActive = price !== null;

  /* Results for an older term stay dimmed instead of being swapped for a
     loader — the grid keeps its height while the server answers. */
  const stale = data !== null && (data.query ?? "") !== query;
  const refreshing = loading && data !== null && !stale;

  /* Pausing after typing runs the search — the ring says how long is left. */
  const commitSearch = useCallback(() => {
    router.push(
      trimmedInput
        ? `/search?q=${encodeURIComponent(trimmedInput)}`
        : "/search",
    );
  }, [router, trimmedInput]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    commitSearch();
  }

  function clearQuery() {
    setInput("");
    setData(null);
    router.push("/search");
  }

  /* Clearing the filter goes straight to the server — no pause to undo. */
  function resetPrice() {
    setPrice(null);
    setAppliedPrice(null);
  }

  function updatePrice(next: PriceRange) {
    if (!bounds) return;
    setPrice(normalizePrice(next, bounds));
  }

  return (
    <PageWrapper variant="hero" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <SectionEyebrow>{t("eyebrow")}</SectionEyebrow>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
          {t("title")}
        </h1>

        <form onSubmit={submit} className="relative mt-4 w-full">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={t("placeholder")}
            aria-label={t("ariaSearchProducts")}
            className={`${inputClass(false)} rounded-full py-2.5 pr-12 pl-10 text-sm`}
          />
          <SearchCountdownButton
            value={input}
            active={trimmedInput.length > 0 && trimmedInput !== query}
            onComplete={commitSearch}
            label={t("ariaSearch")}
            title={t("titleSearchEnter")}
            size={16}
            className="absolute top-1/2 right-2 -translate-y-1/2"
          />
        </form>

        {/* Mobile filters — the price chip opens the slider sheet, and the
            reset chip only exists while a custom range is set. */}
        {query && showPriceFilter && bounds && (
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1 lg:hidden">
            <button
              type="button"
              onClick={() => setPriceOpen(true)}
              aria-label={t("ariaOpenPriceFilter")}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                filtersActive
                  ? "border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
                  : "border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 hover:border-rose-200 dark:hover:border-rose-500/30 hover:text-rose-600 dark:hover:text-rose-400"
              }`}
            >
              <SlidersHorizontal className="h-3 w-3 text-rose-400" />
              {t("price")}
              {price && (
                <span className="font-medium tabular-nums text-rose-500 dark:text-rose-400">
                  {formatCurrency(price.min)} – {formatCurrency(price.max)}
                </span>
              )}
            </button>

            {filtersActive && (
              <button
                type="button"
                onClick={resetPrice}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:bg-rose-100 dark:hover:bg-rose-500/15"
              >
                <X className="h-3 w-3" />
                {t("resetFilters")}
              </button>
            )}
          </div>
        )}

        {query && (
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-stone-600 dark:text-stone-300">
              {t("searchedFor")}{" "}
              <span className="font-semibold text-stone-900 dark:text-stone-100">“{query}”</span>
            </span>
            <button
              type="button"
              onClick={clearQuery}
              aria-label={t("ariaClearSearch")}
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-500 dark:text-stone-400 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
            >
              <X className="h-3 w-3" />
            </button>
            {!loading && (
              <span className="text-[11px] text-stone-500 dark:text-stone-400">
                · {t("results", { count: products.length })}
              </span>
            )}
          </div>
        )}

        <SectionDivider className="my-6" size={11} />

        {!query ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
              <Search className="h-5 w-5" />
            </div>
            <h2 className="mt-3 text-base font-semibold text-stone-900 dark:text-stone-100">
              {t("emptyTitle")}
            </h2>
            <p className="mt-1 max-w-sm text-sm text-stone-600 dark:text-stone-300">
              {t("emptyBody")}
            </p>
          </div>
        ) : (loading && data === null) || stale ? (
          <CustomLoader fullScreen={false} label={t("loading")} />
        ) : error ? (
          <div className="rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 px-5 py-6 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </div>
        ) : (
          <div
            className={`grid grid-cols-1 gap-5 ${
              showPriceFilter ? "lg:grid-cols-[240px_1fr]" : ""
            }`}
          >
            {/* Desktop price filter */}
            {showPriceFilter && bounds && priceSlider && (
              <aside className="hidden lg:block">
                <div className="sticky top-24 rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm">
                  <div className="flex items-center gap-1.5">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-rose-400" />
                    <h2 className="text-xs font-semibold tracking-wider text-stone-700 dark:text-stone-200 uppercase">
                      {t("price")}
                    </h2>
                  </div>

                  <p className="mt-2 text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                    {formatCurrency(priceSlider.min)} –{" "}
                    {formatCurrency(priceSlider.max)}
                  </p>

                  <div className="mt-3 space-y-3">
                    <label className="block">
                      <span className="text-[10px] font-medium text-stone-500 dark:text-stone-400 uppercase">
                        {t("minimumLabel")}
                      </span>
                      <input
                        type="range"
                        min={bounds.min}
                        max={priceSlider.max}
                        step={1}
                        value={priceSlider.min}
                        onChange={(event) =>
                          updatePrice({
                            min: Number(event.target.value),
                            max: priceSlider.max,
                          })
                        }
                        className="mt-1 w-full cursor-pointer accent-rose-500"
                        aria-label={t("ariaMinPrice")}
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-medium text-stone-500 dark:text-stone-400 uppercase">
                        {t("maximumLabel")}
                      </span>
                      <input
                        type="range"
                        min={priceSlider.min}
                        max={bounds.max}
                        step={1}
                        value={priceSlider.max}
                        onChange={(event) =>
                          updatePrice({
                            min: priceSlider.min,
                            max: Number(event.target.value),
                          })
                        }
                        className="mt-1 w-full cursor-pointer accent-rose-500"
                        aria-label={t("ariaMaxPrice")}
                      />
                    </label>
                  </div>

                  {filtersActive && (
                    <button
                      type="button"
                      onClick={resetPrice}
                      className="mt-3 inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:bg-rose-100 dark:hover:bg-rose-500/15"
                    >
                      <X className="h-3 w-3" />
                      {t("resetPrice")}
                    </button>
                  )}
                </div>
              </aside>
            )}

            <div>
              {products.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-12 text-center backdrop-blur-sm">
                  <div className="flex h-11 w-11 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
                    <Flower2 className="h-5 w-5" />
                  </div>
                  <h2 className="mt-3 text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {t("noMatchTitle")}
                  </h2>
                  <p className="mt-1 max-w-sm text-xs text-stone-600 dark:text-stone-300">
                    {t("noMatchBody")}
                  </p>
                </div>
              ) : (
                <div
                  className={`grid max-[359px]:grid-cols-1 grid-cols-2 gap-3 transition-opacity sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 ${
                    refreshing ? "opacity-60" : ""
                  }`}
                >
                  {products.map((product, index) => (
                    <CollectionCard
                      key={product.id}
                      product={product}
                      eager={index < 8}
                      smallPriceDecimals
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {showPriceFilter && bounds && (
          <SearchPriceModal
            open={priceOpen}
            bounds={bounds}
            value={priceSlider ?? bounds}
            onApply={(range) => {
              updatePrice(range);
              setPriceOpen(false);
            }}
            onClose={() => setPriceOpen(false)}
          />
        )}
      </div>
    </PageWrapper>
  );
}

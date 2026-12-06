"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import axios from "axios";
import {
  AlertCircle,
  Flower2,
  MessageSquare,
  RefreshCw,
  Search,
  X,
} from "lucide-react";

import PageWrapper from "../../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import { CountBadge, Stars } from "../../utils/ReviewBits";
import { useDebouncedValue } from "../../utils/Hooks/useDebouncedValue";
import SearchCountdownButton from "../../utils/SearchCountdownButton";
import { Link } from "../../../../i18n/routing";
import { formatRating } from "../../../../utils/Review/formatRating.util";
import { adminReviewsListResponseSchema } from "../../../../utils/zod-schema/review.schemas.zod";
import type { AdminReviewsListResponse } from "../../../../types/Review/review.types";

const BASE = "/api/admin/reviews";
const PAGE_LIMIT = 20;

/**
 * The review manager.
 *
 * The list is one row per product, but a review belongs to one version, so
 * only versions that actually hold a review appear as chips underneath. The
 * product and each chip open that version's own page at
 * `/admin/reviews/[variantId]`, which is where reviews are approved or deleted
 * and where the back eyebrow returns here.
 */
export default function ReviewManagerClient() {
  const t = useTranslations("menu.adminReviews");

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput);
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AdminReviewsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  /* The ring on the arrow and the debounce land together; Enter or a click
     runs the same search now instead of waiting the 1.5 s out. */
  useEffect(() => {
    const apply = () => setSearch(debouncedSearch.trim());
    apply();
  }, [debouncedSearch]);

  const runSearch = () => {
    setSearch(searchInput.trim());
    setPage(1);
  };

  /* ------------------------------ list ------------------------------ */

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(false);

    try {
      const response = await axios.get<AdminReviewsListResponse>(BASE, {
        params: {
          search: search || undefined,
          page,
          limit: PAGE_LIMIT,
        },
      });
      const parsed = adminReviewsListResponseSchema.safeParse(response.data);
      if (!parsed.success) {
        setError(true);
        return;
      }
      setData(parsed.data);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [search, page]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadList();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loadList]);

  const hasSearch = searchInput.trim().length > 0;
  const isFiltered = search.length > 0;

  const products = useMemo(() => data?.products ?? [], [data]);

  return (
    <PageWrapper variant="form" className="min-h-dvh">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <SectionEyebrow>{t("eyebrow")}</SectionEyebrow>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">
              {t("title")}
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-stone-600">
              {t("subtitle")}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadList()}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200/70 bg-white/70 px-3 py-1.5 text-xs font-semibold text-rose-600 backdrop-blur-sm transition-colors hover:border-rose-300 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden
            />
            {t("refresh")}
          </button>
        </header>

        <div className="mt-5 rounded-2xl border border-white/60 bg-white/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              runSearch();
            }}
            className="relative"
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
            <input
              value={searchInput}
              onChange={(event) => {
                setSearchInput(event.target.value);
                setPage(1);
              }}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchAria")}
              className="w-full rounded-xl border border-stone-200 bg-white py-2 pr-20 pl-9 text-xs text-stone-900 placeholder:text-stone-400 transition-colors focus:border-rose-300 focus:outline-none focus:ring-1 focus:ring-rose-300"
            />
            {hasSearch && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setPage(1);
                }}
                aria-label={t("clearSearch")}
                className="absolute right-10 top-1/2 -translate-y-1/2 cursor-pointer rounded p-1 text-stone-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
            <SearchCountdownButton
              value={searchInput}
              active={
                searchInput.trim().length > 0 && searchInput.trim() !== search
              }
              onComplete={runSearch}
              label={t("searchAria")}
              title={t("searchTitle")}
              size={14}
              className="absolute right-2 top-1/2 -translate-y-1/2"
            />
          </form>
        </div>

        <SectionDivider className="my-6" size={11} />

        {loading && !data && <ListSkeleton />}

        {error && !loading && (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-rose-200/70 bg-rose-50/70 p-6 text-center">
            <AlertCircle className="h-5 w-5 text-rose-500" aria-hidden />
            <p className="text-sm font-semibold text-rose-900">
              {t("loadFailed")}
            </p>
            <button
              type="button"
              onClick={() => void loadList()}
              className="mt-1 cursor-pointer rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
            >
              {t("refresh")}
            </button>
          </div>
        )}

        {data && !error && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-stone-500">
              <span>
                {products.length === 0
                  ? t("emptyTitle")
                  : t("productsCount", { count: data.pagination.total })}
              </span>
              {data.pagination.totalPages > 1 && (
                <span>
                  {t("pageOf", {
                    page: data.pagination.page,
                    total: data.pagination.totalPages,
                  })}
                </span>
              )}
            </div>

            {products.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-stone-200 bg-white/70 px-5 py-12 text-center">
                <MessageSquare className="h-6 w-6 text-stone-300" aria-hidden />
                <p className="text-sm font-semibold text-stone-800">
                  {isFiltered ? t("emptyFilteredTitle") : t("emptyTitle")}
                </p>
                <p className="max-w-sm text-xs leading-relaxed text-stone-500">
                  {isFiltered
                    ? t("emptyFilteredBody", { search })
                    : t("emptyBody")}
                </p>
              </div>
            ) : (
              <ul className="space-y-3">
                {products.map((product) => {
                  const firstVariant = product.variants[0] ?? null;
                  const productHref = firstVariant
                    ? `/admin/reviews/${firstVariant.id}`
                    : null;

                  return (
                    <li
                      key={product.id}
                      className="rounded-2xl border border-white/60 bg-white/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5"
                    >
                      <div className="flex flex-wrap items-start gap-3">
                        {productHref ? (
                          <Link
                            href={productHref}
                            aria-label={t("openVariant", {
                              name: product.name,
                            })}
                            className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-stone-200 bg-stone-50"
                          >
                            <ProductThumb product={product} />
                          </Link>
                        ) : (
                          <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-stone-200 bg-stone-50">
                            <ProductThumb product={product} />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          {productHref ? (
                            <Link
                              href={productHref}
                              className="block cursor-pointer text-left"
                            >
                              <h2 className="text-sm font-semibold text-stone-900 transition-colors hover:text-rose-700 sm:text-base">
                                {product.name}
                              </h2>
                            </Link>
                          ) : (
                            <h2 className="text-sm font-semibold text-stone-900 sm:text-base">
                              {product.name}
                            </h2>
                          )}
                          <p className="mt-0.5 text-[11px] text-stone-500">
                            {product.code} ·{" "}
                            {t("reviewsCount", {
                              count: product.reviewCount,
                            })}
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <CountBadge tone="emerald">
                              {t("visibleCount", {
                                count: product.visibleCount,
                              })}
                            </CountBadge>
                            {product.pendingCount > 0 && (
                              <CountBadge tone="amber">
                                {t("pendingCount", {
                                  count: product.pendingCount,
                                })}
                              </CountBadge>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="text-2xl font-semibold tabular-nums text-stone-900">
                            {product.averageRating === null
                              ? "—"
                              : formatRating(product.averageRating)}
                          </p>
                          <Stars
                            value={product.averageRating ?? 0}
                            size={13}
                            muted={product.averageRating === null}
                          />
                          <p className="mt-0.5 text-[10px] text-stone-400">
                            {t("average")}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-stone-100 pt-3">
                        {product.variants.map((variant) => (
                          <Link
                            key={variant.id}
                            href={`/admin/reviews/${variant.id}`}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-700 transition-colors hover:border-rose-300 hover:bg-rose-50/60 hover:text-rose-700"
                          >
                            <span className="max-w-48 truncate">
                              {variant.name?.trim() || variant.sku}
                            </span>
                            <span className="tabular-nums text-stone-400">
                              {variant.reviewCount}
                            </span>
                            {variant.status === "inactive" && (
                              <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-[9px] font-semibold text-stone-500 uppercase">
                                {t("disabled")}
                              </span>
                            )}
                          </Link>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {data.pagination.totalPages > 1 && (
              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={page <= 1 || loading}
                  className="cursor-pointer rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:border-rose-200 hover:bg-rose-50/50 disabled:cursor-not-allowed disabled:text-stone-300"
                >
                  {t("previous")}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPage((current) =>
                      Math.min(data.pagination.totalPages, current + 1),
                    )
                  }
                  disabled={page >= data.pagination.totalPages || loading}
                  className="cursor-pointer rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:border-rose-200 hover:bg-rose-50/50 disabled:cursor-not-allowed disabled:text-stone-300"
                >
                  {t("next")}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </PageWrapper>
  );
}

/* -------------------------------------------------------------------------- */
/* Small building blocks */
/* -------------------------------------------------------------------------- */

function ProductThumb({
  product,
}: {
  product: { name: string; imageUrl: string | null };
}) {
  return product.imageUrl ? (
    <Image
      src={product.imageUrl}
      alt={product.name}
      fill
      sizes="64px"
      className="object-cover"
    />
  ) : (
    <Flower2
      className="absolute inset-0 m-auto h-6 w-6 text-stone-300"
      aria-hidden
    />
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-3" aria-hidden>
      {[0, 1, 2].map((row) => (
        <div
          key={row}
          className="animate-pulse rounded-2xl border border-white/60 bg-white/70 p-4 sm:rounded-3xl sm:p-5"
        >
          <div className="flex items-start gap-3">
            <div className="h-16 w-16 rounded-2xl bg-stone-100" />
            <div className="flex-1 space-y-2 pt-1">
              <div className="h-3 w-1/3 rounded bg-stone-100" />
              <div className="h-2.5 w-1/4 rounded bg-stone-100" />
              <div className="h-2.5 w-1/2 rounded bg-stone-100" />
            </div>
            <div className="h-10 w-14 rounded bg-stone-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

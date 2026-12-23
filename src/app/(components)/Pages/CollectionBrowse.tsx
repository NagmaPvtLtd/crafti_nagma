"use client";

import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { ArrowRight, ChevronRight, Flower2, Layers } from "lucide-react";
import { useTranslations } from "next-intl";

import CustomLoader from "../CustomLoader";
import PageWrapper from "../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../utils/SectionDiv";
import CollectionCard from "./CollectionCard";
import { Link } from "../../../i18n/routing";
import type { CollectionsResponse } from "../../../types/Collection.types";

/* -------------------------------------------------------------------------- */
/*  /collections/[category] and /collections/[category]/[subcategory]         */
/*  Real products for that category (subcategories included) or subcategory.  */
/* -------------------------------------------------------------------------- */

export default function CollectionBrowse({
  category,
  subcategory,
  initialData = null,
}: {
  category: string;
  subcategory?: string;
  initialData?: CollectionsResponse | null;
}) {
  const [data, setData] = useState<CollectionsResponse | null>(initialData);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("browse");

  useEffect(() => {
    if (initialData) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await axios.get<CollectionsResponse>(
          "/api/public/collections",
          {
            params: {
              category,
              ...(subcategory ? { subcategory } : {}),
            },
          },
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
  }, [category, subcategory, t, initialData]);

  const rootCategory = useMemo(() => {
    const slug = category.toLowerCase();
    return (
      data?.categories.find((item) => item.slug.toLowerCase() === slug) ?? null
    );
  }, [data, category]);

  const scope = data?.scope ?? null;
  const notFound = scope !== null && !scope.found;
  const title = notFound
    ? t("notFoundTitle")
    : (scope?.name ?? category.replace(/-/g, " "));
  const products = data?.products ?? [];

  return (
    <PageWrapper variant="hero" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
            <nav className="flex flex-wrap items-center gap-1 text-[11px] text-stone-500 dark:text-stone-400">
              <Link href="/" className="hover:text-rose-600 dark:hover:text-rose-400">
                {t("home")}
              </Link>
              <ChevronRight className="h-3 w-3 text-stone-300 dark:text-stone-500" />
              <Link href="/collections" className="hover:text-rose-600 dark:hover:text-rose-400">
                {t("collections")}
              </Link>
              {rootCategory && subcategory && (
                <>
                  <ChevronRight className="h-3 w-3 text-stone-300 dark:text-stone-500" />
                  <Link
                    href={rootCategory.href}
                    className="hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    {rootCategory.name}
                  </Link>
                </>
              )}
              <ChevronRight className="h-3 w-3 text-stone-300 dark:text-stone-500" />
              <span className="font-semibold text-stone-700 dark:text-stone-200">{title}</span>
            </nav>

            <SectionEyebrow className="mt-4">
              {subcategory ? t("subcategory") : t("category")}
            </SectionEyebrow>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
              {title}
            </h1>
            {notFound && (
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:text-base">
                {t("notFoundBody")}
              </p>
            )}

        <SectionDivider className="my-6" size={11} />

            {rootCategory && (
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <Link
                  href={rootCategory.href}
                  className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                    subcategory
                      ? "border-stone-200 dark:border-stone-700 bg-white/80 dark:bg-stone-900/80 text-stone-600 dark:text-stone-300 hover:border-rose-200 dark:hover:border-rose-500/30 hover:text-stone-900 dark:hover:text-stone-100"
                      : "border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
                  }`}
                >
                  {t("allCategory", { name: rootCategory.name })}
                  <span className="ml-1 text-[10px] opacity-70">
                    {rootCategory.totalProductCount}
                  </span>
                </Link>

                {rootCategory.subcategories.map((sub) => {
                  const active =
                    subcategory?.toLowerCase() === sub.slug.toLowerCase();
                  return (
                    <Link
                      key={sub.id}
                      href={sub.href}
                      className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? "border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
                          : "border-stone-200 dark:border-stone-700 bg-white/80 dark:bg-stone-900/80 text-stone-600 dark:text-stone-300 hover:border-rose-200 dark:hover:border-rose-500/30 hover:text-stone-900 dark:hover:text-stone-100"
                      }`}
                    >
                      {sub.name}
                      <span className="ml-1 text-[10px] opacity-70">
                        {sub.productCount}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}

            {loading ? (
              <CustomLoader fullScreen={false} label={t("loadingProducts")} />
            ) : error ? (
              <div className="rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 px-5 py-6 text-sm text-rose-700 dark:text-rose-300">
                {error}
              </div>
            ) : products.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
                  <Flower2 className="h-5 w-5" />
                </div>
                <h2 className="mt-3 text-base font-semibold text-stone-900 dark:text-stone-100">
                  {t("emptyTitle")}
                </h2>
                <p className="mt-1 max-w-sm text-sm text-stone-600 dark:text-stone-300">
                  {t("emptyBody")}
                </p>
                <Link
                  href="/collections"
                  className="mt-4 inline-flex items-center gap-1 rounded-full bg-stone-900 dark:bg-stone-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-stone-800 dark:hover:bg-stone-600"
                >
                  {t("browseEverything")}
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            ) : (
              <>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                    <Layers className="h-3 w-3 text-rose-400" />
                    {t("productCount", { count: products.length })}
                  </span>
                  <Link
                    href="/collections"
                    className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300"
                  >
                    {t("allCollections")}
                  </Link>
                </div>

                <div className="grid max-[359px]:grid-cols-1 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {products.map((product, index) => (
                    <CollectionCard
                      key={product.id}
                      product={product}
                      eager={index < 8}
                      smallPriceDecimals
                    />
                  ))}
                </div>
              </>
            )}
      </div>
    </PageWrapper>
  );
}

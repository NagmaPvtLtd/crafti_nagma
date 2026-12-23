"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Link } from "../../../../i18n/routing";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  FolderTree,
  PackageX,
  Plus,
  RefreshCw,
  TrendingUp,
} from "lucide-react";

import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import PageWrapper from "../../utils/PageWrapper";
import ErrorState from "../../utils/ErrorState";
import CustomLoader from "../../CustomLoader";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";

const OVERVIEW_URL = "/api/manager/product-studio/overview";
const PRODUCTS_URL = "/manager/product-studio/products";

type OverviewPayload = {
  ok: true;
  counts: {
    products: {
      total: number;
      active: number;
      inactive: number;
      featured: number;
    };
    variants: { total: number; lowStock: number; outOfStock: number };
    categories: { total: number; root: number };
    options?: { total: number };
  };
  quickStats?: {
    topProduct?: { id: string; name: string; units: number } | null;
  };
};

/**
 * The manager's first screen: only what needs a decision today.
 *
 * No catalogue totals here — the Product Studio hub already owns those. This
 * page answers three questions instead: what is broken (stock, hidden
 * listings), what is selling, and where to start working.
 */
export default function ManagerDashboardClient() {
  const t = useTranslations("manager.dashboard");
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get<OverviewPayload>(OVERVIEW_URL, {
        withCredentials: true,
      });
      setData(res.data);
    } catch (err) {
      setError(getAxiosErrorMessage(err, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const run = () => {
      void load();
    };
    run();
  }, [load]);

  const counts = data?.counts;
  const topProduct = data?.quickStats?.topProduct ?? null;

  /* Only the problems worth acting on; a zero is not news. */
  const attention = counts
    ? [
        {
          show: counts.variants.outOfStock > 0,
          key: "outOfStock",
          label: t("outOfStockLabel"),
          value: counts.variants.outOfStock,
          hint: t("outOfStockHint"),
          href: PRODUCTS_URL,
          icon: <PackageX className="h-4 w-4" />,
          tone: "rose" as const,
        },
        {
          show: counts.variants.lowStock > 0,
          key: "lowStock",
          label: t("lowStockLabel"),
          value: counts.variants.lowStock,
          hint: t("lowStockHint"),
          href: PRODUCTS_URL,
          icon: <AlertTriangle className="h-4 w-4" />,
          tone: "amber" as const,
        },
        {
          show: counts.products.inactive > 0,
          key: "disabled",
          label: t("disabledLabel"),
          value: counts.products.inactive,
          hint: t("disabledHint"),
          href: PRODUCTS_URL,
          icon: <Boxes className="h-4 w-4" />,
          tone: "stone" as const,
        },
      ].filter((item) => item.show)
    : [];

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

          <button
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            <span className="hidden sm:inline">{t("refresh")}</span>
          </button>
        </div>

        <SectionDivider className="my-6" size={11} />

        {loading && !data && (
          <CustomLoader fullScreen={false} label={t("loading")} />
        )}

        {error && !loading && (
          <ErrorState
            title={t("errorTitle")}
            message={error}
            onRetry={() => void load()}
          />
        )}

        {data && !error && (
          <div className="space-y-8">
            {/* 1. What needs you today */}
            <section>
              <SectionEyebrow>{t("needsYou")}</SectionEyebrow>
              <h2 className="mt-1 text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
                {t("fixFirst")}
              </h2>

              {attention.length === 0 ? (
                <p className="mt-3 inline-flex items-center gap-2 rounded-2xl border border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                  <Boxes className="h-3.5 w-3.5" />
                  {t("allGood")}
                </p>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {attention.map((item) => (
                    <Link
                      key={item.key}
                      href={item.href}
                      className="group flex items-start gap-3 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl"
                    >
                      <span
                        className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                          item.tone === "rose"
                            ? "bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400"
                            : item.tone === "amber"
                              ? "bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400"
                              : "bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300"
                        }`}
                      >
                        {item.icon}
                      </span>
                      <div className="min-w-0">
                        <p className="text-lg leading-none font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                          {item.value}
                        </p>
                        <p className="mt-1 text-xs font-semibold text-stone-800 dark:text-stone-100">
                          {item.label}
                        </p>
                        <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                          {item.hint}
                        </p>
                      </div>
                      <ArrowRight className="ml-auto h-3.5 w-3.5 shrink-0 text-stone-300 dark:text-stone-500 transition-transform group-hover:translate-x-0.5 group-hover:text-rose-500 dark:group-hover:text-rose-400" />
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {/* 2. What is selling */}
            <section>
              <SectionEyebrow>{t("selling")}</SectionEyebrow>
              <h2 className="mt-1 text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
                {t("bestSeller")}
              </h2>

              {topProduct ? (
                <Link
                  href={`${PRODUCTS_URL}/${topProduct.id}`}
                  className="group mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl sm:p-5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400">
                      <TrendingUp className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold wrap-break-word text-stone-900 dark:text-stone-100">
                        {topProduct.name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                        {t("unitsSold", { count: topProduct.units })}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400">
                    {t("open")}
                    <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              ) : (
                <p className="mt-3 rounded-2xl border border-dashed border-stone-200 dark:border-stone-700 bg-white/70 dark:bg-stone-900/70 px-4 py-3 text-xs text-stone-500 dark:text-stone-400">
                  {t("noSales")}
                </p>
              )}
            </section>

            {/* 3. Where to start */}
            <section>
              <SectionEyebrow>{t("startHere")}</SectionEyebrow>
              <h2 className="mt-1 text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
                {t("pickCatalogue")}
              </h2>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <ActionCard
                  href="/manager/product-studio/products/new"
                  icon={<Plus className="h-4 w-4" />}
                  title={t("addProductTitle")}
                  hint={t("addProductHint")}
                />
                <ActionCard
                  href={PRODUCTS_URL}
                  icon={<Boxes className="h-4 w-4" />}
                  title={t("allProductsTitle")}
                  hint={t("allProductsHint")}
                />
                <ActionCard
                  href="/manager/product-studio/categories"
                  icon={<FolderTree className="h-4 w-4" />}
                  title={t("categoriesTitle")}
                  hint={t("categoriesHint")}
                />
              </div>
            </section>
          </div>
        )}
      </div>
    </PageWrapper>
  );
}

function ActionCard({
  href,
  icon,
  title,
  hint,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  hint: string;
}) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-3 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl"
    >
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-stone-900 dark:text-stone-100">{title}</p>
        <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">{hint}</p>
      </div>
      <ArrowRight className="ml-auto h-3.5 w-3.5 shrink-0 text-stone-300 dark:text-stone-500 transition-transform group-hover:translate-x-0.5 group-hover:text-rose-500 dark:group-hover:text-rose-400" />
    </Link>
  );
}

"use client";

import axios from "axios";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Heart,
  Layers,
  Package,
  RefreshCw,
  Users,
} from "lucide-react";

import MetricChartCard from "../../MetricChartCard";
import PageWrapper from "../../utils/PageWrapper";
import ErrorState from "../../utils/ErrorState";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import {
  type RangeType,
  RANGES,
} from "../../../../utils/AdminRange/adminRange.utils";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

const BASE = "/api/manager/wishlist-trend";

type TrendDatum = { label: string; count: number };

type Payload = {
  ok: true;
  generatedAt: string;
  range: RangeType;
  summary: {
    totalSaves: number;
    totalShoppers: number;
    savedVariants: number;
    savedProducts: number;
    savesInRange: number;
  };
  trend: TrendDatum[];
  topProducts: {
    id: string;
    code: string;
    name: string;
    saves: number;
    shoppers: number;
  }[];
  topVariants: {
    variantId: string;
    sku: string;
    variantName: string | null;
    productName: string;
    productCode: string;
    saves: number;
  }[];
};

/* Exact numbers, always. Admin surfaces never abbreviate to K. */
const count = (n: number) => n.toLocaleString("en-IN");

/* ------------------------------------------------------------------ */
/*  Main                                                               */
/* ------------------------------------------------------------------ */

export default function AdminWishlistTrendClient() {
  const [range, setRange] = useState<RangeType>("90d");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await axios.get<Payload>(BASE, {
        params: { range },
        withCredentials: true,
      });
      setData(res.data);
    } catch (e) {
      setError(getAxiosErrorMessage(e, "Failed to load the wishlist trend"));
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    const run = () => {
      load();
    };
    run();
  }, [load]);

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <SectionEyebrow>Admin</SectionEyebrow>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl md:text-4xl">
                Wishlist trend
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full border border-stone-200/70 bg-stone-50 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-stone-600 uppercase">
                <Heart className="h-3 w-3" aria-hidden />
                Read only
              </span>
            </div>
            {data && (
              <p className="mt-1.5 text-xs text-stone-500">
                {count(data.summary.savesInRange)} saves in this range ·
                updated {" "}
                {new Date(data.generatedAt).toLocaleTimeString("en-IN", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center rounded-full border border-rose-200/70 bg-white/70 p-0.5 backdrop-blur-sm">
              {RANGES.map((r: (typeof RANGES)[number]) => (
                <button
                  key={r.value}
                  onClick={() => setRange(r.value)}
                  disabled={loading}
                  className={`cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    range === r.value
                      ? "bg-rose-500 text-white shadow-sm shadow-rose-500/25"
                      : "text-stone-600 hover:bg-rose-50 hover:text-rose-600"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <button
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200/70 bg-white/70 px-3 py-1.5 text-xs font-semibold text-rose-600 backdrop-blur-sm transition-colors hover:border-rose-300 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        <SectionDivider className="my-6" size={11} />

        {error && !loading && (
          <ErrorState
            title="Couldn't load the wishlist trend"
            message={error}
            onRetry={() => void load()}
          />
        )}

        {!error && !data && loading && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-23 animate-pulse rounded-2xl border border-white/60 bg-white/60 sm:rounded-3xl"
              />
            ))}
          </div>
        )}

        {data && !error && (
          <div className="space-y-6 sm:space-y-8">
            {/* Store-wide totals, exact. */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <KpiCard
                label="Total saves"
                value={count(data.summary.totalSaves)}
                hint="Every saved version"
                icon={<Heart className="h-3.5 w-3.5" />}
              />
              <KpiCard
                label="Shoppers"
                value={count(data.summary.totalShoppers)}
                hint="Distinct accounts"
                icon={<Users className="h-3.5 w-3.5" />}
              />
              <KpiCard
                label="Saved versions"
                value={count(data.summary.savedVariants)}
                hint="Distinct variants"
                icon={<Layers className="h-3.5 w-3.5" />}
              />
              <KpiCard
                label="Saved products"
                value={count(data.summary.savedProducts)}
                hint="Distinct products"
                icon={<Package className="h-3.5 w-3.5" />}
              />
            </div>

            <div className="rounded-2xl border border-white/60 bg-white/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
              <MetricChartCard
                title="Wishlist saves"
                data={data.trend}
                range={range}
                color="#f43f5e"
                metricLabel="saves"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <RankCard
                title="Most saved products"
                subtitle="Ranked by distinct shoppers"
                icon={<Package className="h-4 w-4" />}
                empty="No product has been saved yet"
                rows={data.topProducts.map((product) => ({
                  key: product.id,
                  primary: product.name,
                  secondary: product.code,
                  primaryValue: `${count(product.shoppers)} ${
                    product.shoppers === 1 ? "shopper" : "shoppers"
                  }`,
                  secondaryValue: `${count(product.saves)} ${
                    product.saves === 1 ? "save" : "saves"
                  }`,
                }))}
              />
              <RankCard
                title="Most saved versions"
                subtitle="One row per product variant"
                icon={<Layers className="h-4 w-4" />}
                empty="No version has been saved yet"
                rows={data.topVariants.map((variant) => ({
                  key: variant.variantId,
                  primary: variant.productName,
                  secondary: [variant.variantName, variant.sku]
                    .filter(Boolean)
                    .join(" · "),
                  primaryValue: `${count(variant.saves)} ${
                    variant.saves === 1 ? "save" : "saves"
                  }`,
                  secondaryValue: "",
                }))}
              />
            </div>
          </div>
        )}
      </div>
    </PageWrapper>
  );
}

/* ------------------------------------------------------------------ */
/*  Pieces                                                             */
/* ------------------------------------------------------------------ */

function KpiCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-white/60 bg-white/85 px-3 py-3 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-rose-200 hover:bg-white hover:shadow-lg hover:shadow-rose-100/60 sm:rounded-3xl sm:px-4 sm:py-3.5">
      <div className="flex items-center gap-1.5">
        <span className="text-stone-900">{icon}</span>
        <p className="text-[10px] font-semibold tracking-wider wrap-break-word text-rose-500/80 uppercase">
          {label}
        </p>
      </div>
      <p className="mt-1.5 text-sm font-semibold wrap-break-word tabular-nums text-stone-900 sm:text-base">
        {value}
      </p>
      <p className="mt-0.5 text-[10px] wrap-break-word text-stone-400">{hint}</p>
    </div>
  );
}

function RankCard({
  title,
  subtitle,
  icon,
  empty,
  rows,
}: {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  empty: string;
  rows: {
    key: string;
    primary: string;
    secondary: string;
    primaryValue: string;
    secondaryValue: string;
  }[];
}) {
  return (
    <div className="rounded-2xl border border-white/60 bg-white/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-rose-200/70 bg-rose-50 text-rose-500">
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-stone-900">
              {title}
            </h2>
            <p className="truncate text-[10px] text-stone-400">{subtitle}</p>
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="mt-3 flex items-center gap-1.5 rounded-xl border border-dashed border-stone-200 px-3 py-6 text-[11px] text-stone-400">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden />
          {empty}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-stone-100">
          {rows.map((row, index) => (
            <li
              key={row.key}
              className="flex items-center gap-3 py-2.5 first:pt-1.5"
            >
              <span className="w-4 shrink-0 text-[10px] font-semibold tabular-nums text-stone-300">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium wrap-break-word text-stone-800">
                  {row.primary}
                </p>
                {row.secondary && (
                  <p className="truncate font-mono text-[10px] text-stone-400">
                    {row.secondary}
                  </p>
                )}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs font-semibold tabular-nums text-stone-900">
                  {row.primaryValue}
                </p>
                {row.secondaryValue && (
                  <p className="text-[10px] tabular-nums text-stone-400">
                    {row.secondaryValue}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

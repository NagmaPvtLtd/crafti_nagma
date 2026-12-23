"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  BadgeCheck,
  BarChart3,
  IndianRupee,
  Package,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
  Users,
} from "lucide-react";
import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import MetricChartCard from "../../MetricChartCard";
import PageWrapper from "../../utils/PageWrapper";
import ErrorState from "../../utils/ErrorState";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import { type RangeType, RANGES } from "../../../../utils/AdminRange/adminRange.utils";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

const BASE = "/api/admin/dashboard";

type Summary = {
  totalRevenue: number;
  totalOrders: number;
  pendingOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  averageOrderValue: number;
  totalCustomers: number;
  activeProducts: number;
  lowStockCount: number;
};

type RecentOrder = {
  id: string;
  orderNumber: string;
  customerName: string;
  total: number;
  orderStatus: string;
  paymentStatus: string;
  createdAt: string;
};

type LowStockItem = {
  id: string;
  sku: string;
  stock: number;
  productName: string;
  variantName: string | null;
};

type TrendDatum = { label: string; count: number };

type BasePayload = {
  generatedAt: string;
  range: RangeType;
  summary: Summary;
  recentOrders: RecentOrder[];
  lowStock: LowStockItem[];
};

type AdminPayload = BasePayload & { scope: "admin" };

type SuperAdminPayload = BasePayload & {
  scope: "super_admin";
  analytics: {
    revenueTrend: TrendDatum[];
    ordersTrend: TrendDatum[];
    customersTrend: TrendDatum[];
    orderStatusMix: TrendDatum[];
    paymentMethodMix: { label: string; count: number; revenue: number }[];
    topProducts: {
      sku: string;
      name: string;
      units: number;
      revenue: number;
    }[];
    topCategories: { name: string; orders: number; revenue: number }[];
    cartMetrics: {
      total: number;
      active: number;
      converted: number;
      abandoned: number;
      conversionRate: number;
      abandonmentRate: number;
    };
    customerMetrics: {
      total: number;
      newInRange: number;
      buyers: number;
      repeatBuyers: number;
      repeatRate: number;
    };
    settingsOverview: { total: number; active: number; cached: number };
    auditSummary: { action: string; count: number }[];
  };
};

type DashboardPayload = AdminPayload | SuperAdminPayload;

/* ------------------------------------------------------------------ */
/*  Format helpers                                                     */
/* ------------------------------------------------------------------ */

import { formatCurrency } from "../../../../utils/Formator/formatCurrency.util";

const count = (n: number) => n.toLocaleString("en-IN");
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

const ORDER_STATUS_KEYS: Record<string, string> = {
  pending: "orderStatus.pending",
  accepted: "orderStatus.accepted",
  crafting_in_progress: "orderStatus.crafting_in_progress",
  slight_delay: "orderStatus.slight_delay",
  almost_done: "orderStatus.almost_done",
  shipped: "orderStatus.shipped",
  delivered: "orderStatus.delivered",
  cancelled: "orderStatus.cancelled",
  rejected: "orderStatus.rejected",
};

const ORDER_STATUS_STYLES: Record<string, string> = {
  pending: "border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300",
  accepted: "border-blue-200/70 dark:border-blue-500/30 bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300",
  crafting_in_progress: "border-indigo-200/70 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  slight_delay: "border-orange-200/70 dark:border-orange-500/30 bg-orange-50 dark:bg-orange-500/10 text-orange-700 dark:text-orange-300",
  almost_done: "border-cyan-200/70 dark:border-cyan-500/30 bg-cyan-50 dark:bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
  shipped: "border-violet-200/70 dark:border-violet-500/30 bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300",
  delivered: "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  cancelled: "border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300",
  rejected: "border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300",
};

/* ------------------------------------------------------------------ */
/*  Main component                                                     */
/* ------------------------------------------------------------------ */

export default function AdminDashboardClient() {
  const t = useTranslations("admin.dashboard");
  const [range, setRange] = useState<RangeType>("90d");
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get<DashboardPayload>(BASE, {
        params: { range },
        withCredentials: true,
      });
      setData(res.data);
    } catch (e) {
      setError(getAxiosErrorMessage(e, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [range, t]);

  useEffect(() => {
    const ahem = () => {
      load();
    };
    ahem();
  }, [load]);

  const isSuper = data?.scope === "super_admin";

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <SectionEyebrow>
                  {isSuper ? t("eyebrow") : t("eyebrowAdmin")}
                </SectionEyebrow>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
                    {t("title")}
                  </h1>
                  {isSuper && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-violet-200/70 dark:border-violet-500/30 bg-violet-50 dark:bg-violet-500/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-violet-700 dark:text-violet-300">
                      {t("superAdminBadge")}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex items-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 p-0.5 backdrop-blur-sm">
                  {RANGES.map((r: typeof RANGES[number]) => (
                    <button
                      key={r.value}
                      onClick={() => setRange(r.value)}
                      disabled={loading}
                      className={`cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                        range === r.value
                          ? "bg-rose-500 text-white shadow-sm shadow-rose-500/25"
                          : "text-stone-600 dark:text-stone-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                      }`}
                    >
                      {t(`range.${r.value}`)}
                    </button>
                  ))}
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
            </div>

        <SectionDivider className="my-6" size={11} />

            {loading && !data && <DashboardSkeleton />}

            {error && !loading && (
              <ErrorState title={t("errorTitle")} message={error} onRetry={() => void load()} />
            )}

            {data && !error && (
              <div className="space-y-6 sm:space-y-8">
                {/* KPI strip */}
                <KpiStrip summary={data.summary} />

                {/* Super-admin charts */}
                {data.scope === "super_admin" && (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    <ChartCard>
                      <MetricChartCard
                        title={t("charts.revenue")}
                        data={data.analytics.revenueTrend}
                        range={range}
                        color="#10b981"
                        metricLabel="revenue"
                      />
                    </ChartCard>
                    <ChartCard>
                      <MetricChartCard
                        title={t("charts.orders")}
                        data={data.analytics.ordersTrend}
                        range={range}
                        color="#0ea5e9"
                        metricLabel="orders"
                      />
                    </ChartCard>
                    <ChartCard>
                      <MetricChartCard
                        title={t("charts.customers")}
                        data={data.analytics.customersTrend}
                        range={range}
                        color="#8b5cf6"
                        metricLabel="signups"
                      />
                    </ChartCard>
                  </div>
                )}

                {/* Recent orders + low stock */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <SectionCard
                    title={t("recentOrders.title")}
                    subtitle={t("recentOrders.subtitle")}
                    icon={<ShoppingCart className="h-4 w-4" />}
                  >
                    {data.recentOrders.length === 0 ? (
                      <EmptyRow text={t("recentOrders.empty")} />
                    ) : (
                      <ul className="divide-y divide-stone-100 dark:divide-stone-800">
                        {data.recentOrders.map((o) => (
                          <li
                            key={o.id}
                            className="flex items-center justify-between gap-3 py-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-stone-800 dark:text-stone-100">
                                {o.orderNumber}
                              </p>
                              <p className="truncate text-[11px] text-stone-500 dark:text-stone-400">
                                {o.customerName}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${
                                ORDER_STATUS_STYLES[o.orderStatus] ??
                                "border-stone-200/70 dark:border-stone-700/70 bg-stone-50 dark:bg-stone-800/60 text-stone-600 dark:text-stone-300"
                              }`}
                            >
                              {ORDER_STATUS_KEYS[o.orderStatus]
                                ? t(ORDER_STATUS_KEYS[o.orderStatus] as never)
                                : o.orderStatus.replace(/_/g, " ")}
                            </span>
                            <span className="shrink-0 text-xs font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                              {formatCurrency(o.total)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </SectionCard>

                  <SectionCard
                    title={t("lowStock.title")}
                    subtitle={t("lowStock.subtitle")}
                    icon={<AlertTriangle className="h-4 w-4 text-amber-500 dark:text-amber-400" />}
                  >
                    {data.lowStock.length === 0 ? (
                      <EmptyRow text={t("lowStock.empty")} />
                    ) : (
                      <ul className="divide-y divide-stone-100 dark:divide-stone-800">
                        {data.lowStock.map((v) => (
                          <li
                            key={v.id}
                            className="flex items-center justify-between gap-3 py-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-stone-800 dark:text-stone-100">
                                {v.productName}
                              </p>
                              <p className="truncate text-[11px] text-stone-500 dark:text-stone-400">
                                {v.variantName ?? "—"} · {v.sku}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                                v.stock === 0
                                  ? "border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
                                  : "border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300"
                              }`}
                            >
                              {t("lowStock.left", { count: v.stock })}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </SectionCard>
                </div>

                {/* Super-admin breakdowns */}
                {data.scope === "super_admin" && (
                  <SuperAdminBreakdowns data={data} />
                )}
              </div>
            )}
      </div>
    </PageWrapper>
  );
}

/* ================================================================== */
/*  Super-admin-only block                                             */
/* ================================================================== */

function SuperAdminBreakdowns({ data }: { data: SuperAdminPayload }) {
  const t = useTranslations("admin.dashboard");

  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard
          title={t("orderStatusCard.title")}
          subtitle={t("orderStatusCard.subtitle")}
          icon={<BarChart3 className="h-4 w-4" />}
        >
          <BarList
            items={data.analytics.orderStatusMix.map((s) => ({
              label: ORDER_STATUS_KEYS[s.label]
                ? t(ORDER_STATUS_KEYS[s.label] as never)
                : s.label.replace(/_/g, " "),
              value: s.count,
              format: count,
            }))}
          />
        </SectionCard>

        <SectionCard
          title={t("paymentMethods.title")}
          subtitle={t("paymentMethods.subtitle")}
          icon={<IndianRupee className="h-4 w-4" />}
        >
          <BarList
            items={data.analytics.paymentMethodMix.map((p) => ({
              label: p.label,
              value: p.count,
              format: count,
              trailing: formatCurrency(p.revenue),
            }))}
          />
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard
          title={t("topProducts.title")}
          subtitle={t("topProducts.subtitle")}
          icon={<Package className="h-4 w-4" />}
        >
          <BarList
            items={data.analytics.topProducts.map((p) => ({
              label: p.name,
              sub: p.sku,
              value: p.revenue,
              format: formatCurrency,
              trailing: t("topProducts.units", { count: count(p.units) }),
            }))}
          />
        </SectionCard>

        <SectionCard
          title={t("topCategories.title")}
          subtitle={t("topCategories.subtitle")}
          icon={<TrendingUp className="h-4 w-4" />}
        >
          <BarList
            items={data.analytics.topCategories.map((c) => ({
              label: c.name,
              value: c.revenue,
              format: formatCurrency,
              trailing: t("topCategories.orders", { count: count(c.orders) }),
            }))}
          />
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <MiniStats
          title={t("cartFunnel.title")}
          icon={<ShoppingCart className="h-4 w-4" />}
          rows={[
            [t("cartFunnel.total"), count(data.analytics.cartMetrics.total)],
            [t("cartFunnel.active"), count(data.analytics.cartMetrics.active)],
            [
              t("cartFunnel.converted"),
              `${count(data.analytics.cartMetrics.converted)} · ${pct(
                data.analytics.cartMetrics.conversionRate,
              )}`,
            ],
            [
              t("cartFunnel.abandoned"),
              `${count(data.analytics.cartMetrics.abandoned)} · ${pct(
                data.analytics.cartMetrics.abandonmentRate,
              )}`,
            ],
          ]}
        />
        <MiniStats
          title={t("customersCard.title")}
          icon={<Users className="h-4 w-4" />}
          rows={[
            [t("customersCard.total"), count(data.analytics.customerMetrics.total)],
            [
              t("customersCard.newInRange"),
              count(data.analytics.customerMetrics.newInRange),
            ],
            [t("customersCard.buyers"), count(data.analytics.customerMetrics.buyers)],
            [
              t("customersCard.repeat"),
              `${count(data.analytics.customerMetrics.repeatBuyers)} · ${pct(
                data.analytics.customerMetrics.repeatRate,
              )}`,
            ],
          ]}
        />
        <MiniStats
          title={t("featureToggles.title")}
          icon={<BadgeCheck className="h-4 w-4" />}
          rows={[
            [t("featureToggles.total"), count(data.analytics.settingsOverview.total)],
            [t("featureToggles.active"), count(data.analytics.settingsOverview.active)],
            [
              t("featureToggles.cached"),
              count(data.analytics.settingsOverview.cached),
            ],
          ]}
        />
      </div>
    </>
  );
}

/* ================================================================== */
/*  Sub-components                                                     */
/* ================================================================== */

function KpiStrip({ summary }: { summary: Summary }) {
  const t = useTranslations("admin.dashboard");

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <Kpi
        label={t("kpi.revenue")}
        value={formatCurrency(summary.totalRevenue)}
        icon={<IndianRupee className="h-3.5 w-3.5" />}
        tone="emerald"
      />
      <Kpi
        label={t("kpi.orders")}
        value={count(summary.totalOrders)}
        hint={t("kpi.pending", { count: count(summary.pendingOrders) })}
        icon={<ShoppingCart className="h-3.5 w-3.5" />}
        tone="sky"
      />
      <Kpi
        label={t("kpi.aov")}
        value={formatCurrency(summary.averageOrderValue)}
        icon={<TrendingUp className="h-3.5 w-3.5" />}
        tone="violet"
      />
      <Kpi
        label={t("kpi.customers")}
        value={count(summary.totalCustomers)}
        icon={<Users className="h-3.5 w-3.5" />}
        tone="neutral"
      />
      <Kpi
        label={t("kpi.lowStock")}
        value={count(summary.lowStockCount)}
        hint={t("kpi.activeProducts", {
          count: count(summary.activeProducts),
        })}
        icon={<AlertTriangle className="h-3.5 w-3.5" />}
        tone={summary.lowStockCount > 0 ? "amber" : "neutral"}
      />
    </div>
  );
}

function Kpi({
  label,
  value,
  hint,
  icon,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: React.ReactNode;
  tone: "neutral" | "emerald" | "sky" | "violet" | "amber";
}) {
  const tones: Record<typeof tone, string> = {
    neutral: "text-stone-500 dark:text-stone-400",
    emerald: "text-emerald-600 dark:text-emerald-400",
    sky: "text-sky-600 dark:text-sky-400",
    violet: "text-violet-600 dark:text-violet-400",
    amber: "text-amber-600 dark:text-amber-400",
  };

  return (
    <div className="group rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-3 py-3 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl sm:px-4 sm:py-3.5">
      <div className="flex items-center gap-1.5">
        <span className={tones[tone]}>{icon}</span>
        <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-rose-500/80 dark:text-rose-400/80">
          {label}
        </p>
      </div>
      <p className="mt-1.5 truncate text-base font-semibold tabular-nums text-stone-900 dark:text-stone-100 sm:text-lg">
        {value}
      </p>
      {hint && (
        <p className="mt-0.5 truncate text-[10px] text-stone-400 dark:text-stone-500">{hint}</p>
      )}
    </div>
  );
}

function ChartCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-5">
      {children}
    </div>
  );
}

function SectionCard({
  title,
  subtitle,
  icon,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 backdrop-blur-sm sm:rounded-3xl">
      <header className="flex items-start gap-3 border-b border-stone-100 dark:border-stone-800 px-4 py-3.5 sm:px-5">
        {icon && (
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">{title}</h2>
          {subtitle && <p className="text-[11px] text-stone-500 dark:text-stone-400">{subtitle}</p>}
        </div>
      </header>
      <div className="px-4 py-3 sm:px-5 sm:py-4">{children}</div>
    </section>
  );
}

function BarList({
  items,
}: {
  items: {
    label: string;
    sub?: string;
    value: number;
    format: (n: number) => string;
    trailing?: string;
  }[];
}) {
  const t = useTranslations("admin.dashboard");

  if (items.length === 0) return <EmptyRow text={t("noData")} />;
  const max = Math.max(...items.map((i) => i.value), 1);

  return (
    <ul className="space-y-2.5">
      {items.map((it, i) => {
        const width = Math.max((it.value / max) * 100, 4);
        return (
          <li key={`${it.label}-${i}`}>
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium capitalize text-stone-800 dark:text-stone-100">
                  {it.label}
                </p>
                {it.sub && (
                  <p className="truncate font-mono text-[10px] text-stone-400 dark:text-stone-500">
                    {it.sub}
                  </p>
                )}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                  {it.format(it.value)}
                </p>
                {it.trailing && (
                  <p className="text-[10px] tabular-nums text-stone-500 dark:text-stone-400">
                    {it.trailing}
                  </p>
                )}
              </div>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-rose-50 dark:bg-rose-500/10">
              <div
                className="h-full rounded-full bg-rose-400/80 transition-all"
                style={{ width: `${width}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function MiniStats({
  title,
  icon,
  rows,
}: {
  title: string;
  icon: React.ReactNode;
  rows: [string, string][];
}) {
  return (
    <div className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm sm:rounded-3xl">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
          {icon}
        </span>
        <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">{title}</h3>
      </div>
      <dl className="space-y-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-3">
            <dt className="truncate text-[11px] font-medium uppercase tracking-wider text-rose-500/80 dark:text-rose-400/80">
              {k}
            </dt>
            <dd className="shrink-0 text-xs font-semibold tabular-nums text-stone-900 dark:text-stone-100">
              {v}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function EmptyRow({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2 py-6 text-xs text-stone-500 dark:text-stone-400">
      <AlertCircle className="h-3.5 w-3.5" />
      {text}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="h-20 animate-pulse rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/70 dark:bg-stone-900/70 backdrop-blur-sm sm:rounded-3xl"
          />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="h-56 animate-pulse rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/70 dark:bg-stone-900/70 backdrop-blur-sm sm:rounded-3xl"
          />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <div
            key={i}
            className="h-56 animate-pulse rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/70 dark:bg-stone-900/70 backdrop-blur-sm sm:rounded-3xl"
          />
        ))}
      </div>
    </div>
  );
}


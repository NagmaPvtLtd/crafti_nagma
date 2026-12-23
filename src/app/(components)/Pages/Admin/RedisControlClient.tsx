"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { Database, Trash2 } from "lucide-react";
import toast from "react-hot-toast";

import PageWrapper from "../../utils/PageWrapper";
import ErrorState from "../../utils/ErrorState";
import ConfirmDialog from "../../utils/ConfirmDialog";
import CustomLoader from "../../CustomLoader";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";

const BASE = "/api/admin/redis";
const FLUSH_URL = "/api/admin/redis/flush";

type RedisKeyEntry = {
  key: string;
  ttl: number;
};

type RedisCacheGroup = {
  id: string;
  keys: RedisKeyEntry[];
};

type RedisCacheResponse = {
  ok: true;
  groups: RedisCacheGroup[];
  totalKeys: number;
};

/**
 * Public API endpoint a cache namespace is filled from. Used as the group
 * heading so admins can tell at a glance which route produced those keys.
 * Namespaces without an API source (e.g. setting toggles, rate limits) fall
 * back to a translated label.
 */
const GROUP_API_ROUTES: Record<string, { method: string; path: string }> = {
  product_variant: {
    method: "GET",
    path: "/api/public/collections/product",
  },
  product_reviews: { method: "GET", path: "/api/public/reviews" },
  collections_catalogue_rows: {
    method: "GET",
    path: "/api/public/collections",
  },
  landing_total_orders_completed: {
    method: "GET",
    path: "/api/public/landing-page/total-orders-completed",
  },
  landing_promo_announcement_bar: {
    method: "GET",
    path: "/api/public/landing-page/promo-announcement-bar",
  },
  landing_slider_hero_products: {
    method: "GET",
    path: "/api/public/landing-page/slider-hero-products",
  },
  landing_reviews_hero_random: {
    method: "GET",
    path: "/api/public/landing-page/reviews-hero-random",
  },
};

function groupLabel(
  id: string,
  t: ReturnType<typeof useTranslations<"admin.redis">>,
): string {
  switch (id) {
    case "product_variant":
      return t("categories.productVariant");
    case "product_reviews":
      return t("categories.productReviews");
    case "collections_catalogue_rows":
      return t("categories.collectionsCatalogue");
    case "landing_total_orders_completed":
      return t("categories.landingOrders");
    case "landing_promo_announcement_bar":
      return t("categories.landingPromo");
    case "landing_slider_hero_products":
      return t("categories.landingSlider");
    case "landing_reviews_hero_random":
      return t("categories.landingReviews");
    case "setting_toggle_cache":
      return t("categories.settingToggle");
    case "ratelimit":
      return t("categories.rateLimit");
    case "geo_intel":
      return t("categories.geoIntel");
    case "login_fail":
      return t("categories.loginFail");
    case "heartbeat_last_check":
      return t("categories.heartbeat");
    case "other":
      return t("categories.other");
    default:
      return id;
  }
}

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0) return secs > 0 ? `${minutes}m ${secs}s` : `${minutes}m`;
  return `${secs}s`;
}

export default function RedisControlClient() {
  const t = useTranslations("admin.redis");
  const [data, setData] = useState<RedisCacheResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [flushing, setFlushing] = useState(false);
  /** Bumped by retry and after a flush to re-run the fetch effect. */
  const [reloadToken, setReloadToken] = useState(0);

  const retry = () => {
    setLoading(true);
    setError(null);
    setReloadToken((token) => token + 1);
  };

  useEffect(() => {
    let cancelled = false;

    const fetchKeys = async () => {
      try {
        const { data: response } = await axios.get<RedisCacheResponse>(BASE, {
          withCredentials: true,
        });
        if (cancelled) return;
        setData(response);
        setError(null);
      } catch (e) {
        if (cancelled) return;
        setError(getAxiosErrorMessage(e, t("loadFailed")));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void fetchKeys();

    return () => {
      cancelled = true;
    };
  }, [reloadToken, t]);

  const groups = useMemo(() => data?.groups ?? [], [data]);
  const totalKeys = data?.totalKeys ?? 0;

  async function flushAll() {
    if (flushing) return;
    setFlushing(true);
    try {
      const { data: response } = await axios.post<{
        ok: true;
        deletedKeys: number;
      }>(FLUSH_URL, {}, { withCredentials: true });
      toast.success(t("flushed", { count: response.deletedKeys }));
      setConfirmOpen(false);
      setError(null);
      setReloadToken((token) => token + 1);
    } catch (e) {
      toast.error(getAxiosErrorMessage(e, t("flushFailed")));
    } finally {
      setFlushing(false);
    }
  }

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <SectionEyebrow href="/admin">{t("eyebrow")}</SectionEyebrow>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
              {t("title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:text-base">
              {t("desc")}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            disabled={loading || flushing || totalKeys === 0}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-300 dark:border-rose-500/40 bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-200 dark:shadow-black/40 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {flushing ? t("flushing") : t("flushAll")}
          </button>
        </div>

        <SectionDivider className="my-6" size={11} />

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-4 py-3 backdrop-blur-sm sm:rounded-3xl">
            <Database className="h-4 w-4 text-rose-500 dark:text-rose-400" />
            <span className="text-[10px] font-semibold tracking-wider text-rose-500/80 dark:text-rose-400/80 uppercase">
              {t("statKeys")}
            </span>
            <span className="text-base font-semibold tabular-nums text-stone-900 dark:text-stone-100 sm:text-lg">
              {totalKeys}
            </span>
          </div>
          <p className="text-[11px] text-stone-500 dark:text-stone-400">{t("note")}</p>
        </div>

        <div className="mt-6">
          {loading && !data ? (
            <CustomLoader fullScreen={false} label={t("loading")} />
          ) : error ? (
            <ErrorState
              title={t("errorTitle")}
              message={error}
              onRetry={retry}
            />
          ) : totalKeys === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-12 text-center backdrop-blur-sm sm:rounded-3xl">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
                <Database className="h-5 w-5" />
              </div>
              <h2 className="mt-3 text-sm font-semibold text-stone-900 dark:text-stone-100">
                {t("emptyTitle")}
              </h2>
              <p className="mt-1 max-w-sm text-xs text-stone-600 dark:text-stone-300">
                {t("emptyBody")}
              </p>
            </div>
          ) : (
            <div className="space-y-7">
              {groups.map((group) => {
                const route = GROUP_API_ROUTES[group.id];
                return (
                  <section key={group.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                      <h2
                        className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-semibold tracking-tight text-stone-900 dark:text-stone-100"
                        title={route ? groupLabel(group.id, t) : undefined}
                      >
                        {route ? (
                          <>
                            <span className="shrink-0 rounded-md border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide text-emerald-700 dark:text-emerald-300">
                              {route.method}
                            </span>
                            <code className="font-mono text-[13px] break-all text-stone-900 dark:text-stone-100">
                              {route.path}
                            </code>
                          </>
                        ) : (
                          groupLabel(group.id, t)
                        )}
                      </h2>
                      <span className="rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                        {t("keyCount", { count: group.keys.length })}
                      </span>
                    </div>

                    {group.keys.length === 0 ? (
                      <p className="mt-2 rounded-2xl border border-dashed border-stone-200 dark:border-stone-700 bg-white/60 dark:bg-stone-900/60 px-4 py-3 text-xs text-stone-500 dark:text-stone-400 sm:rounded-3xl">
                        {t("groupEmpty")}
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {group.keys.map((entry) => (
                          <li
                            key={entry.key}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-4 py-2.5 backdrop-blur-sm transition-all hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl"
                          >
                            <code className="min-w-0 flex-1 text-xs font-mono break-all text-stone-800 dark:text-stone-100">
                              {entry.key}
                            </code>
                            <span className="shrink-0 rounded-full border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 px-2.5 py-0.5 text-[10px] font-semibold tabular-nums text-stone-600 dark:text-stone-300">
                              {entry.ttl === -1
                                ? t("ttlNoExpiry")
                                : entry.ttl < 0
                                  ? t("ttlExpired")
                                  : t("ttlExpires", {
                                      time: formatDuration(entry.ttl),
                                    })}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>

        <ConfirmDialog
          open={confirmOpen}
          title={t("flushDialogTitle")}
          description={t("flushDialogBody")}
          confirmLabel={t("flushAll")}
          cancelLabel={t("cancel")}
          loading={flushing}
          onConfirm={() => void flushAll()}
          onClose={() => setConfirmOpen(false)}
        />
      </div>
    </PageWrapper>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import axios from "axios";
import toast from "react-hot-toast";
import { AlertCircle, Package, RefreshCw, Search, X } from "lucide-react";

import CustomLoader from "../../CustomLoader";
import PageWrapper from "../../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import SearchCountdownButton from "../../utils/SearchCountdownButton";
import { useDebouncedValue } from "../../utils/Hooks/useDebouncedValue";
import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import type { OrdersResponse, OrderView } from "../../../../types/Order/Order.types";
import {
  ManagerOrderCard,
  matchesOrderContact,
} from "./ManagerOrdersClient";

/**
 * Manager page for cancelled or rejected paid orders that need a manual UPI refund.
 */
export default function CancellationRefundsClient() {
  const t = useTranslations("manager.cancellationRefunds");
  const router = useRouter();

  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [refundingId, setRefundingId] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput);

  useEffect(() => {
    const apply = () => setSearch(debouncedSearch.trim());
    apply();
  }, [debouncedSearch]);

  const runSearch = () => {
    setSearch(searchInput.trim());
  };

  const hasActiveFilters = searchInput.length > 0;

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
  };

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setLoading(true);
      setError(null);

      try {
        const { data } = await axios.get<OrdersResponse>(
          "/api/manager/cancellation-refunds",
        );
        if (cancelled) return;
        setOrders(data.orders);
      } catch (err) {
        if (cancelled) return;

        const status = axios.isAxiosError(err) ? err.response?.status : null;
        if (status === 401) {
          router.push(
            `/login?callbackUrl=${encodeURIComponent("/manager/cancellation-refunds")}`,
          );
          return;
        }

        setError(getApiErrorMessage(err, t("loadFailed")));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [reloadKey, router, t]);

  async function markRefunded(order: OrderView) {
    setRefundingId(order.id);

    try {
      const { data } = await axios.patch<{
        ok: true;
        order: {
          id: string;
          orderNumber: string;
          paymentStatus: OrderView["paymentStatus"];
        };
      }>(`/api/manager/cancellation-refunds/${order.id}`);

      setOrders((prev) =>
        prev.map((item) =>
          item.id === order.id
            ? { ...item, paymentStatus: data.order.paymentStatus }
            : item,
        ),
      );
      toast.success(t("refundDone"));
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("refundFailed")));
    } finally {
      setRefundingId(null);
    }
  }

  const isSearching = search.trim().length > 0;
  const matchingOrders = isSearching
    ? orders.filter((order) => matchesOrderContact(order, search))
    : [];
  const otherOrders = isSearching
    ? orders.filter((order) => !matchesOrderContact(order, search))
    : [];

  const renderOrderCard = (order: OrderView) => (
    <ManagerOrderCard
      key={order.id}
      order={order}
      mode="refunds"
      refunding={refundingId === order.id}
      onMarkRefunded={(picked) => void markRefunded(picked)}
    />
  );

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <SectionEyebrow>{t("eyebrow")}</SectionEyebrow>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
              {t("title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:text-base">
              {t("subtitle")}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden
            />
            {t("refresh")}
          </button>
        </div>

        <SectionDivider className="my-6" size={11} />

        <div className="mt-5 rounded-2xl border border-white/60 dark:border-stone-700/60 backdrop-blur-sm sm:rounded-3xl">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                runSearch();
              }}
              className="relative flex-1"
            >
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
              <input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder={t("searchPlaceholder")}
                aria-label={t("searchAria")}
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 py-2 pr-20 pl-9 text-xs text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 transition-colors focus:border-rose-300 dark:focus:border-rose-500/40 focus:outline-none focus:ring-1 focus:ring-rose-300 dark:focus:ring-rose-500/40"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput("")}
                  aria-label={t("clearSearch")}
                  className="absolute top-1/2 right-10 -translate-y-1/2 cursor-pointer rounded p-1 text-stone-400 dark:text-stone-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                >
                  <X className="h-3.5 w-3.5" />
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
                className="absolute top-1/2 right-2 -translate-y-1/2"
              />
            </form>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="cursor-pointer rounded-xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15"
              >
                {t("clearFilters")}
              </button>
            )}
          </div>
        </div>

        <SectionDivider className="my-6" size={11} />

        {loading ? (
          <CustomLoader fullScreen={false} label={t("loading")} />
        ) : error ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-rose-200/70 dark:border-rose-500/30 bg-white/85 dark:bg-stone-900/85 px-6 py-12 text-center backdrop-blur-sm sm:rounded-3xl">
            <AlertCircle className="h-6 w-6 text-rose-400" aria-hidden />
            <p className="mt-3 text-sm text-stone-600 dark:text-stone-300">{error}</p>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
            >
              {t("tryAgain")}
            </button>
          </div>
        ) : orders.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
            <span className="flex h-14 w-14 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-400">
              <Package aria-hidden className="h-6 w-6" strokeWidth={1.5} />
            </span>
            <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              {t("emptyTitle")}
            </h3>
            <p className="max-w-xs text-sm leading-relaxed text-stone-500 dark:text-stone-400">
              {t("emptyBody")}
            </p>
          </div>
        ) : isSearching ? (
          <>
            {matchingOrders.length > 0 ? (
              <div className="space-y-4">
                {matchingOrders.map(renderOrderCard)}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-10 text-center backdrop-blur-sm sm:rounded-3xl">
                <p className="text-sm text-stone-600 dark:text-stone-300">{t("noMatches")}</p>
              </div>
            )}
            {otherOrders.length > 0 && (
              <>
                <SectionDivider className="my-6" size={11} />
                <div className="space-y-4">
                  {otherOrders.map(renderOrderCard)}
                </div>
              </>
            )}
          </>
        ) : (
          <div className="space-y-4">{orders.map(renderOrderCard)}</div>
        )}
      </div>
    </PageWrapper>
  );
}

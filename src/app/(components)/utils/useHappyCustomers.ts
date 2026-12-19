"use client";

import { useEffect, useState } from "react";
import axios from "axios";

import type { CompletedOrdersCountResponse } from "../../../types/Order.types";

/*
 * One in-flight count request, shared by every mounted consumer. In
 * development React mounts an effect twice (mount → cleanup → mount); without
 * this, the cleanup aborts the first request and DevTools shows a cancelled
 * `completed-count` call even though the figure eventually loads. Keeping the
 * request alive also avoids a duplicate hit when both the landing hero and the
 * About stats ask for the same number. It clears once settled, so a later
 * navigation reads a fresh count.
 */
let inFlightCount: Promise<number | null> | null = null;

function loadCompletedOrders(): Promise<number | null> {
  if (inFlightCount) return inFlightCount;

  inFlightCount = axios
    .get<CompletedOrdersCountResponse>(
      "/api/public/landing-page/total-orders-completed",
    )
    .then((res) => {
      if (!res.data.ok) return null;
      const count = Number(res.data.count);
      return Number.isFinite(count) && count >= 0 ? count : null;
    })
    .catch(() => {
      /* Nothing to show yet; the caller decides what a missing count means. */
      return null;
    });

  void inFlightCount.finally(() => {
    inFlightCount = null;
  });

  return inFlightCount;
}

/**
 * The happy-customer figure shown around the storefront.
 *
 * The number comes from `/api/public/landing-page/total-orders-completed`,
 * which is delivered orders plus the manager's `OFFLINE_ORDERS_COUNT` value.
 * There is no hard-coded base any more, so until the request lands the figure
 * is `0` and `ready` is `false` — that is what makes the counter run its own
 * slow placeholder roll (0 → 100, painted and driven by CSS from the first
 * paint regardless of when this effect fires). The count-up only starts once
 * `ready` is true, so the placeholder's current digit flows straight into the
 * real number.
 *
 * A failed request still settles (`ready` becomes true) with `0`: a shopper must
 * never be left looking at a spinner that will not finish.
 */
export function useHappyCustomers() {
  const [count, setCount] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void loadCompletedOrders().then((value) => {
      if (cancelled) return;
      setCount(value ?? 0);
      setReady(true);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return { value: count, ready };
}

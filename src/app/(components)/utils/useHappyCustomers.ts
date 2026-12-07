"use client";

import { useEffect, useState } from "react";
import axios from "axios";

import type { CompletedOrdersCountResponse } from "../../../types/Order.types";
import { baseHappyCustomers } from "../../../utils/main.util";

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
      return Number.isFinite(count) && count > 0 ? count : null;
    })
    .catch(() => {
      /* Keep the base figure. */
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
 * Starts at `baseHappyCustomers` so the number is never blank, then adds the
 * completed orders count once it arrives. If the request fails the base stays,
 * because a failed count is not an error a shopper should ever see.
 *
 * The base alone is shown until the count arrives, so the figure is never
 * blank and never drops: a count of 0 or a failed request both leave it at
 * `baseHappyCustomers`. See /api/public/landing-page/total-orders-completed
 */
export function useHappyCustomers() {
  const [completedOrders, setCompletedOrders] = useState<number | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void loadCompletedOrders().then((count) => {
      if (cancelled || count === null) return;
      setCompletedOrders(count);
      setReady(true);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return {
    value: baseHappyCustomers + (completedOrders ?? 0),
    ready,
  };
}

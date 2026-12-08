"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

const PROBE_TIMEOUT_MS = 4000;

/**
 * Is the app reachable right now?
 *
 * The probe is cache-busted and `no-store`, so a stale HTTP cache or a service
 * worker answer cannot report "online" for a request that never left the device.
 * `navigator.onLine` alone is not enough: it reports the adapter, not the site.
 */
async function isReachable(): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);

  try {
    const response = await fetch(`/manifest.webmanifest?probe=${Date.now()}`, {
      cache: "no-store",
      signal: controller.signal,
    });

    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The offline page's retry control.
 *
 * It is a real `<a href>` first and a scripted control second, on purpose: this
 * page can be the service worker's cached HTML, and if that copy references a
 * chunk the browser no longer has, nothing hydrates and a bare `<button>` would
 * be dead on arrival. The anchor navigates on its own in that case. When the
 * script is alive it takes over: the control disables itself, says
 * `busyLabel` ("Connecting…") and probes the network before deciding where to
 * go, so a second tap cannot start a second probe and the shopper can see that
 * something is happening.
 *
 * - reachable → a hard navigation to the storefront in the visitor's language;
 * - unreachable → a real page refresh, which re-runs `OfflineGate` from scratch
 *   instead of sitting on the same pixels.
 *
 * Coming back online fires the same refresh by itself.
 */
export default function RetryButton({
  label,
  busyLabel,
  href,
}: {
  label: string;
  busyLabel: string;
  /** Locale-aware storefront path, used when the script is not running. */
  href: string;
}) {
  const [checking, setChecking] = useState(false);

  const reload = useCallback(() => {
    window.location.reload();
  }, []);

  const retry = useCallback(
    async (event: React.MouseEvent<HTMLAnchorElement>) => {
      /* No script means this handler never runs and the anchor navigates by
         itself, which is the fallback we want. */
      event.preventDefault();
      if (checking) return;

      setChecking(true);

      const online = await isReachable();

      if (online) {
        window.location.replace(href);
        return;
      }

      /* Still offline: refresh anyway, so the gate re-checks and the page
         visibly restarts rather than pretending the tap was ignored. */
      window.location.reload();
    },
    [checking, href],
  );

  useEffect(() => {
    window.addEventListener("online", reload);
    return () => window.removeEventListener("online", reload);
  }, [reload]);

  return (
    <a
      href={href}
      onClick={retry}
      aria-busy={checking}
      aria-disabled={checking}
      className={`flex w-full items-center justify-center gap-2 rounded-xl bg-rose-500 py-2.5 text-sm font-medium text-white transition-colors hover:bg-rose-600 ${
        checking
          ? "pointer-events-none bg-rose-400 opacity-80"
          : "cursor-pointer"
      }`}
    >
      {checking ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <RefreshCw className="h-4 w-4" />
      )}
      {checking ? busyLabel : label}
    </a>
  );
}

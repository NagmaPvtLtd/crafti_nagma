"use client";

import { useEffect, useState } from "react";
import CustomLoader from "../../(components)/CustomLoader";
import { useRouter } from "../../../i18n/routing";

const MIN_CHECK_MS = 600;
const PROBE_TIMEOUT_MS = 4000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function isReachable(): Promise<boolean> {
  if (!navigator.onLine) return false;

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

export default function OfflineGate({ label }: { label: string }) {
  const router = useRouter();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const verify = async () => {
      const startedAt = Date.now();
      const online = await isReachable();
      const remaining = MIN_CHECK_MS - (Date.now() - startedAt);

      if (remaining > 0) await sleep(remaining);
      if (cancelled) return;

      if (online) {
        router.replace("/");
        return;
      }

      setChecking(false);
    };

    const timer = setTimeout(verify, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [router]);

  if (!checking) return null;

  return (
    <div
      id="offline-gate"
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-stone-900"
    >
      <style>{`#offline-gate{animation:offline-gate-hide 0s linear 9s forwards}@keyframes offline-gate-hide{to{visibility:hidden;opacity:0}}`}</style>
      <CustomLoader label={label} variant="content" />
    </div>
  );
}

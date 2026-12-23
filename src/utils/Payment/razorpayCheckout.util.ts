/**
 * Loads the Razorpay checkout script and resolves when `window.Razorpay` is
 * ready.
 *
 * The load is shared: concurrent calls wait on one in-flight promise and only
 * one `<script>` tag is added. A failed, timed-out or unusable load rejects,
 * removes its script tag and resets the shared promise, so the next call
 * injects a fresh script and can succeed without a page reload.
 */

import { RAZORPAY_CHECKOUT_TIMEOUT_SECONDS } from "./paymentLock.util";

const RAZORPAY_CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

/** How long one script load may take before it fails. */
export const RAZORPAY_SCRIPT_LOAD_TIMEOUT_MS = 12_000;

/* Checkout timeout (300 s) is shorter than the server lock (330 s), so the
   modal always closes before the payment lock expires. */
export { RAZORPAY_CHECKOUT_TIMEOUT_SECONDS };

let loadPromise: Promise<void> | null = null;

export function loadRazorpayCheckout(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(
      new Error("Razorpay checkout is only available in the browser"),
    );
  }

  if (typeof window.Razorpay === "function") return Promise.resolve();
  if (loadPromise) return loadPromise;

  loadPromise = new Promise<void>((resolve, reject) => {
    /* A leftover tag without the global (a failed or stale load from a
       previous attempt) cannot be revived; remove it and load fresh. */
    document
      .querySelectorAll<HTMLScriptElement>(
        `script[src="${RAZORPAY_CHECKOUT_SRC}"]`,
      )
      .forEach((tag) => tag.remove());

    const script = document.createElement("script");
    let settled = false;
    let timer: number | null = null;

    const cleanup = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      script.onload = null;
      script.onerror = null;
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      script.remove();
      loadPromise = null;
      reject(new Error(message));
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      cleanup();
      loadPromise = null;
      resolve();
    };

    script.src = RAZORPAY_CHECKOUT_SRC;
    script.async = true;
    script.onload = () => {
      if (typeof window.Razorpay === "function") succeed();
      else fail("Razorpay checkout did not load");
    };
    script.onerror = () => fail("Could not load Razorpay checkout");

    timer = window.setTimeout(() => {
      fail("Razorpay checkout took too long to load");
    }, RAZORPAY_SCRIPT_LOAD_TIMEOUT_MS);

    document.body.appendChild(script);
  });

  return loadPromise;
}

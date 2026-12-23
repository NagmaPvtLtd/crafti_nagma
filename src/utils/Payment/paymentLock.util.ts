/**
 * Shared payment window. Razorpay Checkout has its own timeout; the server
 * lock is that timeout plus a buffer so the lock always outlives Checkout.
 */

/** Razorpay Checkout modal timeout, passed as `timeout` in seconds. */
export const RAZORPAY_CHECKOUT_TIMEOUT_SECONDS = 300;

/** Extra seconds the server lock stays active after Checkout closes. */
export const PAYMENT_LOCK_BUFFER_SECONDS = 30;

/** Server payment lock: Checkout timeout plus the buffer (330 seconds). */
export const PAYMENT_LOCK_SECONDS =
  RAZORPAY_CHECKOUT_TIMEOUT_SECONDS + PAYMENT_LOCK_BUFFER_SECONDS;

export const PAYMENT_LOCK_MINUTES = PAYMENT_LOCK_SECONDS / 60;
export const PAYMENT_LOCK_MS = PAYMENT_LOCK_SECONDS * 1000;

/**
 * Minutes left on an active payment lock, or `null` when the lock is free.
 *
 * `lockUntil` is the UTC `YYYY-MM-DD HH:MM:SS` string read from
 * `orders.payment_lock_until`; `now` uses the same format. The returned value
 * is at least 1, so a message can always tell the shopper how long to wait.
 */
export function paymentLockRetryMinutes(
  lockUntil: string | null | undefined,
  now: string,
): number | null {
  if (!lockUntil || lockUntil <= now) return null;
  const remainingMs = Date.parse(`${lockUntil.replace(" ", "T")}Z`) - Date.now();
  if (!Number.isFinite(remainingMs)) return 1;
  return Math.max(1, Math.ceil(remainingMs / 60_000));
}

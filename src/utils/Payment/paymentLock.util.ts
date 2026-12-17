/** Shared 5-minute payment lock window for the server lock and Razorpay Checkout. */

export const PAYMENT_LOCK_MINUTES = 5;
export const PAYMENT_LOCK_SECONDS = PAYMENT_LOCK_MINUTES * 60;
export const PAYMENT_LOCK_MS = PAYMENT_LOCK_SECONDS * 1000;

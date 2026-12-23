import crypto from "node:crypto";

import { formatSqlDateTime } from "../ValueFetcher/getDateTime.util";

const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

export class RazorpayApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "RazorpayApiError";
    this.status = status;
  }
}

export function getRazorpayKeyId(): string {
  const value = process.env.RAZORPAY_KEY_ID;
  if (!value) throw new Error("RAZORPAY_KEY_ID is not configured");
  return value;
}

export function getRazorpayKeySecret(): string {
  const value = process.env.RAZORPAY_KEY_SECRET;
  if (!value) throw new Error("RAZORPAY_KEY_SECRET is not configured");
  return value;
}

export function getRazorpayWebhookSecret(): string {
  const value = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!value) throw new Error("RAZORPAY_WEBHOOK_SECRET is not configured");
  return value;
}

function authorizationHeader(): string {
  const keyId = getRazorpayKeyId();
  const keySecret = getRazorpayKeySecret();
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
}

type RazorpayErrorBody = {
  error?: {
    description?: string;
    message?: string;
    reason?: string;
  };
};

/** Default timeout for one Razorpay API call (well inside the 330 s payment lock). */
export const DEFAULT_RAZORPAY_REQUEST_TIMEOUT_MS = 15_000;

/** Timeout for one Razorpay API call; `RAZORPAY_REQUEST_TIMEOUT_MS` overrides. */
export function getRazorpayRequestTimeoutMs(): number {
  const raw = Number(process.env.RAZORPAY_REQUEST_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0
    ? raw
    : DEFAULT_RAZORPAY_REQUEST_TIMEOUT_MS;
}

/** `RequestInit` plus an optional per-call timeout in milliseconds. */
export type RazorpayRequestInit = RequestInit & { timeoutMs?: number };

export async function razorpayRequest<T>(
  path: string,
  init: RazorpayRequestInit = {},
): Promise<T> {
  const { timeoutMs, signal: callerSignal, ...requestInit } = init;
  const timeout = timeoutMs ?? getRazorpayRequestTimeoutMs();
  const controller = new AbortController();
  const onCallerAbort = () => controller.abort();

  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  }

  const timer = setTimeout(() => controller.abort(), timeout);

  let response: Response;
  try {
    response = await fetch(`${RAZORPAY_API_BASE}${path}`, {
      ...requestInit,
      headers: {
        "Content-Type": "application/json",
        Authorization: authorizationHeader(),
        ...(requestInit.headers ?? {}),
      },
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (err) {
    const timedOut =
      controller.signal.aborted && !(callerSignal?.aborted ?? false);
    const detail = err instanceof Error ? err.message : String(err);
    throw new RazorpayApiError(
      timedOut ? 504 : 502,
      timedOut
        ? `Razorpay request timed out after ${timeout} ms`
        : `Razorpay request failed: ${detail}`,
    );
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }

  const data = (await response.json().catch(() => null)) as
    | RazorpayErrorBody
    | null;

  if (!response.ok) {
    const message =
      data?.error?.description ??
      data?.error?.message ??
      data?.error?.reason ??
      `Razorpay request failed with status ${response.status}`;
    throw new RazorpayApiError(response.status, message);
  }

  return data as T;
}

function timingSafeEqualText(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, "utf8");
  const bBuf = Buffer.from(b, "utf8");
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function verifyCheckoutSignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  signature: string,
): boolean {
  const expected = crypto
    .createHmac("sha256", getRazorpayKeySecret())
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");

  return timingSafeEqualText(expected, signature);
}

export function verifyWebhookSignature(
  rawBody: string,
  signature: string,
): boolean {
  const expected = crypto
    .createHmac("sha256", getRazorpayWebhookSecret())
    .update(rawBody)
    .digest("hex");

  return timingSafeEqualText(expected, signature);
}

export function unixSecondsToSqlDateTime(
  seconds: number | null | undefined,
): string | null {
  if (!seconds || !Number.isFinite(seconds)) return null;
  return formatSqlDateTime(new Date(seconds * 1000));
}

export type RazorpayOrder = {
  id: string;
  amount: number;
  currency: string;
  receipt?: string | null;
  status?: string;
};

export type RazorpayPayment = {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: string;
  method?: string | null;
  error_code?: string | null;
  error_description?: string | null;
  created_at?: number;
};

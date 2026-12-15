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

export async function razorpayRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${RAZORPAY_API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: authorizationHeader(),
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });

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

export function paiseToRupees(paise: number): number {
  return Number((paise / 100).toFixed(2));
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

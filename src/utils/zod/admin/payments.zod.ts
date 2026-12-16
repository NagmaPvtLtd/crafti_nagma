import { z } from "zod";

import type { AdminPaymentStatusFilter } from "../../../types/Payment/payment.types";

/** Every value the admin payments status filter accepts. */
export const ADMIN_PAYMENT_STATUS_FILTERS = [
  "all",
  "captured",
  "refunded",
  "failed",
  "pending",
  "captured_refunded",
] as const satisfies readonly AdminPaymentStatusFilter[];

/** `GET /api/admin/payments` — search, filter and paging. */
export const adminPaymentsListQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(100, { error: "Search must be at most 100 characters" })
    .default(""),
  status: z
    .enum(ADMIN_PAYMENT_STATUS_FILTERS, { error: "Choose a payment status" })
    .default("all"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type AdminPaymentsListQuery = z.infer<
  typeof adminPaymentsListQuerySchema
>;

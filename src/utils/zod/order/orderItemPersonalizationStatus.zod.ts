import { z } from "zod";

/** `PATCH /api/manager/orders/[orderId]/items/[itemId]/personalization-status` — accept or reject a line's personalization. */
export const orderItemPersonalizationStatusSchema = z.object({
  status: z.enum(["accepted", "rejected"]),
});

export type OrderItemPersonalizationStatusInput = z.infer<
  typeof orderItemPersonalizationStatusSchema
>;

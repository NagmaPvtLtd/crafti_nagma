import { z } from "zod";

/** The key the code asks for — `OFFLINE_ORDERS_COUNT`, `SALES_TAX_PERCENT`. */
export const globalValueTitleSchema = z
  .string()
  .trim()
  .min(1, "A title cannot be empty")
  .max(100, "A title can be at most 100 characters")
  .transform((value) => value.toUpperCase().replace(/\s+/g, "_"));

/** The human label shown in the manager — "Enter the sales of product sold offline". */
export const globalValueDescriptionSchema = z
  .string()
  .trim()
  .min(1, "A description cannot be empty")
  .max(255, "A description can be at most 255 characters")
  .transform((value) => value.replace(/\s+/g, " ").trim());

export const globalValueValueSchema = z
  .string()
  .trim()
  .min(1, "A value cannot be empty")
  .max(255, "A value can be at most 255 characters");

export const globalValueCreateSchema = z.object({
  title: globalValueTitleSchema,
  description: globalValueDescriptionSchema,
  value: globalValueValueSchema,
  isActive: z.boolean().default(true),
});

/** Edits change description, value and active state only; the title is fixed. */
export const globalValueUpdateSchema = z.object({
  description: globalValueDescriptionSchema,
  value: globalValueValueSchema,
  isActive: z.boolean().default(true),
});

export type GlobalValueInput = z.infer<typeof globalValueCreateSchema>;

export type GlobalValueItem = {
  id: string;
  title: string;
  description: string;
  value: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string | null;
};

export type GlobalValueListResponse = {
  ok: true;
  values: GlobalValueItem[];
  total: number;
  active: number;
};

export type GlobalValueMutationResponse = {
  ok: true;
  message: string;
  value: GlobalValueItem;
};

export type GlobalValueDeleteResponse = {
  ok: true;
  message: string;
  deletedId: string;
};

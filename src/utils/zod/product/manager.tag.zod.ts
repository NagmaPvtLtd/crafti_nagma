import { z } from "zod";

/** Tag names are trimmed, inner whitespace collapsed, 1–100 characters. */
export const tagNameSchema = z
  .string()
  .trim()
  .min(1, "A tag cannot be empty")
  .max(100, "A tag can be at most 100 characters")
  .transform((value) => value.replace(/\s+/g, " ").trim());

export const tagCreateSchema = z.object({
  name: tagNameSchema,
});

export const tagUpdateSchema = z.object({
  name: tagNameSchema,
});

export type TagUsage = {
  productCount: number;
  variantCount: number;
  totalUsage: number;
};

export type TagListItem = {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  usage: TagUsage;
};

export type TagListResponse = {
  ok: true;
  tags: TagListItem[];
  total: number;
};


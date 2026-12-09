import { z } from "zod";

import type { SuggestionStatus } from "../../../types/Suggestion/suggestion.types";

/** Every value the `suggestions.status` enum accepts, in enum order. */
export const SUGGESTION_STATUSES = [
  "pending",
  "considered",
  "approved",
  "completed",
] as const satisfies readonly SuggestionStatus[];

export const SUGGESTION_MESSAGE_MIN = 10;
export const SUGGESTION_MESSAGE_MAX = 2000;

/**
 * @brief `POST /api/user/suggestions` — the whole request.
 *
 * @description Strict, so a client that sends `userId`, `status` or `id` is
 *              rejected instead of silently ignored: the author comes from the
 *              session and the status is the admin's field. The parser trims
 *              the text, so the database only ever holds real content.
 */
export const suggestionCreateSchema = z.strictObject({
  message: z
    .string({ error: "Write your suggestion first" })
    .trim()
    .min(SUGGESTION_MESSAGE_MIN, {
      error: `Tell us a little more (at least ${SUGGESTION_MESSAGE_MIN} characters)`,
    })
    .max(SUGGESTION_MESSAGE_MAX, {
      error: `Keep it under ${SUGGESTION_MESSAGE_MAX} characters`,
    }),
});

export type SuggestionCreateInput = z.infer<typeof suggestionCreateSchema>;

/**
 * @brief `PATCH /api/admin/suggestions/[suggestionId]` — the only editable field.
 *
 * @description Any of the four statuses is accepted from any other one. There
 *              is no transition rule here on purpose: a completed feature can
 *              regress, and an admin should be able to say so in one click.
 */
export const suggestionStatusSchema = z.strictObject({
  status: z.enum(SUGGESTION_STATUSES, { error: "Choose a status" }),
});

export type SuggestionStatusInput = z.infer<typeof suggestionStatusSchema>;

/** `GET /api/admin/suggestions` — the inbox's search, filter and paging. */
export const suggestionListQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(100, { error: "Search must be at most 100 characters" })
    .default(""),
  status: z.enum(SUGGESTION_STATUSES).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type SuggestionListQuery = z.infer<typeof suggestionListQuerySchema>;

/** `[suggestionId]` — `suggestions.id` is CHAR(40). */
export const suggestionParamsSchema = z.object({
  suggestionId: z
    .string()
    .trim()
    .min(2, { error: "Suggestion not found" })
    .max(100, { error: "Suggestion not found" }),
});

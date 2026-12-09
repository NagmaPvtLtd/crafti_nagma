/**
 * Types for the suggestions inbox.
 *
 * A customer writes one message and is done — there is no customer-facing
 * shape in this file on purpose, because no route ever sends a suggestion
 * back to the person who wrote it.
 */

/** Every value `suggestions.status` accepts. */
export type SuggestionStatus =
  | "pending"
  | "considered"
  | "approved"
  | "completed";

/**
 * One row of the admin inbox: the message as written, and who sent it.
 *
 * `submitter` is assembled at read time from `users` and never stored on the
 * suggestion, so the contact details an admin acts on are the true ones.
 * Every row has one: `suggestions.user_id` is required and the foreign key
 * cascades, so a suggestion cannot outlive the account that sent it.
 */
export interface AdminSuggestion {
  id: string;
  message: string;
  status: SuggestionStatus;
  submitter: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    image: string | null;
  };
  createdAt: string;
  updatedAt: string | null;
}

/** `GET /api/admin/suggestions` — the inbox page plus the status chips. */
export interface AdminSuggestionsListResponse {
  ok: true;
  generatedAt: string;
  query: {
    search: string;
    status: SuggestionStatus | null;
    page: number;
    limit: number;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  /** Whole-table totals, ignoring `search` and `status`, so the chips stay put. */
  counts: {
    all: number;
    pending: number;
    considered: number;
    approved: number;
    completed: number;
  };
  suggestions: AdminSuggestion[];
}

/** `PATCH /api/admin/suggestions/[suggestionId]` — free movement between four states. */
export interface AdminSuggestionUpdateResponse {
  ok: true;
  changed: boolean;
  status: SuggestionStatus;
  updatedAt: string | null;
}

/** `DELETE /api/admin/suggestions/[suggestionId]`. */
export interface AdminSuggestionDeleteResponse {
  ok: true;
  deleted: { suggestionId: string };
}

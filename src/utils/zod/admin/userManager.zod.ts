import { z } from "zod";

import type { UserRole, UserStatus } from "../../../types/User/UserRow.types";

/** Every role the `users.role` enum accepts, low → high. */
export const USER_ROLES = [
  "customer",
  "manager",
  "admin",
  "super_admin",
] as const satisfies readonly UserRole[];

/** Every status the `users.status` enum accepts. */
export const USER_STATUSES = [
  "active",
  "inactive",
  "banned",
] as const satisfies readonly UserStatus[];

/**
 * `PATCH /api/admin/users/[userId]` — a role change, a status change (ban / suspend /
 * reactivate), or both. At least one of the two must be present.
 */
export const userUpdateSchema = z
  .object({
    role: z.enum(USER_ROLES).optional(),
    status: z.enum(USER_STATUSES).optional(),
  })
  .refine((value) => value.role !== undefined || value.status !== undefined, {
    message: "Send a role, a status, or both",
    path: ["role"],
  });

export type UserUpdateInput = z.infer<typeof userUpdateSchema>;

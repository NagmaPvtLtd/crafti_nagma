import type { RowDataPacket } from "mysql2";

export type UserRole = "super_admin" | "admin" | "manager" | "customer";
export type UserStatus = "active" | "inactive" | "banned";

export interface UserRow extends RowDataPacket {
  id: string;
  first_name: string;
  last_name: string | null;
  full_name: string | null;
  email: string;
  phone: string | null;
  password_hash: string | null;
  google_id: string | null;
  google_profile_picture: string | null;
  email_verified: 0 | 1;
  phone_verified: 0 | 1;
  address_line_1: string | null;
  address_line_2: string | null;
  landmark: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country: string | null;
  company_name: string | null;
  gstin: string | null;
  upi_id: string | null;
  role: UserRole;
  status: UserStatus;
  /** Bumped on every role/status change so a stale JWT can be spotted. */
  role_version: number;
  profile_completed: 0 | 1;
  cooldown_till: string | Date | null;
  failed_password_attempts: number;
  last_failed_password_at: string | Date | null;
  created_at: string;
  updated_at: string | null;
}

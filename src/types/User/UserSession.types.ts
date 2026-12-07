import type { RowDataPacket } from "mysql2";

export interface UserSession extends RowDataPacket {
  user_id: string;
  session_id: string;
  /** Sign-in time. The absolute session window starts here and never restarts. */
  created_at: string;
  /** Last request that used the session. The idle window starts here and slides. */
  last_seen_at: string;
}

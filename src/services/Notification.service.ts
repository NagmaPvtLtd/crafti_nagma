import type {
  Pool,
  PoolConnection,
  ResultSetHeader,
  RowDataPacket,
} from "mysql2/promise";

import type {
  NotificationType,
  NotificationView,
} from "../types/Notification/notification.types";
import type { UserRole } from "../types/User/UserRow.types";
import { generateULID } from "../utils/generateULID.util";
import { getCurrentDateTime } from "../utils/ValueFetcher/getDateTime.util";

type DbExecutor = Pool | PoolConnection;

const ROLE_RANK: Record<UserRole, number> = {
  customer: 10,
  manager: 20,
  admin: 30,
  super_admin: 40,
};

const ALL_ROLES: readonly UserRole[] = [
  "customer",
  "manager",
  "admin",
  "super_admin",
];

/** Who receives one notification. */
export type NotificationAudience =
  /** One exact account. */
  | { userId: string }
  /**
   * A role. By default the role and every role above it receive the row
   * (for example `manager` reaches manager, admin and super_admin).
   * Pass `onlyRole: true` to reach accounts that hold exactly that role.
   */
  | { role: UserRole; onlyRole?: boolean };

export interface CreateNotificationInput {
  audience: NotificationAudience;
  type: NotificationType;
  title: string;
  body: string;
  /** In-app path opened when the row is clicked. */
  link?: string | null;
  /** Ids and numbers kept with the row; never shown directly. */
  metadata?: Record<string, unknown> | null;
}

export interface NotificationList {
  notifications: NotificationView[];
  unreadCount: number;
}

interface RecipientRow extends RowDataPacket {
  id: string;
}

interface NotificationRow extends RowDataPacket {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

interface CountRow extends RowDataPacket {
  total: number | string;
}

const TITLE_MAX = 255;
const BODY_MAX = 500;
const LINK_MAX = 255;

/**
 * Creates and reads `notifications` rows.
 *
 * Call `create()` to notify one user or a role group. Every notification the
 * store writes goes through this service, so audience rules and row shape
 * stay in one place.
 */
export class NotificationService {
  /**
   * Writes one notification row per recipient and returns how many rows were
   * written. A `role` audience with the manager role reaches manager, admin
   * and super_admin accounts that are active; `onlyRole: true` reaches active
   * accounts that hold exactly that role. Throws on a database failure — the
   * caller decides whether that may break its own response.
   */
  async create(
    db: DbExecutor,
    input: CreateNotificationInput,
  ): Promise<number> {
    const recipients = await this.resolveRecipients(db, input.audience);
    if (recipients.length === 0) return 0;

    const now = getCurrentDateTime();
    const metadataJson =
      input.metadata === null || input.metadata === undefined
        ? null
        : JSON.stringify(input.metadata);

    const rows = recipients.map((userId) => [
      generateULID("ntf"),
      userId,
      input.type,
      input.title.slice(0, TITLE_MAX),
      input.body.slice(0, BODY_MAX),
      input.link ? input.link.slice(0, LINK_MAX) : null,
      metadataJson,
      now,
    ]);

    await db.query<ResultSetHeader>(
      `INSERT INTO notifications
              (id, user_id, type, title, body, link, metadata, created_at)
       VALUES ?`,
      [rows],
    );

    return rows.length;
  }

  /** Resolves the audience to the list of user ids that receive the row. */
  private async resolveRecipients(
    db: DbExecutor,
    audience: NotificationAudience,
  ): Promise<string[]> {
    if ("userId" in audience) {
      const userId = audience.userId.trim();
      return userId ? [userId] : [];
    }

    const roles: UserRole[] = audience.onlyRole
      ? [audience.role]
      : ALL_ROLES.filter(
          (role) => ROLE_RANK[role] >= ROLE_RANK[audience.role],
        );

    const placeholders = roles.map(() => "?").join(", ");
    const [rows] = await db.query<RecipientRow[]>(
      `SELECT id
         FROM users
        WHERE role IN (${placeholders}) AND status = 'active'`,
      roles,
    );

    return rows.map((row) => row.id);
  }

  /** Latest rows for one user plus the unread total. */
  async listForUser(
    db: DbExecutor,
    userId: string,
    limit = 30,
  ): Promise<NotificationList> {
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit) || 30));

    /* Read the UTC DATETIME columns as plain strings. Letting the driver build
       Date objects shifts them by the server's local time zone. */
    const [rows] = await db.query<NotificationRow[]>(
      `SELECT id, type, title, body, link,
              DATE_FORMAT(read_at, '%Y-%m-%d %H:%i:%s') AS read_at,
              DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
         FROM notifications
        WHERE user_id = ?
        ORDER BY created_at DESC, id DESC
        LIMIT ${safeLimit}`,
      [userId],
    );

    const unreadCount = await this.getUnreadCount(db, userId);

    const notifications: NotificationView[] = rows.map((row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      body: row.body,
      link: row.link,
      readAt: row.read_at,
      createdAt: row.created_at,
    }));

    return { notifications, unreadCount };
  }

  /** Number of unread rows for one user. */
  async getUnreadCount(db: DbExecutor, userId: string): Promise<number> {
    const [rows] = await db.query<CountRow[]>(
      `SELECT COUNT(*) AS total
         FROM notifications
        WHERE user_id = ? AND read_at IS NULL`,
      [userId],
    );

    return Number(rows[0]?.total ?? 0);
  }

  /**
   * Marks one row read for its owner. Returns TRUE when an unread row was
   * updated; an already-read row or a row of another user is left alone.
   */
  async markRead(
    db: DbExecutor,
    userId: string,
    notificationId: string,
  ): Promise<boolean> {
    const [result] = await db.query<ResultSetHeader>(
      `UPDATE notifications
          SET read_at = ?
        WHERE id = ? AND user_id = ? AND read_at IS NULL`,
      [getCurrentDateTime(), notificationId, userId],
    );

    return result.affectedRows > 0;
  }

  /** Marks every unread row of one user as read. Returns rows updated. */
  async markAllRead(db: DbExecutor, userId: string): Promise<number> {
    const [result] = await db.query<ResultSetHeader>(
      `UPDATE notifications
          SET read_at = ?
        WHERE user_id = ? AND read_at IS NULL`,
      [getCurrentDateTime(), userId],
    );

    return result.affectedRows;
  }
}

export const notificationService = new NotificationService();

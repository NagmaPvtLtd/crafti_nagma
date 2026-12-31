/** The notifications the store sends today. */
export type NotificationType =
  | "order_placed"
  | "order_paid"
  | "order_status_changed"
  | "cancel_request_approved"
  | "cancel_request_rejected";

/** One notification as the navbar popup reads it. */
export type NotificationView = {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  /** In-app path to open on click, or `null` when the row has no target. */
  link: string | null;
  /** When the user read the row, or `null` while it is unread. */
  readAt: string | null;
  createdAt: string;
};

/** `GET /api/user/notifications` — the signed-in user's latest rows. */
export type NotificationsResponse = {
  ok: true;
  unreadCount: number;
  notifications: NotificationView[];
};

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { useTranslations } from "next-intl";
import {
  BadgeIndianRupee,
  Bell,
  CheckCheck,
  CheckCircle2,
  Loader2,
  Package,
  ShoppingBag,
  X,
  XCircle,
} from "lucide-react";

import type {
  NotificationType,
  NotificationView,
  NotificationsResponse,
} from "../../../types/Notification/notification.types";
import { useRouter } from "../../../i18n/routing";

const POLL_MS = 60_000;
const MOBILE_BREAKPOINT = 640;

const TYPE_ICON: Record<NotificationType, React.ElementType> = {
  order_placed: ShoppingBag,
  order_paid: BadgeIndianRupee,
  order_status_changed: Package,
  cancel_request_approved: CheckCircle2,
  cancel_request_rejected: XCircle,
};

const TYPE_ICON_STYLE: Record<NotificationType, string> = {
  order_placed: "bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400",
  order_paid: "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  order_status_changed: "bg-blue-50 dark:bg-blue-500/10 text-blue-500 dark:text-blue-400",
  cancel_request_approved: "bg-green-50 dark:bg-green-500/10 text-green-600 dark:text-green-400",
  cancel_request_rejected: "bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400",
};

/**
 * Database DATETIME values are stored in UTC but arrive without a time zone
 * marker, so the browser would read them as local time. Add the `Z` suffix
 * unless the value already carries a zone. Fractional seconds are cut to 3
 * digits so every browser parses the value.
 */
function parseSqlUtc(value: string): Date | null {
  let iso = value.trim();
  if (!iso) return null;

  if (iso.includes(" ") && !iso.includes("T")) {
    iso = iso.replace(" ", "T");
  }
  iso = iso.replace(/(\.\d{3})\d+/, "$1");

  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso);
  if (!hasZone) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      iso = `${iso}T00:00:00Z`;
    } else {
      iso = `${iso}Z`;
    }
  }

  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Navbar bell with an unread badge and a notification popup.
 *
 * Fetches the signed-in user's unread count on mount, every minute and when
 * the window gains focus. Clicking a row marks it read and opens its link;
 * the header button marks every unread row read.
 */
export default function NotificationBell() {
  const t = useTranslations("notifications");
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(0);
  const [items, setItems] = useState<NotificationView[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [position, setPosition] = useState<{ top: number; right: number } | null>(
    null,
  );
  const [isMobile, setIsMobile] = useState(false);

  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  /* The mobile panel fills the screen below the header, like the menu drawer. */
  useEffect(() => {
    if (!isMobile || !open) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMobile, open]);

  useEffect(() => {
    let cancelled = false;

    async function loadUnread() {
      try {
        const res = await axios.get<NotificationsResponse>(
          "/api/user/notifications",
        );
        if (!cancelled) setUnreadCount(res.data.unreadCount);
      } catch {
        /* A guest or a network blip simply keeps the badge hidden. */
      }
    }

    const refresh = () => void loadUnread();
    void loadUnread();
    const interval = window.setInterval(refresh, POLL_MS);
    window.addEventListener("focus", refresh);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    function onMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await axios.get<NotificationsResponse>(
        "/api/user/notifications",
      );
      setItems(res.data.notifications);
      setUnreadCount(res.data.unreadCount);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  function openPanel() {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!isMobile && rect) {
      const panelWidth = Math.min(320, window.innerWidth - 16);
      const desiredRight = window.innerWidth - rect.right;
      const maxRight = window.innerWidth - panelWidth - 8;
      setPosition({
        top: rect.bottom + 8,
        right: Math.max(8, Math.min(desiredRight, maxRight)),
      });
    }
    setNow(Date.now());
    setOpen(true);
    void loadList();
  }

  function handleToggle() {
    if (open) {
      setOpen(false);
    } else {
      openPanel();
    }
  }

  function handleItemClick(item: NotificationView) {
    if (!item.readAt) {
      const now = new Date().toISOString();
      setItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, readAt: now } : row)),
      );
      setUnreadCount((count) => Math.max(0, count - 1));
      void axios.patch("/api/user/notifications", { id: item.id }).catch(() => {
        /* The row stays read in memory; the next load re-syncs. */
      });
    }

    setOpen(false);
    if (item.link) router.push(item.link);
  }

  async function handleMarkAll() {
    try {
      const res = await axios.patch<{ ok: true; unreadCount: number }>(
        "/api/user/notifications",
        { all: true },
      );
      const now = new Date().toISOString();
      setItems((prev) =>
        prev.map((row) => (row.readAt ? row : { ...row, readAt: now })),
      );
      setUnreadCount(res.data.unreadCount ?? 0);
    } catch {
      /* Leave the badge; the user can try again. */
    }
  }

  function formatWhen(createdAt: string, currentMs: number): string {
    const date = parseSqlUtc(createdAt);
    if (!date || currentMs === 0) return "";
    const minutes = Math.floor((currentMs - date.getTime()) / 60_000);
    if (minutes < 1) return t("justNow");
    if (minutes < 60) return t("minutesAgo", { count: minutes });
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return t("hoursAgo", { count: hours });
    return t("daysAgo", { count: Math.floor(hours / 24) });
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={handleToggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          unreadCount > 0
            ? t("unread", { count: unreadCount })
            : t("openMenu")
        }
        title={t("title")}
        className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-stone-600 dark:text-stone-300 transition hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
      >
        <Bell size={17} />
        {unreadCount > 0 && (
          <span className="absolute top-0.5 right-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] leading-4 font-semibold text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open &&
        (isMobile || position) &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={t("title")}
            style={
              isMobile
                ? undefined
                : { top: position?.top, right: position?.right }
            }
            className={
              isMobile
                ? "fixed inset-x-0 top-[calc(4rem+var(--promo-bar-height,0px))] bottom-0 z-50 flex flex-col bg-white dark:bg-stone-900"
                : "fixed z-50 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white dark:bg-stone-900 shadow-xl shadow-rose-100/50 dark:shadow-black/40"
            }
          >
            <div className="flex items-center justify-between gap-2 border-b border-stone-100 dark:border-stone-800 px-4 py-3">
              <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                {t("title")}
              </p>
              <div className="flex items-center gap-3">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAll()}
                    className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 transition hover:text-rose-700 dark:hover:text-rose-300"
                  >
                    <CheckCheck size={13} />
                    {t("markAllRead")}
                  </button>
                )}
                {isMobile && (
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label={t("close")}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-stone-500 dark:text-stone-400 transition hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    <X size={18} />
                  </button>
                )}
              </div>
            </div>

            <div
              className={
                isMobile
                  ? "flex-1 overflow-y-auto"
                  : "max-h-96 overflow-y-auto"
              }
            >
              {loading ? (
                <div className="flex items-center justify-center gap-2 px-4 py-8 text-xs text-stone-500 dark:text-stone-400">
                  <Loader2 className="h-4 w-4 animate-spin text-rose-400" />
                  {t("loading")}
                </div>
              ) : error ? (
                <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
                  <p className="text-xs text-stone-500 dark:text-stone-400">{t("loadFailed")}</p>
                  <button
                    type="button"
                    onClick={() => void loadList()}
                    className="cursor-pointer text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300"
                  >
                    {t("retry")}
                  </button>
                </div>
              ) : items.length === 0 ? (
                <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-50 dark:bg-rose-500/10 text-rose-400">
                    <Bell size={16} />
                  </span>
                  <p className="text-xs text-stone-500 dark:text-stone-400">{t("empty")}</p>
                </div>
              ) : (
                <ul className="divide-y divide-stone-100 dark:divide-stone-800">
                  {items.map((item) => {
                    const Icon = TYPE_ICON[item.type] ?? Bell;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => handleItemClick(item)}
                          className={`flex w-full cursor-pointer items-start gap-2.5 px-4 py-3 text-left transition hover:bg-rose-50/60 dark:hover:bg-rose-500/10 ${
                            item.readAt ? "bg-white dark:bg-stone-900" : "bg-rose-50/40 dark:bg-rose-500/10"
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                              TYPE_ICON_STYLE[item.type] ??
                              "bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400"
                            }`}
                          >
                            <Icon size={14} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2">
                              <span
                                className={`min-w-0 truncate text-xs ${
                                  item.readAt
                                    ? "font-medium text-stone-700 dark:text-stone-200"
                                    : "font-semibold text-stone-900 dark:text-stone-100"
                                }`}
                              >
                                {item.title}
                              </span>
                              <span className="shrink-0 whitespace-nowrap text-[10px] text-stone-400 dark:text-stone-500">
                                {formatWhen(item.createdAt, now)}
                              </span>
                            </span>
                            <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-stone-500 dark:text-stone-400">
                              {item.body}
                            </span>
                          </span>
                          {!item.readAt && (
                            <span
                              aria-hidden
                              className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-rose-500"
                            />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

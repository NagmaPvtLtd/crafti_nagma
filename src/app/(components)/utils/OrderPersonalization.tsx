"use client";

import type { ReactNode } from "react";
import {
  CalendarClock,
  Check,
  Clock,
  MessageSquareText,
  Palette,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";

import type {
  PersonalizationData,
  PersonalizationStatus,
} from "../../../types/Order/Order.types";
import { formatDateTime } from "../../../utils/Formator/formatDateTime.util";

/**
 * The personalization card shown on cart lines and order items.
 *
 * Shared by the cart, the shopper's order card and the manager order card so
 * the saved text and date always read the same way. `status` adds the manager
 * decision badge on order cards (cart lines have no status yet). `action`
 * renders on the right (the manager's tick, cross and extra-charge buttons on
 * pending orders).
 */
export default function OrderPersonalization({
  data,
  status,
  action,
  className = "",
}: {
  data: PersonalizationData | null;
  status?: PersonalizationStatus | null;
  action?: ReactNode;
  className?: string;
}) {
  const t = useTranslations("personalization");

  if (!data || (!data.text && !data.date)) return null;

  const statusMeta =
    status === "accepted"
      ? {
          label: t("statusAccepted"),
          Icon: Check,
          className: "border-emerald-200 bg-emerald-50 text-emerald-700",
        }
      : status === "rejected"
        ? {
            label: t("statusRejected"),
            Icon: X,
            className: "border-rose-200 bg-rose-50 text-rose-700",
          }
        : status === "pending"
          ? {
              label: t("statusPending"),
              Icon: Clock,
              className: "border-amber-200 bg-amber-50 text-amber-700",
            }
          : null;
  const StatusIcon = statusMeta?.Icon;

  return (
    <div
      className={`mt-2 flex items-start justify-between gap-2 rounded-xl border border-rose-100 bg-rose-50/50 px-2.5 py-2 ${className}`}
    >
      <div className="min-w-0 space-y-0.5 text-[11px] leading-relaxed text-stone-700">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="flex items-center gap-1 text-[10px] font-semibold tracking-wide text-rose-600 uppercase">
            <Palette className="h-3 w-3 shrink-0" aria-hidden />
            {t("title")}
          </p>
          {statusMeta && StatusIcon && (
            <span
              className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${statusMeta.className}`}
            >
              <StatusIcon className="h-2.5 w-2.5 shrink-0" aria-hidden />
              {statusMeta.label}
            </span>
          )}
        </div>
        {data.text && (
          <p className="flex items-start gap-1.5 wrap-break-word">
            <MessageSquareText
              className="mt-0.5 h-3 w-3 shrink-0 text-stone-400"
              aria-hidden
            />
            <span className="min-w-0">
              <span className="font-semibold text-stone-500">
                {t("textLabel")}:{" "}
              </span>
              <span className="italic">“{data.text}”</span>
            </span>
          </p>
        )}
        {data.date && (
          <p className="flex items-start gap-1.5">
            <CalendarClock
              className="mt-0.5 h-3 w-3 shrink-0 text-stone-400"
              aria-hidden
            />
            <span className="min-w-0">
              <span className="font-semibold text-stone-500">
                {t("dateLabel")}:{" "}
              </span>
              {formatDateTime(data.date, { format: "long" })}
            </span>
          </p>
        )}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

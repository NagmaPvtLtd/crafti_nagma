"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { ArrowRight, MapPin, X } from "lucide-react";

import type { ProfileResponse } from "../../../types/User/ProfileClient.types";
import { Link } from "../../../i18n/routing";

/* -------------------------------------------------------------------------- */
/*  ConfirmAddressModal — "Confirm Delivery Address"                          */
/* -------------------------------------------------------------------------- */

type Props = {
  /** The saved profile whose address the shopper is confirming. */
  profile: ProfileResponse;
  onClose: () => void;
  /** "Yes, it is correct" — the caller places the order. */
  onConfirm: () => void;
};

/**
 * Shown when the shopper already has a complete delivery address: it reads
 * the saved address back and asks "is this right?" before the order is
 * placed. "Change Address" goes to the profile page (the one place the
 * address can be edited); "Yes, it is correct" continues to the place-order
 * call. Mount only while the gate is open.
 */
export default function ConfirmAddressModal({ profile, onClose, onConfirm }: Props) {
  const t = useTranslations("cart.checkout");
  const common = useTranslations("common");

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  const addressLines = [
    profile.address_line_1,
    profile.address_line_2,
    profile.landmark,
    [profile.city, profile.state, profile.postal_code]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(", "),
    profile.country,
  ].filter((line) => line && line.trim() !== "");

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("confirmAddressTitle")}
      className="fixed inset-0 z-80 flex items-center justify-center bg-white/80 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[calc(100vh-2rem)] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-stone-900">
              {t("confirmAddressTitle")}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-500">
              {t("confirmAddressBody")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={common("close")}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3">
          <p className="flex items-start gap-1.5 text-sm leading-relaxed text-stone-700">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" aria-hidden />
            <span className="min-w-0">
              <span className="font-semibold text-stone-900">
                {profile.full_name}
              </span>
              {addressLines.length > 0 && (
                <span className="block">{addressLines.join(", ")}</span>
              )}
              {profile.phone && (
                <span className="block text-stone-500">{profile.phone}</span>
              )}
            </span>
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <Link
            href="/dashboard/profile"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-600 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600"
          >
            {t("changeAddress")}
          </Link>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/30 transition-colors hover:bg-rose-600"
          >
            {t("yesCorrect")}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { useTranslations } from "next-intl";
import { ArrowRight, Check, Loader2, X } from "lucide-react";

import type { ProfileResponse } from "../../../types/User/ProfileClient.types";
import getApiErrorMessage from "../../../utils/Auth/Auth.axiosErrorHelper.util";
import { upiIdSchema } from "../../../utils/zod/auth.profile.zod";
import Field from "./Form/Field";
import TextInput from "./Form/TextInput";

type Props = {
  profile: ProfileResponse;
  onClose: () => void;
  /** Called after the shopper saves the UPI ID and chooses to continue. */
  onComplete: () => void;
};

/**
 * Asks a shopper for a UPI ID before sending a paid-order cancellation
 * request. Shows the success message in the same popup after saving.
 */
export default function UpiIdModal({ profile, onClose, onComplete }: Props) {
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

  return createPortal(
    <UpiIdPanel profile={profile} onClose={onClose} onComplete={onComplete} />,
    document.body,
  );
}

function UpiIdPanel({ profile, onClose, onComplete }: Props) {
  const t = useTranslations("dashboard.orders");
  const common = useTranslations("common");

  const [upiId, setUpiId] = useState(profile.upi_id);
  const [error, setError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function save() {
    setGeneralError(null);

    const parsed = upiIdSchema.safeParse(upiId);
    if (!parsed.success || parsed.data.length === 0) {
      setError(
        parsed.success
          ? t("upiRequired")
          : (parsed.error.issues[0]?.message ?? t("upiRequired")),
      );
      return;
    }

    setError(null);
    setSaving(true);

    try {
      await axios.post(
        "/api/auth/profile/update-upi",
        { upi_id: parsed.data },
        { headers: { "Content-Type": "application/json" } },
      );
      setSaved(true);
    } catch (err) {
      const details = axios.isAxiosError(err)
        ? (err.response?.data?.details as
            | Record<string, string[] | undefined>
            | undefined)
        : undefined;
      const fieldError = details?.upi_id?.[0];
      if (fieldError) {
        setError(fieldError);
        return;
      }
      setGeneralError(getApiErrorMessage(err, t("upiSaveFailed")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("upiGateTitle")}
      className="fixed inset-0 z-80 flex items-center justify-center bg-white/80 dark:bg-stone-900/80 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-stone-900 p-5 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 dark:ring-stone-700 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold tracking-wider text-rose-400 uppercase">
              {t("upiGateEyebrow")}
            </p>
            <h2 className="mt-1 text-sm font-semibold text-stone-900 dark:text-stone-100">
              {saved ? t("upiGateSavedTitle") : t("upiGateTitle")}
            </h2>
            {!saved && (
              <p className="mt-1 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
                {t("upiGateBody")}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={common("close")}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-stone-400 dark:text-stone-500 transition-colors hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-700 dark:hover:text-stone-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {generalError && (
          <p className="mt-4 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {generalError}
          </p>
        )}

        {saved ? (
          <div className="mt-5 space-y-4">
            <p className="flex w-full items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <Check className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">{t("upiGateSuccess")}</span>
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onComplete}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/30 transition-colors hover:bg-rose-600"
              >
                {t("upiGateContinue")}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <Field label={t("upiId")} required error={error ?? undefined}>
              <TextInput
                value={upiId}
                onChange={(event) => {
                  setUpiId(event.target.value);
                  if (error) setError(null);
                }}
                autoComplete="off"
                maxLength={100}
                placeholder="name@bank"
                invalid={Boolean(error)}
              />
            </Field>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/30 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? t("upiGateSaving") : t("upiGateSave")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

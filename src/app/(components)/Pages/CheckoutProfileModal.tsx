"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { useTranslations } from "next-intl";
import { ArrowRight, Loader2, X } from "lucide-react";

import type { CheckoutProfileResponse } from "../../../types/Order/Order.types";
import type { ProfileResponse } from "../../../types/User/ProfileClient.types";
import { normalizeIndianMobile } from "../../../utils/Auth/Auth.phone.util";
import getApiErrorMessage from "../../../utils/Auth/Auth.axiosErrorHelper.util";
import type { CheckoutProfileField } from "../../../utils/Profile/profileCheckout.util";
import { checkoutProfileSchema } from "../../../utils/zod/checkout/checkoutProfile.zod";
import Field from "../utils/Form/Field";
import TextInput from "../utils/Form/TextInput";

/* -------------------------------------------------------------------------- */
/*  CheckoutProfileModal — asks only what the order is still missing          */
/* -------------------------------------------------------------------------- */

type FormState = Record<CheckoutProfileField, string>;
type FieldErrors = Partial<Record<CheckoutProfileField, string>>;

type Props = {
  /** Fields `POST /api/user/orders` reported as empty. */
  missing: CheckoutProfileField[];
  /** The saved profile, used to prefill every field. */
  profile: ProfileResponse;
  onClose: () => void;
  /** Save succeeded — the caller retries the order. */
  onComplete: () => void;
};

const NAME_FIELDS: CheckoutProfileField[] = ["first_name", "last_name"];

/**
 * Two short steps before an order can be placed: confirm the billing name,
 * then fill only the delivery fields the server said are still empty.
 *
 * Mount this component only while the gate is open; it reads the profile once
 * and keeps its own draft, so no effect has to sync props into state.
 */
export default function CheckoutProfileModal({ onClose, ...rest }: Props) {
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
    <CheckoutProfilePanel onClose={onClose} {...rest} />,
    document.body,
  );
}

function CheckoutProfilePanel({
  missing,
  profile,
  onClose,
  onComplete,
}: Props) {
  const t = useTranslations("cart.checkout");
  const common = useTranslations("common");

  const [step, setStep] = useState<"name" | "details">("name");
  const [form, setForm] = useState<FormState>({
    first_name: profile.first_name,
    last_name: profile.last_name,
    /* The `+91` is a fixed prefix next to the input, so the field holds the ten
       national digits only. */
    phone: normalizeIndianMobile(profile.phone),
    address_line_1: profile.address_line_1,
    address_line_2: profile.address_line_2,
    city: profile.city,
    state: profile.state,
    postal_code: profile.postal_code,
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const namesMissing = NAME_FIELDS.some((field) => missing.includes(field));
  const detailsMissing = missing.filter(
    (field) => !NAME_FIELDS.includes(field),
  );

  function set(field: CheckoutProfileField, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));

    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  }

  async function save() {
    setGeneralError(null);

    const local = checkoutProfileSchema.safeParse(form);
    if (!local.success) {
      const next: FieldErrors = {};
      for (const issue of local.error.issues) {
        const key = issue.path[0] as CheckoutProfileField | undefined;
        if (key && !next[key]) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }

    setErrors({});
    setSaving(true);

    try {
      const { data } = await axios.post<CheckoutProfileResponse>(
        "/api/user/checkout/profile",
        form,
        { headers: { "Content-Type": "application/json" } },
      );

      if (data.missing.length > 0) {
        setGeneralError(t("saveFailed"));
        return;
      }

      onComplete();
    } catch (err) {
      const payload = axios.isAxiosError(err) ? err.response?.data : null;
      const details = payload?.details as
        | Record<string, string[] | undefined>
        | undefined;

      if (details) {
        const next: FieldErrors = {};
        for (const [field, messages] of Object.entries(details)) {
          if (messages?.[0]) next[field as CheckoutProfileField] = messages[0];
        }
        if (Object.keys(next).length > 0) {
          setErrors(next);
          return;
        }
      }

      setGeneralError(getApiErrorMessage(err, t("saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  function nextFromName() {
    const nameErrors: FieldErrors = {};
    if (form.first_name.trim() === "") nameErrors.first_name = t("required");
    if (form.last_name.trim() === "") nameErrors.last_name = t("required");
    if (Object.keys(nameErrors).length > 0) {
      setErrors(nameErrors);
      return;
    }

    if (detailsMissing.length === 0) {
      void save();
      return;
    }

    setStep("details");
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={step === "name" ? t("titleName") : t("titleAddress")}
      className="fixed inset-0 z-80 flex items-center justify-center bg-white/80 dark:bg-stone-900/80 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[calc(100vh-2rem)] w-full max-w-md overflow-y-auto rounded-3xl bg-white dark:bg-stone-900 p-5 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 dark:ring-stone-700 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold tracking-wider text-rose-400 uppercase">
              {t("progress", {
                step: step === "name" ? 1 : 2,
                total: detailsMissing.length === 0 ? 1 : 2,
              })}
            </p>
            <h2 className="mt-1 text-sm font-semibold text-stone-900 dark:text-stone-100">
              {step === "name" ? t("titleName") : t("titleAddress")}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
              {step === "name"
                ? namesMissing
                  ? t("bodyNameMissing")
                  : t("bodyName")
                : t("bodyAddress")}
            </p>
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

        {step === "name" ? (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label={t("firstName")}
                required
                error={errors.first_name}
              >
                <TextInput
                  value={form.first_name}
                  onChange={(event) => set("first_name", event.target.value)}
                  autoComplete="given-name"
                  maxLength={100}
                  invalid={Boolean(errors.first_name)}
                />
              </Field>
              <Field label={t("lastName")} required error={errors.last_name}>
                <TextInput
                  value={form.last_name}
                  onChange={(event) => set("last_name", event.target.value)}
                  autoComplete="family-name"
                  maxLength={100}
                  invalid={Boolean(errors.last_name)}
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {!namesMissing && (
                <button
                  type="button"
                  onClick={nextFromName}
                  disabled={saving}
                  className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {t("noChange")}
                </button>
              )}
              <button
                type="button"
                onClick={nextFromName}
                disabled={saving}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/30 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : null}
                {t("saveChanges")}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {detailsMissing.includes("phone") && (
              <Field
                label={t("phone")}
                required
                error={errors.phone}
                hint={t("phoneHint")}
                prefix="+91"
              >
                <TextInput
                  type="tel"
                  inputMode="numeric"
                  value={form.phone}
                  onChange={(event) =>
                    set(
                      "phone",
                      event.target.value.replace(/\D/g, "").slice(0, 10),
                    )
                  }
                  autoComplete="tel-national"
                  maxLength={10}
                  placeholder="123456"
                  className="pl-10"
                  invalid={Boolean(errors.phone)}
                />
              </Field>
            )}

            {/* The two address lines always go together: if either is missing,
                ask for both so the shopper sees the full street address. */}
            {(detailsMissing.includes("address_line_1") ||
              detailsMissing.includes("address_line_2")) && (
              <>
                <Field
                  label={t("addressLine1")}
                  required
                  error={errors.address_line_1}
                >
                  <TextInput
                    value={form.address_line_1}
                    onChange={(event) =>
                      set("address_line_1", event.target.value)
                    }
                    autoComplete="address-line1"
                    maxLength={255}
                    invalid={Boolean(errors.address_line_1)}
                  />
                </Field>

                <Field
                  label={t("addressLine2")}
                  required
                  error={errors.address_line_2}
                >
                  <TextInput
                    value={form.address_line_2}
                    onChange={(event) =>
                      set("address_line_2", event.target.value)
                    }
                    autoComplete="address-line2"
                    maxLength={255}
                    invalid={Boolean(errors.address_line_2)}
                  />
                </Field>
              </>
            )}

            {(detailsMissing.includes("city") ||
              detailsMissing.includes("state") ||
              detailsMissing.includes("postal_code")) && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {detailsMissing.includes("city") && (
                  <Field label={t("city")} required error={errors.city}>
                    <TextInput
                      value={form.city}
                      onChange={(event) => set("city", event.target.value)}
                      autoComplete="address-level2"
                      maxLength={100}
                      invalid={Boolean(errors.city)}
                    />
                  </Field>
                )}
                {detailsMissing.includes("state") && (
                  <Field label={t("state")} required error={errors.state}>
                    <TextInput
                      value={form.state}
                      onChange={(event) => set("state", event.target.value)}
                      autoComplete="address-level1"
                      maxLength={100}
                      invalid={Boolean(errors.state)}
                    />
                  </Field>
                )}
                {detailsMissing.includes("postal_code") && (
                  <Field
                    label={t("postalCode")}
                    required
                    error={errors.postal_code}
                    className="sm:col-span-2"
                  >
                    <TextInput
                      inputMode="numeric"
                      maxLength={6}
                      value={form.postal_code}
                      onChange={(event) =>
                        set("postal_code", event.target.value)
                      }
                      autoComplete="postal-code"
                      invalid={Boolean(errors.postal_code)}
                    />
                  </Field>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setStep("name")}
                disabled={saving}
                className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t("back")}
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/30 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {t("saveAndPlace")}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

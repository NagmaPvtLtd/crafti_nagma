"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { AlertCircle, Loader2, ShieldAlert } from "lucide-react";

import Field from "../utils/Form/Field";
import TextInput from "../utils/Form/TextInput";
import PasswordInput from "../utils/Form/PasswordInput";
import PageWrapper from "../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../utils/SectionDiv";

/**
 * The recovery step for a locked-out password login.
 *
 * The account is never locked at the low threshold — the IP is. This page
 * re-submits the same credentials flow (no second password store, no second
 * validation), so a correct password signs in even from a cooled address and a
 * wrong one simply fails again without revealing thresholds or counters.
 */
export default function LoginRecoverClient() {
  const t = useTranslations("login.recover");
  const locale = useLocale();
  const router = useRouter();
  const sp = useSearchParams();

  const [email, setEmail] = useState(sp.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const profileHref =
    locale === "en"
      ? "/dashboard/profile?changePassword=1"
      : `/${locale}/dashboard/profile?changePassword=1`;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFailed(false);
    setBusy(true);

    try {
      const result = await signIn("credentials", {
        email: email.trim().toLowerCase(),
        password,
        redirect: false,
        callbackUrl: profileHref,
      });

      if (!result || result.error) {
        /* Deliberately one message for every refusal: a locked IP, a locked
           account and a wrong password must be indistinguishable here, or the
           page becomes a counter oracle. */
        setFailed(true);
        return;
      }

      window.dispatchEvent(new CustomEvent("wishlist:reset"));
      router.replace(profileHref);
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageWrapper variant="form">
      <div className="mx-auto w-full max-w-md px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="min-w-0">
          <SectionEyebrow>{t("eyebrow")}</SectionEyebrow>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
            {t("title")}
          </h1>
        </div>

        <SectionDivider className="my-6" size={11} />

        <div className="w-full rounded-3xl backdrop-blur-md">
          <div className="flex items-start gap-2 rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2.5 text-sm text-amber-800 dark:text-amber-300">
            <ShieldAlert size={16} className="mt-0.5 shrink-0" />
            <p>{t("body")}</p>
          </div>

          {failed && (
            <div
              role="alert"
              aria-live="polite"
              className="mt-3 flex items-start gap-2 rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2.5 text-sm text-rose-700 dark:text-rose-300"
            >
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              <p>{t("failed")}</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-4 space-y-3" noValidate>
            <Field label={t("email")} required>
              <TextInput
                type="email"
                required
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="user@craftinagma.com"
              />
            </Field>

            <Field label={t("password")} required>
              <PasswordInput
                required
                autoFocus={!email}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>

            <button
              type="submit"
              disabled={busy}
              className="mt-1 flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-rose-500 px-4 py-2.5 text-sm font-medium text-white shadow-sm shadow-rose-500/25 transition hover:bg-rose-600 disabled:opacity-60 active:scale-[0.98]"
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              {t("submit")}
            </button>
          </form>

          <button
            type="button"
            onClick={() => router.push(locale === "en" ? "/login" : `/${locale}/login`)}
            className="mt-4 w-full cursor-pointer text-center text-xs font-medium text-stone-600 dark:text-stone-300 transition-colors hover:text-stone-800 dark:hover:text-stone-100"
          >
            {t("back")}
          </button>
        </div>
      </div>
    </PageWrapper>
  );
}

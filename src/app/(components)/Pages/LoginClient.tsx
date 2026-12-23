"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { signIn } from "next-auth/react";
import { AlertCircle, AlertTriangle, Loader2 } from "lucide-react";
import { GoogleIcon } from "../utils/SocialIcons";
import {
  FALLBACK_ERROR,
  resolveAuthError,
} from "../../../utils/Auth/AuthErrors";
import {
  isRecoveryRequired,
  parseCooldownError,
  parseWrongPasswordError,
} from "../../../utils/Auth/Auth.loginCooldown.util";
import Field from "../utils/Form/Field";
import TextInput from "../utils/Form/TextInput";
import PasswordInput from "../utils/Form/PasswordInput";
import PageWrapper from "../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../utils/SectionDiv";

type LoginError = {
  message: string;
  tone: "error" | "warning";
};

function resolveLoginError(raw: string | null | undefined): LoginError | null {
  const cooldown = parseCooldownError(raw);
  if (cooldown) return { message: cooldown, tone: "error" };

  const wrongPassword = parseWrongPasswordError(raw);
  if (wrongPassword) return { message: wrongPassword, tone: "warning" };

  const message = resolveAuthError(raw);
  return message ? { message, tone: "error" } : null;
}

export default function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const t = useTranslations("login");
  const locale = useLocale();

  /* Signed-in visitors land back where they started; a bare visit keeps the
     language they were browsing in. Only an in-app path is accepted as a
     callback, so a stray query string cannot bounce anyone off the site. */
  const requestedCallback = sp.get("callbackUrl") ?? "";
  const callbackUrl =
    requestedCallback.startsWith("/") && !requestedCallback.startsWith("//")
      ? requestedCallback
      : locale === "en"
        ? "/"
        : `/${locale}`;
  const queryError = resolveLoginError(sp.get("error"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  /* One loading state per button, so the spinner shows only on the button
     the shopper clicked: the Google button up top, the email/password
     submit in the middle, and the "new user" Google hint at the bottom.
     The two Google buttons share `signIn("google", ...)` but must not share
     a spinner — clicking one must not light up the other. */
  const [busy, setBusy] = useState<
    "credentials" | "google" | "googleNewUser" | null
  >(null);
  const [formError, setFormError] = useState<LoginError | null>(null);

  const message = formError ?? queryError;
  const isBusy = busy !== null;

  async function handleCredentials(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setBusy("credentials");

    try {
      const result = await signIn("credentials", {
        email: email.trim().toLowerCase(),
        password,
        redirect: false,
        callbackUrl,
      });

      if (!result) {
        setFormError({ message: FALLBACK_ERROR, tone: "error" });
        return;
      }

      if (result.error) {
        /* A wrong guess from a locked IP or account is not an error to retry:
           the recovery page asks for the password once more and, on success,
           sends the customer to change it. */
        if (isRecoveryRequired(result.error)) {
          const recoverHref =
            locale === "en" ? "/login/recover" : `/${locale}/login/recover`;
          router.push(`${recoverHref}?email=${encodeURIComponent(email.trim())}`);
          return;
        }

        setFormError(resolveLoginError(result.error));
        return;
      }

      /* The wishlist store may still hold the guest state from before this
         sign-in; forget it so the next heart asks for this shopper's ids. */
      window.dispatchEvent(new CustomEvent("wishlist:reset"));

      /* The page the shopper came from wins over NextAuth's own guess, which
         can only see `baseUrl` and would send a relative callback home. */
      router.replace(callbackUrl);
      router.refresh();
    } catch {
      setFormError({ message: FALLBACK_ERROR, tone: "error" });
    } finally {
      setBusy(null);
    }
  }

  function handleGoogle(source: "google" | "googleNewUser") {
    setBusy(source);
    signIn("google", { callbackUrl });
  }

  return (
    <PageWrapper variant="form">
      <div className="mx-auto w-full max-w-md  px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="min-w-0">
          <SectionEyebrow>{t("eyebrow")}</SectionEyebrow>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
            {t("title")}
          </h1>
        </div>

        <SectionDivider className="my-6" size={11} />

        <div className="w-full rounded-3xl backdrop-blur-md">
          {message && (
            <div
              role="alert"
              aria-live="polite"
              className={`mt-4 flex items-start gap-2 rounded-2xl border px-3 py-2.5 text-sm ${
                message.tone === "warning"
                  ? "border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300"
                  : "border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
              }`}
            >
              {message.tone === "warning" ? (
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              ) : (
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
              )}
              <div className="space-y-1.5">
                <p>{message.message}</p>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => handleGoogle("google")}
            disabled={isBusy}
            className="mt-5 flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-2.5 text-sm font-medium text-stone-800 dark:text-stone-100 transition hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50/40 dark:hover:bg-rose-500/10 disabled:opacity-60"
          >
            {busy === "google" ? (
              <Loader2 size={16} className="animate-spin text-rose-500 dark:text-rose-400" />
            ) : (
              <GoogleIcon />
            )}
            {t("google")}
          </button>

          <div className="my-5 flex items-center gap-3">
            <span className="h-px flex-1 bg-stone-200 dark:bg-stone-700" />
            <span className="text-[11px] font-medium tracking-wider text-stone-400 dark:text-stone-500 uppercase">
              {t("or")}
            </span>
            <span className="h-px flex-1 bg-stone-200 dark:bg-stone-700" />
          </div>

          <form onSubmit={handleCredentials} className="space-y-3" noValidate>
            <Field label={t("email")} required>
              <TextInput
                type="email"
                required
                autoFocus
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
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>

            <button
              type="submit"
              disabled={isBusy}
              className="mt-1 flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-rose-500 px-4 py-2.5 text-sm font-medium text-white shadow-sm shadow-rose-500/25 transition hover:bg-rose-600 disabled:opacity-60 active:scale-[0.98]"
            >
              {busy === "credentials" && (
                <Loader2 size={16} className="animate-spin" />
              )}
              {t("submit")}
            </button>
          </form>

          <button
            type="button"
            onClick={() => handleGoogle("googleNewUser")}
            disabled={isBusy}
            className="mt-5 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-center text-xs font-medium text-stone-600 dark:text-stone-300 transition-colors  hover:text-stone-800 dark:hover:text-stone-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy === "googleNewUser" && (
              <Loader2 size={14} className="animate-spin text-rose-500 dark:text-rose-400" />
            )}
            <span className="text-rose-600 dark:text-rose-400">{t("newUser")}</span>{" "}
            {t("signupHint")}
          </button>
        </div>
      </div>
    </PageWrapper>
  );
}

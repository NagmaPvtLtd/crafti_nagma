"use client";

import axios from "axios";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Lightbulb, Loader2, Send } from "lucide-react";

import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import {
  SUGGESTION_MESSAGE_MAX,
  SUGGESTION_MESSAGE_MIN,
} from "../../../../utils/zod/suggestion/suggestion.zod";
import { inputClass } from "../../utils/Form/fieldStyles";
import PageWrapper from "../../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const BASE = "/api/user/suggestions";

/** One key, one draft. `sessionStorage` scope is the point: same tab, same origin. */
const DRAFT_KEY = "crafti:suggestion-draft";

/** A draft nobody came back for is forgotten rather than sent weeks later. */
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ */
/*  Draft parking                                                      */
/* ------------------------------------------------------------------ */

/**
 * Parks a guest's message across the login round trip.
 *
 * `sessionStorage` is the right scope for this: it survives the redirect away
 * to `/login` and back, dies with the tab, and is never shared with another tab
 * where somebody else may be signing in. A browser that refuses storage (private
 * mode) simply loses the draft — the sign-in itself still happens.
 */
function saveDraft(message: string) {
  try {
    sessionStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ message, savedAt: Date.now() }),
    );
  } catch {
    /* Nothing to do: the visitor types again after signing in. */
  }
}

/**
 * Reads the parked message once and removes it in the same breath, so neither a
 * refresh nor React's double-run in development can send the same text twice.
 * A draft that expired, or that no longer passes the length rules, is dropped.
 */
function takeDraft(): string | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    sessionStorage.removeItem(DRAFT_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as { message?: unknown; savedAt?: unknown };
    if (typeof parsed.message !== "string") return null;
    if (typeof parsed.savedAt !== "number") return null;
    if (Date.now() - parsed.savedAt > DRAFT_TTL_MS) return null;

    const message = parsed.message.trim();
    if (message.length < SUGGESTION_MESSAGE_MIN) return null;
    if (message.length > SUGGESTION_MESSAGE_MAX) return null;

    return message;
  } catch {
    return null;
  }
}

/**
 * Login URL that comes back to the page the visitor is on, locale included —
 * `/hi/suggestions` returns to `/hi/suggestions`, not to English.
 */
function signInHref(): string {
  const here =
    typeof window === "undefined" ? "/suggestions" : window.location.pathname;
  return `/login?callbackUrl=${encodeURIComponent(here || "/suggestions")}`;
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

/**
 * The whole customer side of suggestions: one textarea, one button, one
 * thank-you.
 *
 * The page is public, but the inbox is not: a guest may read it and write in it,
 * and the message is parked in `sessionStorage` the moment they press send. They
 * then sign in and come straight back here, where the parked text is sent for
 * them and the thank-you panel appears. `POST /api/user/suggestions` still
 * requires a session, so nothing can reach the inbox without an account.
 *
 * Nothing here remembers what was sent. There is no list of past messages and no
 * place to check a status, because the feature is a one-way inbox. That is why a
 * successful send swaps the form for a thank-you panel, and why the panel can
 * only start a blank message again.
 */
export default function SuggestionFormClient({
  isSignedIn,
}: {
  isSignedIn: boolean;
}) {
  const t = useTranslations("dashboard.suggestions");
  const router = useRouter();

  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  /* The resumed draft is sent once per mount, and only after sign-in. */
  const resumed = useRef(false);

  /* The counter and the length checks use the same unit the API validates:
     JavaScript string length. An emoji counts as two, so the number on screen
     can never be lower than the number the server sees. */
  const typed = message.length;
  const overLimit = typed > SUGGESTION_MESSAGE_MAX;

  /**
   * Posts one message that already passed the length rules. Shared by the button
   * and by the draft a guest left behind, so both take the same path.
   */
  const send = useCallback(
    async (value: string) => {
      setSubmitting(true);
      setError(null);

      try {
        await axios.post(BASE, { message: value });

        /* The text is dropped rather than kept behind the panel: a pre-filled
           form under "thank you" invites a second, accidental send. */
        setMessage("");
        setSent(true);
      } catch (err) {
        const status = axios.isAxiosError(err) ? err.response?.status : null;

        /* A session that died while the tab sat open ends in a login round trip
           that comes back here — and, like a guest's, the text survives it. */
        if (status === 401) {
          saveDraft(value);
          router.push(signInHref());
          return;
        }

        /* The message is still in the box, so a retry costs nothing. */
        setError(getApiErrorMessage(err, t("submitFailed")));
      } finally {
        setSubmitting(false);
      }
    },
    [router, t],
  );

  /* Coming back from sign-in with a parked message: send it for them, once. */
  useEffect(() => {
    if (!isSignedIn || resumed.current) return;
    resumed.current = true;

    const draft = takeDraft();
    if (!draft) return;

    /* The writes wait a tick: a synchronous setState in an effect body is
       exactly the cascading render the lint rule forbids. The timer is not
       cleared on purpose — in development StrictMode the effect runs twice and
       the draft is already taken, so cancelling would drop the only send this
       mount will make. */
    setTimeout(() => {
      setMessage(draft);
      void send(draft);
    }, 0);
  }, [isSignedIn, send]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const value = message.trim();

    /* Checked here first so a short message never costs a round trip. The
       server applies the same bounds, so this is a courtesy, not a rule. */
    if (value.length < SUGGESTION_MESSAGE_MIN) {
      setError(t("tooShort", { min: SUGGESTION_MESSAGE_MIN }));
      return;
    }
    if (value.length > SUGGESTION_MESSAGE_MAX) {
      setError(t("tooLong", { max: SUGGESTION_MESSAGE_MAX }));
      return;
    }

    /* A guest keeps the text on this device and signs in: the page sends it on
       the way back, so the message is never retyped. */
    if (!isSignedIn) {
      saveDraft(value);
      router.push(signInHref());
      return;
    }

    await send(value);
  }

  return (
    <PageWrapper variant="form">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <SectionEyebrow href={isSignedIn ? "/dashboard" : "/"}>
          {isSignedIn ? t("back") : t("backHome")}
        </SectionEyebrow>

        <header className="mt-2">
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
            {t("title")}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 dark:text-stone-300">
            {isSignedIn ? t("lead") : t("guestLead")}
          </p>
        </header>

        <SectionDivider className="my-6" size={11} />

        {sent ? (
          <section
            role="status"
            aria-live="polite"
            className="rounded-2xl border border-emerald-200/70 dark:border-emerald-500/30 bg-white/85 dark:bg-stone-900/85 p-6 text-center backdrop-blur-sm sm:rounded-3xl sm:p-10"
          >
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-7 w-7" />
            </span>
            <h2 className="mt-4 text-lg font-semibold text-stone-900 dark:text-stone-100 sm:text-xl">
              {t("successTitle")}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-stone-600 dark:text-stone-300">
              {t("successBody")}
            </p>
            <button
              type="button"
              onClick={() => {
                setSent(false);
                setError(null);
              }}
              className="mt-6 inline-flex cursor-pointer items-center justify-center gap-2 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-4 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
            >
              <Lightbulb className="h-3.5 w-3.5" />
              {t("sendAnother")}
            </button>
          </section>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-4 backdrop-blur-sm sm:rounded-3xl sm:p-6"
          >
            <label
              htmlFor="suggestion-message"
              className="text-[11px] font-semibold tracking-widest text-stone-500 dark:text-stone-400 uppercase"
            >
              {t("label")}
            </label>

            <textarea
              id="suggestion-message"
              name="message"
              value={message}
              onChange={(event) => {
                setMessage(event.target.value);
                if (error) setError(null);
              }}
              rows={8}
              placeholder={t("placeholder")}
              aria-invalid={error !== null}
              aria-describedby="suggestion-message-help"
              className={`${inputClass(error !== null)} mt-2 min-h-40 resize-y leading-relaxed`}
            />

            <div
              id="suggestion-message-help"
              className="mt-2 flex justify-end text-[11px] text-stone-500 dark:text-stone-400"
            >
              <span
                className={
                  overLimit ? "font-semibold text-rose-600 dark:text-rose-400" : "tabular-nums"
                }
              >
                {t("counter", {
                  count: typed,
                  max: SUGGESTION_MESSAGE_MAX,
                })}
              </span>
            </div>

            {error && (
              <p
                role="alert"
                className="mt-3 rounded-xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 px-3 py-2 text-xs leading-relaxed text-rose-700 dark:text-rose-300"
              >
                {error}
              </p>
            )}

            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                disabled={submitting || overLimit || message.trim().length === 0}
                className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-full bg-rose-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {submitting ? t("sending") : t("submit")}
              </button>
            </div>
          </form>
        )}
      </div>
    </PageWrapper>
  );
}

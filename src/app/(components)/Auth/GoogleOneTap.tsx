"use client";

import { useCallback, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { signIn } from "next-auth/react";
import toast from "react-hot-toast";

import {
  FALLBACK_ERROR,
  resolveAuthError,
} from "../../../utils/Auth/AuthErrors";

type CredentialResponse = {
  credential: string;
};

type GoogleIdConfiguration = {
  client_id: string;
  callback: (response: CredentialResponse) => void;
  auto_select?: boolean;
  cancel_on_tap_outside?: boolean;
  context?: "signin" | "signup" | "use";
  itp_support?: boolean;
};

type GoogleAccountsId = {
  initialize: (config: GoogleIdConfiguration) => void;
  prompt: () => void;
  disableAutoSelect: () => void;
};

declare global {
  interface Window {
    google?: {
      accounts: {
        id: GoogleAccountsId;
      };
    };
    onGoogleLibraryLoad?: () => void;
  }
}

/** Where the shopper should land after a One Tap sign-in. */
function resolveCallbackUrl(): string {
  const url = new URL(window.location.href);

  /* On the login page, honour ?callbackUrl= so a shopper bounced from /cart
     returns to the cart instead of staying on the login screen. */
  if (/^\/(?:(?:en|hi)\/)?login\/?$/.test(url.pathname)) {
    const requested = url.searchParams.get("callbackUrl") ?? "";
    if (requested.startsWith("/") && !requested.startsWith("//")) {
      return requested;
    }
    return url.pathname.startsWith("/hi/") ? "/hi" : "/";
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Google One Tap prompt for signed-out visitors.
 *
 * The Google Identity Services script itself is loaded once from the root
 * layout with `next/script`. This component initializes it with the server
 * client id and sends the returned ID token to the NextAuth
 * `google-one-tap` provider, which verifies it with Google and runs the same
 * gates as the regular Google sign-in flow.
 */
export default function GoogleOneTap({ clientId }: { clientId: string }) {
  const t = useTranslations("login");
  const initializedRef = useRef(false);
  const busyRef = useRef(false);

  const handleCredential = useCallback(
    async (response: CredentialResponse) => {
      const credential = response?.credential?.trim();
      if (!credential || busyRef.current) return;

      busyRef.current = true;
      try {
        const result = await signIn("google-one-tap", {
          credential,
          redirect: false,
          callbackUrl: resolveCallbackUrl(),
        });

        if (!result || result.error) {
          const message =
            result?.error && result.error !== "CredentialsSignin"
              ? resolveAuthError(result.error)
              : FALLBACK_ERROR;
          toast.error(message ?? FALLBACK_ERROR);
          return;
        }

        window.dispatchEvent(new CustomEvent("wishlist:reset"));
        toast.success(t("oneTapSuccess"));
        window.location.assign(result.url ?? resolveCallbackUrl());
      } catch {
        toast.error(FALLBACK_ERROR);
      } finally {
        busyRef.current = false;
      }
    },
    [t],
  );

  useEffect(() => {
    if (!clientId) return;

    let cancelled = false;

    const init = () => {
      if (cancelled || initializedRef.current) return;
      const google = window.google;
      if (!google?.accounts?.id) return;

      initializedRef.current = true;
      google.accounts.id.initialize({
        client_id: clientId,
        callback: handleCredential,
        auto_select: false,
        cancel_on_tap_outside: true,
        context: "signup",
        itp_support: true,
      });
      google.accounts.id.prompt();
    };

    if (window.google?.accounts?.id) {
      init();
      return;
    }

    const script = document.getElementById(
      "google-one-tap-script",
    ) as HTMLScriptElement | null;
    const onLoad = () => init();
    script?.addEventListener("load", onLoad);

    const previousLibraryCallback = window.onGoogleLibraryLoad;
    const onLibraryLoad = () => {
      previousLibraryCallback?.();
      init();
    };
    window.onGoogleLibraryLoad = onLibraryLoad;

    return () => {
      cancelled = true;
      script?.removeEventListener("load", onLoad);
      if (window.onGoogleLibraryLoad === onLibraryLoad) {
        window.onGoogleLibraryLoad = previousLibraryCallback;
      }
    };
  }, [clientId, handleCredential]);

  return null;
}

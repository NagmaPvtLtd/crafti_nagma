"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Share, SquarePlus, X } from "lucide-react";

import {
  INSTALL_BANNER_DISMISS_KEY,
  INSTALL_BANNER_DISMISS_MS,
  PWA_ICON_PATH,
} from "../../utils/pwa.util";

type InstallChoice = { outcome: "accepted" | "dismissed" };
type BannerMode = "hidden" | "android" | "ios";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: readonly string[];
  readonly userChoice: Promise<InstallChoice>;
  prompt: () => Promise<void>;
}

type StandaloneNavigator = Navigator & { standalone?: boolean };

const IOS_USER_AGENT = /iPad|iPhone|iPod/;
const IOS_NON_SAFARI = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA|YaBrowser/;
const IOS_IN_APP_BROWSER =
  /Instagram|FBAN|FBAV|FB_IAB|Line\/|Twitter|TikTok|Snapchat|Pinterest|WhatsApp|MicroMessenger/i;

function isStandalone(): boolean {
  const standaloneNavigator = window.navigator as StandaloneNavigator;
  if (standaloneNavigator.standalone === true) return true;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches
  );
}

function isIosDevice(): boolean {
  const { userAgent, platform, maxTouchPoints } = window.navigator;
  if (IOS_USER_AGENT.test(userAgent)) return true;
  return platform === "MacIntel" && maxTouchPoints > 1;
}

function isIosSafari(): boolean {
  if (!isIosDevice()) return false;
  const { userAgent } = window.navigator;
  if (IOS_NON_SAFARI.test(userAgent)) return false;
  if (IOS_IN_APP_BROWSER.test(userAgent)) return false;
  return /Safari\//.test(userAgent) && !/Chrome\//.test(userAgent);
}

function isDismissedRecently(): boolean {
  try {
    const raw = window.localStorage.getItem(INSTALL_BANNER_DISMISS_KEY);
    if (!raw) return false;
    const dismissedAt = Number.parseInt(raw, 10);
    if (!Number.isFinite(dismissedAt)) return false;
    return Date.now() - dismissedAt < INSTALL_BANNER_DISMISS_MS;
  } catch {
    return false;
  }
}

function rememberDismissal(): void {
  try {
    window.localStorage.setItem(INSTALL_BANNER_DISMISS_KEY, String(Date.now()));
  } catch {
    return;
  }
}

export default function InstallBanner() {
  const t = useTranslations("installBanner");
  const promptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [mode, setMode] = useState<BannerMode>("hidden");
  const [entered, setEntered] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    };
    if (document.readyState === "complete") {
      register();
      return;
    }
    window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);

  useEffect(() => {
    if (isStandalone() || isDismissedRecently()) return;

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      promptRef.current = event as BeforeInstallPromptEvent;
      setMode("android");
    };

    const onInstalled = () => {
      promptRef.current = null;
      setSheetOpen(false);
      setMode("hidden");
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);

    const iosProbe = window.setTimeout(() => {
      if (!isIosSafari()) return;
      setMode((current) => (current === "hidden" ? "ios" : current));
    }, 0);

    return () => {
      window.clearTimeout(iosProbe);
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (mode === "hidden") return;
    const frame = window.setTimeout(() => setEntered(true), 20);
    return () => window.clearTimeout(frame);
  }, [mode]);

  useEffect(() => {
    if (!sheetOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen]);

  const handleInstall = useCallback(async () => {
    if (mode === "ios") {
      setSheetOpen(true);
      return;
    }
    const promptEvent = promptRef.current;
    if (!promptEvent) return;
    promptRef.current = null;
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch {
      promptRef.current = null;
    }
    setMode("hidden");
  }, [mode]);

  const handleDismiss = useCallback(() => {
    rememberDismissal();
    setSheetOpen(false);
    setMode("hidden");
  }, []);

  const closeSheet = useCallback(() => setSheetOpen(false), []);

  if (mode === "hidden") return null;

  const motionClass = entered
    ? "translate-y-0 opacity-100"
    : "translate-y-3 opacity-0";

  return (
    <>
      <div className="fixed inset-x-3 bottom-24 z-20 md:hidden">
        <div
          className={`relative flex items-center gap-3 rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white/95 dark:bg-stone-900/95 p-3 shadow-xl shadow-stone-900/10 backdrop-blur-sm transition-all duration-300 ${motionClass}`}
        >
          <Image
            src={PWA_ICON_PATH}
            alt=""
            width={44}
            height={44}
            className="h-11 w-11 shrink-0 rounded-xl"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
              {t("title")}
            </p>
            <p className="mt-0.5 text-[11px] leading-snug text-stone-500 dark:text-stone-400">
              {t("subtitle")}
            </p>
          </div>
          <button
            type="button"
            onClick={handleInstall}
            className="shrink-0 cursor-pointer rounded-full bg-rose-500 px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 active:scale-95"
          >
            {t("install")}
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label={t("close")}
            className="absolute -top-2 -right-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 text-rose-500 dark:text-rose-400 shadow-md shadow-rose-200/50 dark:shadow-black/40 transition-colors hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
          >
            <X className="h-3.5 w-3.5" strokeWidth={2.5} />
          </button>
        </div>
      </div>

      {sheetOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/40 p-3 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-sheet-title"
        >
          <div
            className={`w-full max-w-sm rounded-2xl bg-white dark:bg-stone-900 p-5 shadow-2xl transition-all duration-300 ${motionClass}`}
          >
            <div className="flex items-start justify-between gap-3">
              <h2
                id="install-sheet-title"
                className="text-base font-semibold text-stone-900 dark:text-stone-100"
              >
                {t("ios.title")}
              </h2>
              <button
                type="button"
                onClick={closeSheet}
                aria-label={t("close")}
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-stone-900 text-rose-500 dark:text-rose-400 transition-colors hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
              >
                <X className="h-4 w-4" strokeWidth={2.5} />
              </button>
            </div>

            <ol className="mt-4 space-y-3">
              <li className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
                  <Share className="h-4 w-4" />
                </span>
                <p className="pt-1.5 text-sm leading-snug text-stone-700 dark:text-stone-200">
                  {t("ios.stepShare")}
                </p>
              </li>
              <li className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
                  <SquarePlus className="h-4 w-4" />
                </span>
                <p className="pt-1.5 text-sm leading-snug text-stone-700 dark:text-stone-200">
                  {t("ios.stepAddToHome")}
                </p>
              </li>
              <li className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
                  <Check className="h-4 w-4" />
                </span>
                <p className="pt-1.5 text-sm leading-snug text-stone-700 dark:text-stone-200">
                  {t("ios.stepConfirm")}
                </p>
              </li>
            </ol>

            <button
              type="button"
              onClick={closeSheet}
              className="mt-5 w-full cursor-pointer rounded-full bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 active:scale-[0.98]"
            >
              {t("ios.gotIt")}
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

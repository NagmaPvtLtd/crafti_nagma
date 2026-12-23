"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { createPortal } from "react-dom";
import { Phone, X } from "lucide-react";

import { WhatsAppIcon } from "./SocialIcons";

export type ContactLinks = {
  display: string;
  call: string;
  whatsapp: string;
};

export function getContactLinks(
  phone: string,
  countryCode = "91",
): ContactLinks | null {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;

  const prefix = countryCode.replace(/\D/g, "");
  const normalized =
    prefix && !digits.startsWith(prefix) ? `${prefix}${digits}` : digits;
  const display =
    normalized.length === 12 && normalized.startsWith("91")
      ? `+91 ${normalized.slice(2)}`
      : `+${normalized}`;

  return {
    display,
    call: `tel:+${normalized}`,
    whatsapp: `https://wa.me/${normalized}`,
  };
}

type ContactModalProps = {
  phone: string | null;
  contactName?: string;
  countryCode?: string;
  onClose: () => void;
};

export default function ContactModal({
  phone,
  contactName,
  countryCode = "91",
  onClose,
}: ContactModalProps) {
  const t = useTranslations("common.contact");
  useEffect(() => {
    if (!phone) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phone, onClose]);

  if (!phone || typeof document === "undefined") return null;

  const links = getContactLinks(phone, countryCode);
  if (!links) return null;

  const title = contactName ? t("title", { name: contactName }) : t("options");

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-80 flex items-center justify-center bg-stone-900/25 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-stone-900 p-5 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 dark:ring-stone-700 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">{title}</h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
              {t("prompt")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closeAria")}
            className="shrink-0 cursor-pointer rounded-full p-1.5 text-stone-400 dark:text-stone-500 transition-colors hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-700 dark:hover:text-stone-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 px-4 py-3 text-center">
          <p className="text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
            {t("phoneNumber")}
          </p>
          <p className="mt-1 text-sm font-semibold text-stone-800 dark:text-stone-100">
            {links.display}
          </p>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <a
            href={links.call}
            onClick={onClose}
            aria-label={t("callAria", { phone: links.display })}
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-4 py-4 text-sm font-semibold text-rose-700 dark:text-rose-300 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15"
          >
            <Phone className="h-5 w-5" />
            {t("call")}
          </a>
          <a
            href={links.whatsapp}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            aria-label={t("whatsappAria", { phone: links.display })}
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-4 text-sm font-semibold text-emerald-700 dark:text-emerald-300 transition-colors hover:border-emerald-300 dark:hover:border-emerald-500/40 hover:bg-emerald-100 dark:hover:bg-emerald-500/15"
          >
            <WhatsAppIcon className="h-5 w-5" />
            {t("whatsapp")}
          </a>
        </div>
      </div>
    </div>,
    document.body,
  );
}

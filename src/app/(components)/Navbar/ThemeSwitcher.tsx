"use client";

import { Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";

import { useTheme } from "../utils/Hooks/useTheme";
import type { Theme } from "../../../utils/Theme/theme.util";

type Props = {
  /** `dropdown` sits inside the desktop profile menu, `mobile` in the hamburger sheet. */
  variant: "dropdown" | "mobile";
};

/** Light / dark selector shown above the language switch in the profile menu. */
export default function ThemeSwitcher({ variant }: Props) {
  const t = useTranslations("nav");
  const { theme, setTheme } = useTheme();

  const optionClass = (active: boolean) =>
    `cursor-pointer rounded-full px-2 py-0.5 text-[11px] font-semibold transition-colors ${
      active
        ? "bg-white text-rose-600 shadow-sm dark:bg-stone-700 dark:text-rose-300"
        : "text-stone-500 hover:text-rose-600 dark:text-stone-400 dark:hover:text-rose-400"
    }`;

  const options: { value: Theme; label: string; icon: React.ReactNode }[] = [
    { value: "light", label: t("lightMode"), icon: <Sun size={11} /> },
    { value: "dark", label: t("darkMode"), icon: <Moon size={11} /> },
  ];

  return (
    <div
      className={`flex w-full items-center gap-2.5 text-sm ${
        variant === "dropdown"
          ? "border-t border-stone-100 px-4 py-2.5 text-stone-700 dark:border-stone-800 dark:text-stone-200"
          : "rounded-lg border border-stone-200 bg-white px-3 py-2.5 text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
      }`}
    >
      {theme === "dark" ? (
        <Moon size={15} className="shrink-0 text-stone-400 dark:text-stone-500" />
      ) : (
        <Sun size={15} className="shrink-0 text-stone-400 dark:text-stone-500" />
      )}
      <span className={variant === "mobile" ? "font-medium" : ""}>
        {t("theme")}
      </span>
      <div
        role="group"
        aria-label={t("theme")}
        className="ml-auto inline-flex items-center gap-0.5 rounded-full border border-stone-200 bg-stone-50 p-0.5 dark:border-stone-700 dark:bg-stone-800/60"
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setTheme(option.value)}
            aria-pressed={theme === option.value}
            className={`inline-flex items-center gap-1 ${optionClass(
              theme === option.value,
            )}`}
          >
            {option.icon}
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

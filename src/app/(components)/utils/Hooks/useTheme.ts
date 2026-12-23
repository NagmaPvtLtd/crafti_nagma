"use client";

import { useCallback, useSyncExternalStore } from "react";

import {
  getCurrentTheme,
  getThemeServerSnapshot,
  setTheme as persistTheme,
  subscribeTheme,
  type Theme,
} from "../../../../utils/Theme/theme.util";

/** Reads and changes the active light/dark theme. */
export function useTheme() {
  const theme = useSyncExternalStore<Theme>(
    subscribeTheme,
    getCurrentTheme,
    getThemeServerSnapshot,
  );

  const setTheme = useCallback((next: Theme) => {
    persistTheme(next);
  }, []);

  const toggleTheme = useCallback(() => {
    persistTheme(getCurrentTheme() === "dark" ? "light" : "dark");
  }, []);

  return { theme, setTheme, toggleTheme };
}

import { useCallback, useEffect, useState } from "react";
import { loadPreferences, savePreferences, type ThemePreference } from "../lib/storage";

/**
 * Every color token is written with light-dark(), so the theme is just the
 * root's color-scheme: "light" or "dark" pins it, and clearing it falls back
 * to the stylesheet's "light dark", which follows the operating system.
 * index.html runs the same step inline before first paint, so a saved
 * choice never flashes the other theme on load.
 */
export function applyTheme(theme: ThemePreference): void {
  const root = document.documentElement;
  root.style.colorScheme = theme === "system" ? "" : theme;
  root.dataset.theme = theme;
}

export function useTheme(): [ThemePreference, (theme: ThemePreference) => void] {
  const [theme, setThemeState] = useState<ThemePreference>(() => loadPreferences().theme);
  useEffect(() => applyTheme(theme), [theme]);
  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next);
    savePreferences({ theme: next });
  }, []);
  return [theme, setTheme];
}

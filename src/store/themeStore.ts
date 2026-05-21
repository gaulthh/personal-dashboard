import { create } from "zustand";

export type Theme = "light" | "dark" | "system";

const STORAGE_KEY = "app-theme";

function loadTheme(): Theme {
  if (typeof localStorage === "undefined") return "light";
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === "light" || raw === "dark" || raw === "system") return raw;
  return "light";
}

function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Применяет тему к document.documentElement через класс .dark. */
function applyTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const isDark = theme === "dark" || (theme === "system" && systemPrefersDark());
  root.classList.toggle("dark", isDark);
}

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  /** Инициализация: применить сохранённую тему и подписаться на изменения системной. */
  init: () => () => void;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: loadTheme(),

  setTheme: (theme) => {
    localStorage.setItem(STORAGE_KEY, theme);
    set({ theme });
    applyTheme(theme);
  },

  init: () => {
    applyTheme(get().theme);
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (get().theme === "system") applyTheme("system");
    };
    mq?.addEventListener?.("change", onChange);
    return () => mq?.removeEventListener?.("change", onChange);
  },
}));

import { create } from "zustand";
import { persist } from "zustand/middleware";

const THEME_STORAGE_KEY = "theme";

let mediaQuery;
let mediaListener;

const applyThemeToDocument = (value) => {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = value;
  root.classList.toggle("dark", value === "dark");
};

export const useThemeStore = create(
  persist(
    (set, get) => ({
      mode: "light",

      setMode: (value) => {
        const normalized = value === "dark" ? "dark" : "light";
        set({ mode: normalized });
        applyThemeToDocument(normalized);
      },

      toggleMode: () => {
        const next = get().mode === "dark" ? "light" : "dark";
        get().setMode(next);
      },

      applyTheme: (value) => {
        applyThemeToDocument(value ?? get().mode);
      },

      initialize: () => {
        if (typeof window === "undefined") {
          return;
        }

        let mode = get().mode;
        const stored = window.localStorage?.getItem(THEME_STORAGE_KEY);
        if (!stored) {
          const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches;
          mode = prefersDark ? "dark" : "light";
          set({ mode });
        }

        applyThemeToDocument(mode);

        if (window.matchMedia) {
          mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
          mediaListener = (event) => {
            const storedMode = window.localStorage?.getItem(THEME_STORAGE_KEY);
            if (storedMode) {
              return;
            }
            get().setMode(event.matches ? "dark" : "light");
          };

          if (mediaQuery?.addEventListener) {
            mediaQuery.addEventListener("change", mediaListener);
          } else if (mediaQuery?.addListener) {
            mediaQuery.addListener(mediaListener);
          }
        }
      },

      cleanup: () => {
        if (mediaQuery?.removeEventListener && mediaListener) {
          mediaQuery.removeEventListener("change", mediaListener);
        } else if (mediaQuery?.removeListener && mediaListener) {
          mediaQuery.removeListener(mediaListener);
        }
      },

      isDark: () => get().mode === "dark",
    }),
    {
      name: THEME_STORAGE_KEY,
      partialize: (state) => ({ mode: state.mode }),
    },
  ),
);

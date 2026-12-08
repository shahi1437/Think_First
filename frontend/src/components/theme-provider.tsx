"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

export type ThemeMode = "light" | "dark";

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  setTheme: () => {},
  toggleTheme: () => {},
});

const STORAGE_KEY = "tf-theme";
const listeners = new Set<() => void>();

function subscribeTheme(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getClientThemeSnapshot(): ThemeMode {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function getServerThemeSnapshot(): ThemeMode {
  return "light";
}

function syncThemeColorMeta(mode: ThemeMode) {
  if (typeof document === "undefined") return;
  const targetColor = mode === "dark" ? "#070d1a" : "#f8fafc";
  let meta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"][data-tf-dynamic="true"]',
  );
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.setAttribute("data-tf-dynamic", "true");
    document.head.appendChild(meta);
  }
  meta.content = targetColor;
}

function applyDocumentTheme(mode: ThemeMode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (mode === "dark") {
    root.classList.add("dark");
    root.style.colorScheme = "dark";
  } else {
    root.classList.remove("dark");
    root.style.colorScheme = "light";
  }
  syncThemeColorMeta(mode);
  for (const listener of listeners) {
    listener();
  }
}

function readStoredTheme(): ThemeMode | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === "dark" || raw === "light") return raw;
  } catch {
    // Ignore storage failures in restricted browsing modes
  }
  return null;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getClientThemeSnapshot,
    getServerThemeSnapshot,
  );

  const setTheme = useCallback((next: ThemeMode) => {
    applyDocumentTheme(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage failures in restricted browsing modes
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(getClientThemeSnapshot() === "dark" ? "light" : "dark");
  }, [setTheme]);

  useEffect(() => {
    // Keep cross-tab theme preference synchronized
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      if (event.newValue === "dark" || event.newValue === "light") {
        applyDocumentTheme(event.newValue);
      }
    };
    window.addEventListener("storage", handleStorage);

    // Follow OS preference live only when user has not explicitly persisted a choice
    let mediaQuery: MediaQueryList | null = null;
    const handleMediaChange = (event: MediaQueryListEvent) => {
      if (readStoredTheme() === null) {
        applyDocumentTheme(event.matches ? "dark" : "light");
      }
    };
    if (typeof window.matchMedia === "function") {
      mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      mediaQuery.addEventListener?.("change", handleMediaChange);
    }

    return () => {
      window.removeEventListener("storage", handleStorage);
      mediaQuery?.removeEventListener?.("change", handleMediaChange);
    };
  }, []);

  const value = useMemo(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

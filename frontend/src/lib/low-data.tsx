"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export const LOW_DATA_STORAGE_KEY = "tf_low_data";

interface LowDataContextValue {
  lowData: boolean;
  setLowData: (enabled: boolean) => void;
  toggleLowData: () => void;
}

const LowDataContext = createContext<LowDataContextValue>({
  lowData: false,
  setLowData: () => {},
  toggleLowData: () => {},
});

function readInitialLowDataPreference(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const stored = window.localStorage.getItem(LOW_DATA_STORAGE_KEY);
    if (stored === "true" || stored === "1") return true;
    if (stored === "false" || stored === "0") return false;
  } catch {
    // Ignore storage read failures in restricted environments
  }
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean };
  };
  return Boolean(nav.connection?.saveData);
}

function applyLowDataAttribute(enabled: boolean): void {
  if (typeof document === "undefined") return;
  if (enabled) {
    document.documentElement.setAttribute("data-low-data", "true");
  } else {
    document.documentElement.removeAttribute("data-low-data");
  }
}

export function LowDataProvider({ children }: { children: ReactNode }) {
  const [lowData, setLowDataState] = useState<boolean>(() =>
    readInitialLowDataPreference(),
  );

  useEffect(() => {
    applyLowDataAttribute(lowData);
  }, [lowData]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LOW_DATA_STORAGE_KEY) return;
      const next = event.newValue === "true" || event.newValue === "1";
      setLowDataState(next);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setLowData = useCallback((enabled: boolean) => {
    setLowDataState(enabled);
    applyLowDataAttribute(enabled);
    try {
      window.localStorage.setItem(
        LOW_DATA_STORAGE_KEY,
        enabled ? "true" : "false",
      );
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const toggleLowData = useCallback(() => {
    setLowData(!lowData);
  }, [lowData, setLowData]);

  const value = useMemo(
    () => ({ lowData, setLowData, toggleLowData }),
    [lowData, setLowData, toggleLowData],
  );

  return (
    <LowDataContext.Provider value={value}>{children}</LowDataContext.Provider>
  );
}

export function useLowData(): LowDataContextValue {
  return useContext(LowDataContext);
}

"use client";

import { useEffect } from "react";
import { useTheme } from "@/components/theme-provider";
import {
  registerCapacitorBackButton,
  syncCapacitorStatusBar,
} from "@/lib/pwa/capacitor-bridge";

export function CapacitorRuntimeBridge() {
  const { theme } = useTheme();

  useEffect(() => {
    syncCapacitorStatusBar(theme);
  }, [theme]);

  useEffect(() => {
    return registerCapacitorBackButton();
  }, []);

  return null;
}

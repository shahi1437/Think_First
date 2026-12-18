import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

// Keep the established mobile/Chromium suite unchanged. These projects exercise
// the same desktop specs, including accessibility and authenticated journeys.
export default defineConfig({
  ...base,
  projects: [
    {
      name: "firefox",
      testIgnore: /iphone\.spec\.ts/,
      use: { ...devices["Desktop Firefox"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "edge",
      testIgnore: /iphone\.spec\.ts/,
      use: { ...devices["Desktop Edge"], channel: "msedge", viewport: { width: 1280, height: 800 } },
    },
  ],
});

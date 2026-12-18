import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "./support";

interface ContrastViolation {
  tag: string;
  text: string;
  fg: string;
  bg: string;
  ratio: number;
  required: number;
  fontSize: number;
}

interface ContrastAuditResult {
  checkedCount: number;
  minRatio: number;
  violations: ContrastViolation[];
}

const ROUTES_TO_AUDIT = [
  { path: "/", name: "home" },
  { path: "/login", name: "login-selector" },
  { path: "/login/student", name: "login-student" },
  { path: "/login/teacher", name: "login-teacher" },
  { path: "/login/admin", name: "login-admin" },
  { path: "/register", name: "register" },
  { path: "/forgot-password", name: "forgot-password" },
  { path: "/offline", name: "offline" },
  { path: "/privacy", name: "privacy" },
  { path: "/terms", name: "terms" },
  { path: "/delete-account", name: "delete-account" },
];

async function setTheme(page: Page, mode: "light" | "dark"): Promise<void> {
  await page.evaluate((targetMode) => {
    window.localStorage.setItem("tf-theme", targetMode);
    if (targetMode === "dark") {
      document.documentElement.classList.add("dark");
      document.documentElement.style.colorScheme = "dark";
    } else {
      document.documentElement.classList.remove("dark");
      document.documentElement.style.colorScheme = "light";
    }
  }, mode);
  await page.waitForTimeout(350);
}

async function auditPageContrast(page: Page): Promise<ContrastAuditResult> {
  return page.evaluate(() => {
    type RGBA = [number, number, number, number];

    // Use an offscreen 1x1 2D canvas so Chromium resolves ALL modern CSS color spaces
    // (oklch, oklab, color-mix, lab, rgb, hsl) into exact rendered sRGB RGBA bytes.
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    function parseColor(input: string): RGBA | null {
      if (!input || input === "transparent" || input === "rgba(0, 0, 0, 0)") {
        return [0, 0, 0, 0];
      }
      if (!ctx) return null;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000000";
      ctx.fillStyle = input;
      ctx.fillRect(0, 0, 1, 1);
      const data = ctx.getImageData(0, 0, 1, 1).data;
      return [data[0], data[1], data[2], data[3] / 255];
    }

    function composite(fg: RGBA, bg: RGBA): RGBA {
      const a = fg[3];
      const outA = a + bg[3] * (1 - a);
      if (outA <= 0) return [0, 0, 0, 0];
      return [
        (fg[0] * a + bg[0] * bg[3] * (1 - a)) / outA,
        (fg[1] * a + bg[1] * bg[3] * (1 - a)) / outA,
        (fg[2] * a + bg[2] * bg[3] * (1 - a)) / outA,
        outA,
      ];
    }

    function relLuminance([r, g, b]: RGBA): number {
      const toLinear = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    }

    function contrastRatio(fg: RGBA, bg: RGBA): number {
      const blendedFg = fg[3] < 1 ? composite(fg, bg) : fg;
      const l1 = relLuminance(blendedFg);
      const l2 = relLuminance(bg);
      const lighter = Math.max(l1, l2);
      const darker = Math.min(l1, l2);
      return (lighter + 0.05) / (darker + 0.05);
    }

    function resolveEffectiveBackground(el: Element): RGBA {
      const layers: RGBA[] = [];
      let cur: Element | null = el;
      while (cur) {
        const style = window.getComputedStyle(cur);
        const parsed = parseColor(style.backgroundColor);
        if (parsed && parsed[3] > 0) {
          layers.push(parsed);
          if (parsed[3] >= 0.999) break;
        }
        cur = cur.parentElement;
      }
      const isDark = document.documentElement.classList.contains("dark");
      let acc: RGBA = isDark ? [7, 13, 26, 1] : [248, 250, 252, 1];
      for (let i = layers.length - 1; i >= 0; i -= 1) {
        acc = composite(layers[i], acc);
      }
      return acc;
    }

    const violations: ContrastViolation[] = [];
    let checkedCount = 0;
    let minRatio = 21;

    const candidates = document.querySelectorAll(
      "h1, h2, h3, h4, p, a, button, label, span, li, td, th, input, select, textarea",
    );

    for (const el of Array.from(candidates)) {
      if (el.getAttribute("aria-hidden") === "true") continue;
      if (el.closest("[aria-hidden='true']")) continue;
      const style = window.getComputedStyle(el);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        Number(style.opacity) === 0
      ) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;

      // Only inspect elements that directly own visible text nodes (avoid double-counting containers)
      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent?.trim() ?? "")
        .join(" ")
        .trim();

      const isInput =
        el.tagName === "INPUT" ||
        el.tagName === "TEXTAREA" ||
        el.tagName === "SELECT";
      if (!directText && !isInput) continue;

      const fg = parseColor(style.color);
      if (!fg) continue;
      const bg = resolveEffectiveBackground(el);
      const ratio = contrastRatio(fg, bg);
      const fontSize = parseFloat(style.fontSize) || 16;
      const fontWeight = parseInt(style.fontWeight, 10) || 400;
      const isLargeText =
        fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
      const required = isLargeText ? 3.0 : 4.5;

      checkedCount += 1;
      if (ratio < minRatio) minRatio = ratio;

      if (ratio < required - 0.05) {
        violations.push({
          tag: el.tagName.toLowerCase(),
          text: (directText || el.getAttribute("aria-label") || el.tagName).slice(
            0,
            60,
          ),
          fg: style.color,
          bg: `rgb(${Math.round(bg[0])}, ${Math.round(bg[1])}, ${Math.round(bg[2])})`,
          ratio: Number(ratio.toFixed(2)),
          required,
          fontSize: Number(fontSize.toFixed(1)),
        });
      }
    }

    return {
      checkedCount,
      minRatio: Number(minRatio.toFixed(2)),
      violations,
    };
  });
}

test.describe("Dark Mode, Light Mode & WCAG 2.2 AA Contrast Verification", () => {
  test("verifies WCAG 2.2 AA contrast across core routes in both Light and Dark Mode (Desktop & Mobile)", async ({
    page,
  }) => {
    const screenshotDir = process.env.PLAYWRIGHT_SCREENSHOT_DIR;
    if (screenshotDir) {
      fs.mkdirSync(screenshotDir, { recursive: true });
    }

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    for (const route of ROUTES_TO_AUDIT) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(route.path, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle").catch(() => undefined);

      for (const mode of ["light", "dark"] as const) {
        await setTheme(page, mode);
        const audit = await auditPageContrast(page);
        expect(
          audit.checkedCount,
          `${route.path} (${mode}) must render visible text`,
        ).toBeGreaterThan(0);
        expect(
          audit.violations,
          `WCAG 2.2 AA contrast violations on ${route.path} (${mode} desktop): ${JSON.stringify(audit.violations)}`,
        ).toEqual([]);

        if (screenshotDir && ["home", "login-student", "offline"].includes(route.name)) {
          await page.screenshot({
            path: path.join(screenshotDir, `${route.name}-${mode}-desktop.png`),
            fullPage: false,
          });
        }
      }
    }

    // Mobile viewport check on homepage & offline page in Dark Mode
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of [
      { path: "/", name: "home" },
      { path: "/offline", name: "offline" },
  { path: "/privacy", name: "privacy" },
  { path: "/terms", name: "terms" },
  { path: "/delete-account", name: "delete-account" },
    ]) {
      await page.goto(route.path, { waitUntil: "domcontentloaded" });
      await setTheme(page, "dark");
      const mobileAudit = await auditPageContrast(page);
      expect(
        mobileAudit.violations,
        `Mobile Dark Mode contrast violations on ${route.path}: ${JSON.stringify(mobileAudit.violations)}`,
      ).toEqual([]);
      if (screenshotDir) {
        await page.screenshot({
          path: path.join(screenshotDir, `${route.name}-dark-mobile.png`),
          fullPage: false,
        });
      }
    }

    expect(pageErrors, `Uncaught page errors: ${pageErrors.join("; ")}`).toEqual(
      [],
    );
  });

  test("persists Dark Mode across full reload with zero pre-hydration flash and preserves Hero TEACHER LOGIN CTA contrast", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });

    // Click the visible theme toggle button
    const toggleBtn = page.getByRole("button", { name: /Switch to dark theme/i });
    await toggleBtn.click();
    await expect(page.locator("html")).toHaveClass(/dark/);

    // Verify TEACHER LOGIN CTA button stays high-contrast white on dark navy card
    const teacherCta = page.getByRole("link", {
      name: "TEACHER LOGIN",
      exact: true,
    });
    const ctaColors = await teacherCta.evaluate((el) => {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      const toRgb = (css: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        return [r, g, b];
      };
      const st = window.getComputedStyle(el);
      return { bg: toRgb(st.backgroundColor), color: toRgb(st.color) };
    });
    expect(ctaColors.bg).toEqual([255, 255, 255]);
    expect(ctaColors.color[0]).toBeLessThan(30);
    expect(ctaColors.color[1]).toBeLessThan(30);
    expect(ctaColors.color[2]).toBeLessThan(45);

    // Reload and verify dark class is restored synchronously by THEME_INIT_SCRIPT
    await page.reload({ waitUntil: "domcontentloaded" });
    const isDarkAfterReload = await page.evaluate(() => ({
      hasDarkClass: document.documentElement.classList.contains("dark"),
      stored: window.localStorage.getItem("tf-theme"),
      colorScheme: document.documentElement.style.colorScheme,
    }));
    expect(isDarkAfterReload).toEqual({
      hasDarkClass: true,
      stored: "dark",
      colorScheme: "dark",
    });

    // Navigate to /offline and verify Dark Mode stays active across navigation
    await page.goto("/offline", { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveClass(/dark/);
  });
});

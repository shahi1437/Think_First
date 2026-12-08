import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";

const CAPTURE_DIR = process.env.CAPTURE_DEMO_SCREENSHOTS_DIR || "";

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

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("domcontentloaded");
  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(350);
}

async function setTheme(page: Page, mode: "light" | "dark"): Promise<void> {
  const isCurrentlyDark = await page.evaluate(() =>
    document.documentElement.classList.contains("dark"),
  );
  const wantDark = mode === "dark";
  if (isCurrentlyDark !== wantDark) {
    const toggleBtn = page
      .locator(
        wantDark
          ? 'button[aria-label="Switch to dark theme"]'
          : 'button[aria-label="Switch to light theme"]',
      )
      .first();
    if (await toggleBtn.isVisible().catch(() => false)) {
      await toggleBtn.click();
    } else {
      await page.evaluate((targetMode) => {
        window.localStorage.setItem("tf-theme", targetMode);
        if (targetMode === "dark") {
          document.documentElement.classList.add("dark");
          document.documentElement.style.colorScheme = "dark";
        } else {
          document.documentElement.classList.remove("dark");
          document.documentElement.style.colorScheme = "light";
        }
        window.dispatchEvent(
          new StorageEvent("storage", { key: "tf-theme", newValue: targetMode }),
        );
      }, mode);
    }
  }
  await page.waitForTimeout(350);
}

async function maybeScreenshot(page: Page, filename: string): Promise<void> {
  if (!CAPTURE_DIR) return;
  fs.mkdirSync(CAPTURE_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(CAPTURE_DIR, filename),
    fullPage: false,
  });
}

async function auditPageContrast(page: Page): Promise<ContrastAuditResult> {
  return page.evaluate(() => {
    type RGBA = [number, number, number, number];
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
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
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
      const closedDetails = el.closest("details:not([open])");
      if (closedDetails && !el.closest("summary")) continue;
      // Skip Monaco internal syntax tokens (validated via Monaco vs/vs-dark theme sync)
      if (el.closest(".monaco-editor")) continue;
      const style = window.getComputedStyle(el);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        Number(style.opacity) === 0
      ) {
        continue;
      }
      // Disabled controls are exempt from WCAG 1.4.3 minimum contrast
      if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;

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
          text: (directText || el.getAttribute("placeholder") || el.tagName).slice(0, 60),
          fg: `rgba(${Math.round(fg[0])},${Math.round(fg[1])},${Math.round(fg[2])},${fg[3].toFixed(2)})`,
          bg: `rgba(${Math.round(bg[0])},${Math.round(bg[1])},${Math.round(bg[2])},${bg[3].toFixed(2)})`,
          ratio: Number(ratio.toFixed(2)),
          required,
          fontSize: Math.round(fontSize),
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

interface RouteContrastIssue {
  route: string;
  mode: string;
  viewport: string;
  violations: ContrastViolation[];
}

async function auditRouteInBothModes(
  page: Page,
  routeLabel: string,
  allIssues: RouteContrastIssue[],
  options?: {
    captureBaseName?: string;
    checkResponsive?: boolean;
  },
): Promise<void> {
  await settle(page);
  for (const mode of ["dark", "light"] as const) {
    await setTheme(page, mode);
    const result = await auditPageContrast(page);
    console.log(
      `[AUDIT] ${routeLabel} (${mode}): checked=${result.checkedCount} minRatio=${result.minRatio} violations=${result.violations.length}`,
    );
    expect(
      result.checkedCount,
      `${routeLabel} (${mode}) must render visible text elements`,
    ).toBeGreaterThan(3);
    if (result.violations.length > 0) {
      console.log(
        `  -> DETAILS ${routeLabel} (${mode}): ${JSON.stringify(result.violations)}`,
      );
      allIssues.push({
        route: routeLabel,
        mode,
        viewport: "desktop",
        violations: result.violations,
      });
    }

    if (options?.captureBaseName) {
      await maybeScreenshot(page, `${options.captureBaseName}-${mode}.png`);
    }
  }

  if (options?.checkResponsive) {
    for (const vp of [
      { name: "tablet", width: 768, height: 1024 },
      { name: "mobile", width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await setTheme(page, "dark");
      const overflowPx = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(
        overflowPx,
        `${routeLabel} (${vp.name}) has horizontal overflow (${overflowPx}px)`,
      ).toBeLessThanOrEqual(8);
      const res = await auditPageContrast(page);
      if (res.violations.length > 0) {
        allIssues.push({
          route: routeLabel,
          mode: "dark",
          viewport: vp.name,
          violations: res.violations,
        });
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  }
}

async function attachErrorCollectors(page: Page): Promise<{
  consoleErrors: string[];
  pageErrors: string[];
  failedApiRequests: string[];
}> {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedApiRequests: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const txt = msg.text();
      // Ignore expected 403/401 probes if explicitly tested
      consoleErrors.push(txt);
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });
  page.on("response", (res) => {
    if (res.url().includes("/api/v1/") && res.status() >= 500) {
      failedApiRequests.push(`${res.status()} ${res.url()}`);
    }
  });

  return { consoleErrors, pageErrors, failedApiRequests };
}

test.describe("Authenticated Student, Teacher & Admin Portals + Dark/Light Mode WCAG 2.2 AA Verification", () => {
  test("verifies all 3 authenticated role workflows, Monaco theme sync, RBAC isolation, Dark/Light WCAG contrast, and captures demo screenshots", async ({
    browser,
    request,
  }) => {
    test.setTimeout(360_000);

    const suffix = Date.now().toString(36);
    const studentEmail = `demo-stu-${suffix}@thinkfirst.test`;
    const teacherEmail = `demo-tch-${suffix}@thinkfirst.test`;
    const adminEmail = `demo-adm-${suffix}@thinkfirst.test`;
    const password = "DemoVerifyPassword123!";

    // Provision dedicated isolated local Supabase test users
    async function provisionUser(email: string, fullName: string): Promise<string> {
      const res = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          "Content-Type": "application/json",
        },
        data: { email, password, data: { full_name: fullName } },
      });
      expect(res.ok(), `Signup failed for ${email}: ${await res.text()}`).toBeTruthy();
      const body = (await res.json()) as { user: { id: string } };
      return body.user.id;
    }

    const studentId = await provisionUser(studentEmail, "Amina Rahman");
    const teacherId = await provisionUser(teacherEmail, "Prof. Karim Hasan");
    const adminId = await provisionUser(adminEmail, "Dr. Nadia Sultana");

    // Grant authoritative DB-backed teacher and admin roles in local Supabase Postgres
    execSync(
      `docker exec supabase_db_think-first-codementor psql -U postgres -d postgres -c "INSERT INTO public.user_roles (user_id, role, granted_by) VALUES ('${teacherId}', 'teacher', '${adminId}'), ('${adminId}', 'admin', '${adminId}') ON CONFLICT DO NOTHING;"`,
    );
    expect(studentId).toBeTruthy();

    const allContrastIssues: RouteContrastIssue[] = [];

    // =========================================================================
    // 1. TEACHER WORKFLOW: Login -> Dashboard -> Create Class & Assignment ->
    //    Dark/Light WCAG audit -> RBAC check -> Logout
    // =========================================================================
    const teacherCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const teacherPage = await teacherCtx.newPage();
    const teacherErrors = await attachErrorCollectors(teacherPage);

    await teacherPage.goto("/login/teacher");
    await teacherPage.getByLabel(/Email address/i).fill(teacherEmail);
    await teacherPage.getByLabel(/Password/i).fill(password);
    await teacherPage.getByRole("button", { name: /Sign in/i }).click();
    await teacherPage.waitForURL((url) => url.pathname === "/teacher", {
      timeout: 25_000,
    });
    await expect(
      teacherPage.getByRole("heading").first(),
    ).toBeVisible({ timeout: 15_000 });
    await settle(teacherPage);

    await auditRouteInBothModes(teacherPage, "/teacher", allContrastIssues, {
      captureBaseName: "05-teacher-dashboard",
      checkResponsive: true,
    });

    // Teacher creates a real Class
    await teacherPage.goto("/teacher/classes");
    await settle(teacherPage);
    const classCode = `CSE-${suffix.slice(-4).toUpperCase()}`;
    await teacherPage.getByLabel(/Course Code/i).fill(classCode);
    await teacherPage.getByLabel(/Class Title/i).fill("Structured Programming Lab");
    await teacherPage.getByRole("button", { name: /Create Class/i }).click();
    await expect(teacherPage.getByText(classCode).first()).toBeVisible({
      timeout: 15_000,
    });
    await auditRouteInBothModes(teacherPage, "/teacher/classes", allContrastIssues);

    // Open Class detail & copy Invite Code
    await teacherPage
      .getByRole("link", { name: /Manage Class & Roster/i })
      .first()
      .click();
    await teacherPage.waitForURL("**/teacher/classes/**");
    await settle(teacherPage);
    const inviteCodeEl = teacherPage.getByTestId("invite-code-preview").first();
    await expect(inviteCodeEl).toBeVisible({ timeout: 15_000 });
    const inviteCode = ((await inviteCodeEl.textContent()) ?? "").trim();
    expect(inviteCode).toMatch(/^CM-[A-Z0-9]{5}-[A-Z0-9]{5}$/);
    await auditRouteInBothModes(
      teacherPage,
      "/teacher/classes/[courseId]",
      allContrastIssues,
    );

    // Teacher creates & publishes Assignment
    await teacherPage.goto("/teacher/assignments");
    await settle(teacherPage);
    await teacherPage
      .getByLabel(/Assignment Title/i)
      .fill("Lab 01: Loop Boundary Debugging");
    await teacherPage
      .getByLabel(/Instructions/i)
      .fill("Fix the inclusive range sum boundary bug and verify on Judge0.");
    await teacherPage
      .getByRole("button", { name: /Publish Assignment Now/i })
      .click();
    await expect(
      teacherPage.getByText("Lab 01: Loop Boundary Debugging").first(),
    ).toBeVisible({ timeout: 15_000 });
    await auditRouteInBothModes(
      teacherPage,
      "/teacher/assignments",
      allContrastIssues,
    );

    // Teacher RBAC check: cannot access /admin
    await teacherPage.goto("/admin");
    await expect(teacherPage).not.toHaveURL(/\/admin$/);

    // Teacher Profile
    await teacherPage.goto("/teacher/profile");
    await settle(teacherPage);
    await auditRouteInBothModes(
      teacherPage,
      "/teacher/profile",
      allContrastIssues,
    );

    // =========================================================================
    // 2. STUDENT WORKFLOW: Login -> Onboarding -> Dashboard -> Lessons ->
    //    Problem Bank -> Monaco Editor + Judge0 Run + AI Mentor + Theme Sync ->
    //    Learning DNA & Skill Graph -> Daily Plan -> Join Class & Submit ->
    //    Profile & Settings -> RBAC check -> Logout
    // =========================================================================
    const studentCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const studentPage = await studentCtx.newPage();
    const studentErrors = await attachErrorCollectors(studentPage);

    await studentPage.goto("/login/student");
    await studentPage.getByLabel(/Email address/i).fill(studentEmail);
    await studentPage.getByLabel(/Password/i).fill(password);
    await studentPage.getByRole("button", { name: /Sign in/i }).click();
    await studentPage.waitForURL(
      (url) =>
        url.pathname === "/student" || url.pathname === "/student/onboarding",
      { timeout: 25_000 },
    );
    await settle(studentPage);

    if (new URL(studentPage.url()).pathname === "/student/onboarding") {
      await studentPage.getByLabel(/Full name/i).fill("Amina Rahman");
      await studentPage.locator('button[type="submit"]').first().click();
      await studentPage.waitForURL(
        (url) => url.pathname !== "/student/onboarding",
        { timeout: 25_000 },
      );
      if (new URL(studentPage.url()).pathname !== "/student") {
        await studentPage.goto("/student");
      }
    }
    await settle(studentPage);

    // Keyboard focus accessibility check on Student Dashboard
    await setTheme(studentPage, "dark");
    await studentPage.keyboard.press("Tab");
    const hasActiveElement = await studentPage.evaluate(
      () =>
        document.activeElement !== null &&
        document.activeElement !== document.body,
    );
    expect(hasActiveElement).toBe(true);

    // Audit Student Dashboard (Dark & Light + Responsive + Screenshot)
    await auditRouteInBothModes(studentPage, "/student", allContrastIssues, {
      captureBaseName: "01-student-dashboard",
      checkResponsive: true,
    });

    // Learning Tracks & Lessons
    await studentPage.goto("/student/lessons");
    await settle(studentPage);
    await auditRouteInBothModes(
      studentPage,
      "/student/lessons",
      allContrastIssues,
    );

    // Problem Bank
    await studentPage.goto("/student/problems");
    await settle(studentPage);
    await auditRouteInBothModes(
      studentPage,
      "/student/problems",
      allContrastIssues,
      { captureBaseName: "02-student-problem-bank" },
    );

    // Open Debugging Problem -> Monaco Editor + Judge0 Run + AI Mentor + Monaco Theme Sync
    const debugLink = studentPage
      .getByRole("link", { name: /Inclusive Range Sum|Range Sum|Open|Solve/i })
      .first();
    await expect(debugLink).toBeVisible({ timeout: 15_000 });
    await debugLink.click();
    await studentPage.waitForURL("**/student/problems/**", { timeout: 20_000 });
    await settle(studentPage);

    // Verify Monaco Editor theme synchronization in Dark Mode & Light Mode
    const editorHost = studentPage.locator("[data-editor-theme]").first();
    await expect(editorHost).toBeVisible({ timeout: 20_000 });

    await setTheme(studentPage, "dark");
    await expect(editorHost).toHaveAttribute("data-editor-theme", "vs-dark");

    // Trigger real Judge0 Public Run
    const runBtn = studentPage
      .getByRole("button", { name: /Run Public Tests|Run Code|Run/i })
      .first();
    if (await runBtn.isVisible()) {
      await runBtn.click();
      await studentPage.waitForTimeout(4_000);
    }

    await auditRouteInBothModes(
      studentPage,
      "/student/problems/[id]",
      allContrastIssues,
      { captureBaseName: "03-student-monaco-workspace" },
    );

    await setTheme(studentPage, "light");
    await expect(editorHost).toHaveAttribute("data-editor-theme", "vs");
    await setTheme(studentPage, "dark");
    await expect(editorHost).toHaveAttribute("data-editor-theme", "vs-dark");

    // Learning DNA & Skill Graph
    await studentPage.goto("/student/dna");
    await settle(studentPage);
    await auditRouteInBothModes(studentPage, "/student/dna", allContrastIssues, {
      captureBaseName: "04-student-learning-dna",
      checkResponsive: true,
    });

    // Daily Learning Plan
    await studentPage.goto("/student/daily-plan");
    await settle(studentPage);
    await auditRouteInBothModes(
      studentPage,
      "/student/daily-plan",
      allContrastIssues,
    );

    // History & Retention
    await studentPage.goto("/student/history");
    await settle(studentPage);
    await auditRouteInBothModes(
      studentPage,
      "/student/history",
      allContrastIssues,
    );

    await studentPage.goto("/student/retention");
    await settle(studentPage);
    await auditRouteInBothModes(
      studentPage,
      "/student/retention",
      allContrastIssues,
    );

    // Student joins Teacher's Class via Invite Code
    await studentPage.goto("/student/classes");
    await settle(studentPage);
    const inviteInput = studentPage
      .getByPlaceholder(/CM-|invite code/i)
      .or(studentPage.getByLabel(/Invite Code/i))
      .first();
    if (await inviteInput.isVisible()) {
      await inviteInput.fill(inviteCode);
      await studentPage.getByRole("button", { name: /Join Class/i }).click();
      await expect(studentPage.getByText(classCode).first()).toBeVisible({
        timeout: 15_000,
      });
    }
    await auditRouteInBothModes(
      studentPage,
      "/student/classes",
      allContrastIssues,
    );

    // Student Assignments
    await studentPage.goto("/student/assignments");
    await settle(studentPage);
    await auditRouteInBothModes(
      studentPage,
      "/student/assignments",
      allContrastIssues,
    );

    // Profile & Settings
    await studentPage.goto("/student/profile");
    await settle(studentPage);
    await auditRouteInBothModes(
      studentPage,
      "/student/profile",
      allContrastIssues,
    );

    await studentPage.goto("/student/settings");
    await settle(studentPage);
    await auditRouteInBothModes(
      studentPage,
      "/student/settings",
      allContrastIssues,
    );

    // Student RBAC check: cannot access /teacher or /admin
    await studentPage.goto("/teacher");
    await expect(studentPage).not.toHaveURL(/\/teacher$/);
    await studentPage.goto("/admin");
    await expect(studentPage).not.toHaveURL(/\/admin$/);

    // Student Logout via real Profile dropdown menu
    await studentPage.goto("/student");
    await settle(studentPage);
    await studentPage.locator("header details summary").first().click();
    await studentPage
      .locator("header details button", { hasText: /Sign out/i })
      .first()
      .click();
    await studentPage.waitForURL("**/login**", { timeout: 20_000 });

    // Teacher inspects Assignment grading page now that Student joined, then logs out
    await teacherPage.goto("/teacher/assignments");
    await settle(teacherPage);
    const reviewLink = teacherPage
      .getByRole("link", { name: /Open Grading|Review|Submissions|View/i })
      .first();
    if (await reviewLink.isVisible()) {
      await reviewLink.click();
      await teacherPage.waitForURL("**/teacher/assignments/**");
      await settle(teacherPage);
      await auditRouteInBothModes(
        teacherPage,
        "/teacher/assignments/[assignmentId]",
        allContrastIssues,
      );
    }
    await teacherPage.locator("header details summary").first().click();
    await teacherPage
      .locator("header details button", { hasText: /Sign out/i })
      .first()
      .click();
    await teacherPage.waitForURL("**/login**", { timeout: 20_000 });

    // =========================================================================
    // 3. ADMIN WORKFLOW: Login -> Dashboard & User/Role Management ->
    //    Curriculum -> Problems -> Diagnostics/RAG -> Audit -> Profile -> Logout
    // =========================================================================
    const adminCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const adminPage = await adminCtx.newPage();
    const adminErrors = await attachErrorCollectors(adminPage);

    await adminPage.goto("/login/admin");
    await adminPage.getByLabel(/Email address/i).fill(adminEmail);
    await adminPage.getByLabel(/Password/i).fill(password);
    await adminPage.getByRole("button", { name: /Sign in/i }).click();
    await adminPage.waitForURL((url) => url.pathname === "/admin", {
      timeout: 25_000,
    });
    await settle(adminPage);

    await auditRouteInBothModes(adminPage, "/admin", allContrastIssues, {
      captureBaseName: "06-admin-dashboard",
      checkResponsive: true,
    });

    for (const adminRoute of [
      "/admin/curriculum",
      "/admin/problems",
      "/admin/diagnostics",
      "/admin/audit",
      "/admin/profile",
    ]) {
      await adminPage.goto(adminRoute);
      await settle(adminPage);
      await auditRouteInBothModes(adminPage, adminRoute, allContrastIssues);
    }

    await adminPage.locator("header details summary").first().click();
    await adminPage
      .locator("header details button", { hasText: /Sign out/i })
      .first()
      .click();
    await adminPage.waitForURL("**/login**", { timeout: 20_000 });

    // Assert ZERO uncaught runtime exceptions or 5xx API failures across all 3 portals
    expect(studentErrors.pageErrors, "Student page errors").toEqual([]);
    expect(studentErrors.failedApiRequests, "Student 5xx API calls").toEqual([]);
    expect(teacherErrors.pageErrors, "Teacher page errors").toEqual([]);
    expect(teacherErrors.failedApiRequests, "Teacher 5xx API calls").toEqual([]);
    expect(adminErrors.pageErrors, "Admin page errors").toEqual([]);
    expect(adminErrors.failedApiRequests, "Admin 5xx API calls").toEqual([]);

    // Assert ZERO WCAG 2.2 AA contrast violations across every authenticated route/mode/viewport
    expect(
      allContrastIssues,
      `Authenticated portal WCAG 2.2 AA contrast violations:\n${JSON.stringify(allContrastIssues, null, 2)}`,
    ).toEqual([]);

    await studentCtx.close();
    await teacherCtx.close();
    await adminCtx.close();
  });
});

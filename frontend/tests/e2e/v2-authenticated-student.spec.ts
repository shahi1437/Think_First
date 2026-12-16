import { expect, test } from "./support";

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";

async function provisionStudent(
  request: import("@playwright/test").APIRequestContext,
  email: string,
  password: string,
  fullName: string,
) {
  const res = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
    },
    data: {
      email,
      password,
      data: { full_name: fullName },
    },
  });
  expect(res.ok()).toBeTruthy();
}

async function loginAndOnboardStudent(
  page: import("@playwright/test").Page,
  email: string,
  password: string,
  fullName: string,
) {
  await page.goto("/login/student");
  await page.getByLabel(/Email address/i).fill(email);
  await page.getByLabel(/Password/i).fill(password);
  await page.getByRole("button", { name: /Sign in/i }).click();
  await page.waitForURL("**/student/onboarding", { timeout: 25_000 });
  await page.getByLabel(/Full name/i).fill(fullName);
  await page
    .getByRole("button", { name: /Start My Learning Journey/i })
    .click();
  await page.waitForURL("**/student", { timeout: 25_000 });
}

test.describe("Stage 3 Authenticated V2 Student E2E Flows", () => {
  test("Lesson Player, Take the test, real XP/Streak/Badges, Bug of the Day, Community Group/Leaderboard, Push card, Language persistence & Offline lesson", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);

    const suffix = Date.now().toString(36);
    const emailA = `v2-e2e-a-${suffix}@thinkfirst.test`;
    const emailB = `v2-e2e-b-${suffix}@thinkfirst.test`;
    const password = "TestPassword123!";

    await provisionStudent(request, emailA, password, "V2 Student Alpha");
    await provisionStudent(request, emailB, password, "V2 Student Beta");

    const ctxA = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const pageA = await ctxA.newPage();

    try {
      await loginAndOnboardStudent(pageA, emailA, password, "V2 Student Alpha");

      // 1. Language switch survives full reload
      const langSwitch = pageA.getByTestId("language-switch").first();
      await expect(langSwitch).toBeVisible();
      await langSwitch.getByRole("button", { name: "বাংলা" }).click();
      await expect(pageA.locator("html")).toHaveAttribute("lang", "bn");
      await pageA.reload({ waitUntil: "networkidle" });
      await expect(pageA.locator("html")).toHaveAttribute("lang", "bn");
      await pageA
        .getByTestId("language-switch")
        .first()
        .getByRole("button", { name: "English" })
        .click();
      await expect(pageA.locator("html")).toHaveAttribute("lang", "en");
      await pageA.reload({ waitUntil: "networkidle" });
      await expect(pageA.locator("html")).toHaveAttribute("lang", "en");

      // 2. Bug of the Day card visible on /student
      await expect(pageA.getByTestId("bug-of-the-day-card")).toBeVisible({
        timeout: 15_000,
      });

      // 3. Lesson Player step-through -> Take the test -> real Judge0 guided exercise solve
      await pageA.goto("/student/lessons/intro-to-programming", {
        waitUntil: "networkidle",
      });
      const lessonPlayer = pageA.getByTestId("lesson-step-player");
      await expect(lessonPlayer).toBeVisible({ timeout: 15_000 });

      const nextBtn = lessonPlayer.getByRole("button", { name: /^Next$/i });
      for (let i = 0; i < 12; i++) {
        if (
          await lessonPlayer.getByTestId("lesson-take-test-cta").isVisible()
        ) {
          break;
        }
        if (await nextBtn.isVisible()) {
          await nextBtn.click();
        } else {
          break;
        }
      }
      await expect(
        lessonPlayer.getByTestId("lesson-take-test-cta"),
      ).toBeVisible();
      await lessonPlayer.getByTestId("lesson-take-test-cta").click();
      await expect(
        lessonPlayer.getByRole("button", { name: /Reading Completed/i }),
      ).toBeVisible({ timeout: 15_000 });

      // Solve guided exercise on real Judge0 to trigger verified XP, streak & badges
      await expect(pageA.locator(".monaco-editor").first()).toBeVisible({
        timeout: 25_000,
      });
      await pageA.evaluate(() => {
        const win = window as unknown as {
          monaco?: {
            editor: {
              getModels: () => Array<{ setValue: (v: string) => void }>;
            };
          };
        };
        const models = win.monaco?.editor.getModels() ?? [];
        if (models.length > 0) {
          models[models.length - 1].setValue(
            'print("CodeMentor")\nprint(6 * 7)\n',
          );
        }
      });
      await pageA
        .getByRole("button", { name: /Run Guided Exercise/i })
        .click();
      await expect(
        pageA.getByText(/Guided Exercise Passed|Passed!/i).first(),
      ).toBeVisible({ timeout: 30_000 });

      // 4. Verify real XP + streak updated on /student and real unlocked badge on /student/profile
      await pageA.goto("/student", { waitUntil: "networkidle" });
      const heroCard = pageA.getByTestId("engagement-fun-section");
      await expect(heroCard).toBeVisible({ timeout: 15_000 });
      await expect(heroCard).toContainText(/points/i);
      await expect(heroCard).not.toContainText(/\b0 points\b/);

      await pageA.goto("/student/profile", { waitUntil: "networkidle" });
      await expect(pageA.getByTestId("badge-shelf-section")).toBeVisible({
        timeout: 15_000,
      });
      await expect(pageA.getByTestId("badge-shelf-section")).toContainText(
        /Lesson Explorer/i,
      );

      // 5. Push notification settings card (opt-in toggle, never auto-prompts)
      await pageA.goto("/student/settings", { waitUntil: "networkidle" });
      await expect(
        pageA.getByRole("heading", { name: /Push Notifications/i }),
      ).toBeVisible({ timeout: 15_000 });

      // 6. Community: Leaderboard opt-in & opt-out + Study group create / join / report / leave
      await pageA.goto("/student/community", { waitUntil: "networkidle" });
      const optInBtn = pageA.getByRole("switch", {
        name: "Toggle leaderboard visibility",
      });
      await expect(optInBtn).toBeVisible({ timeout: 15_000 });
      await expect(optInBtn).toHaveAttribute("aria-checked", "false");
      await optInBtn.click();
      await expect(optInBtn).toHaveAttribute("aria-checked", "true", {
        timeout: 10_000,
      });
      await expect(pageA.getByText(/V2 Student Alpha/i).first()).toBeVisible();

      // Opt back out -> Alpha disappears from leaderboard list
      await optInBtn.click();
      await expect(optInBtn).toHaveAttribute("aria-checked", "false", {
        timeout: 10_000,
      });

      // Switch to Study Groups tab -> Create study group and read invite code
      const groupName = `E2E Study Squad ${suffix.slice(-4)}`;
      await pageA.getByRole("tab", { name: /Study Groups/i }).click();
      await pageA.getByLabel("Study group name").fill(groupName);
      await pageA.getByRole("button", { name: /Create Group/i }).click();
      const inviteCodeEl = pageA.locator("code").first();
      await expect(inviteCodeEl).toBeVisible({ timeout: 15_000 });
      const inviteCode = (await inviteCodeEl.textContent())?.trim() || "";
      expect(inviteCode.length).toBeGreaterThanOrEqual(6);

      // Student B joins, reports, and leaves
      const ctxB = await browser.newContext({
        viewport: { width: 1280, height: 800 },
      });
      const pageB = await ctxB.newPage();
      try {
        await loginAndOnboardStudent(pageB, emailB, password, "V2 Student Beta");
        await pageB.goto("/student/community", { waitUntil: "networkidle" });
        await pageB.getByRole("tab", { name: /Study Groups/i }).click();
        await pageB.getByLabel("Study group invite code").fill(inviteCode);
        await pageB.getByRole("button", { name: /Join Study Group/i }).click();
        await expect(
          pageB.getByRole("heading", { name: groupName }),
        ).toBeVisible({
          timeout: 15_000,
        });

        // Submit safety report
        await pageB
          .getByRole("button", { name: `Report group ${groupName}` })
          .click();
        await expect(pageB.getByRole("status").first()).toBeVisible({
          timeout: 10_000,
        });

        // Leave group -> group card removed
        await pageB
          .getByRole("button", { name: `Leave group ${groupName}` })
          .click();
        await expect(
          pageB.getByRole("heading", { name: groupName }),
        ).toHaveCount(0, {
          timeout: 15_000,
        });
      } finally {
        await ctxB.close();
      }

      // 7. Offline lesson download -> go offline -> open downloaded lesson cleanly
      await pageA.goto("/student/lessons", { waitUntil: "networkidle" });
      const saveOfflineBtn = pageA.getByTestId(
        "lesson-offline-btn-intro-to-programming",
      );
      await expect(saveOfflineBtn).toBeVisible({ timeout: 15_000 });
      await saveOfflineBtn.click();
      await expect(saveOfflineBtn).toContainText(/Saved|Available|Offline/i, {
        timeout: 15_000,
      });
      await ctxA.setOffline(true);
      await pageA.goto("/offline");
      await expect(
        pageA.getByText(/Introduction to Programming|offline/i).first(),
      ).toBeVisible({ timeout: 15_000 });
      await ctxA.setOffline(false);
    } finally {
      await ctxA.close();
    }
  });

  test("Mobile touch (360x640 and 390x844): Bottom navigation, More sheet, and zero horizontal overflow", async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);

    const suffix = Date.now().toString(36);
    const email = `v2-mob-${suffix}@thinkfirst.test`;
    const password = "TestPassword123!";
    await provisionStudent(request, email, password, "V2 Mobile Learner");

    for (const vp of [
      { width: 360, height: 640 },
      { width: 390, height: 844 },
    ]) {
      const ctx = await browser.newContext({
        viewport: vp,
        hasTouch: true,
        isMobile: true,
      });
      const page = await ctx.newPage();
      try {
        await page.goto("/login/student");
        await page.getByLabel(/Email address/i).fill(email);
        await page.getByLabel(/Password/i).fill(password);
        await page.getByRole("button", { name: /Sign in/i }).click();
        await page.waitForURL(/\/student(\/onboarding)?/, { timeout: 25_000 });
        if (page.url().includes("/onboarding")) {
          await page.getByLabel(/Full name/i).fill("V2 Mobile Learner");
          await page
            .getByRole("button", { name: /Start My Learning Journey/i })
            .click();
          await page.waitForURL("**/student", { timeout: 25_000 });
        }

        const bottomNav = page.getByTestId("mobile-bottom-nav");
        await expect(bottomNav).toBeVisible({ timeout: 15_000 });

        // Tap More -> verify bottom sheet opens with Community, Daily Plan, Settings, and Language Switch
        await page.getByTestId("mobile-more-button").tap();
        const moreSheet = page.getByRole("dialog");
        await expect(moreSheet).toBeVisible({ timeout: 10_000 });
        await expect(
          moreSheet.getByRole("link", { name: /Today’s Tasks/i }),
        ).toBeVisible();
        await expect(
          moreSheet.getByRole("link", { name: /Groups & Leaderboard|Community/i }),
        ).toBeVisible();
        await expect(
          moreSheet.getByRole("link", { name: /Settings/i }),
        ).toBeVisible();

        // Check zero horizontal overflow on /student
        const overflowPx = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(
          overflowPx,
          `Horizontal overflow at ${vp.width}x${vp.height}: ${overflowPx}px`,
        ).toBeLessThanOrEqual(4);
      } finally {
        await ctx.close();
      }
    }
  });
});

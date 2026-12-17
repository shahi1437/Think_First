import { expect, test, type Page } from "./support";

// Runs in WebKit, the engine that every browser on an iPhone uses.
const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";

async function expectFits(page: Page): Promise<void> {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(extra, `${page.url()} is wider than the screen`).toBeLessThanOrEqual(1);
}

test("a learner can use Think First on an iPhone", async ({ page, request }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await test.step("the install button explains Add to Home Screen", async () => {
    await page.goto("/");
    await expectFits(page);
    await page.getByTestId("install-app-btn-hero").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Add to Home Screen");
    const box = await dialog.boundingBox();
    const screen = page.viewportSize();
    expect(box && screen && box.y >= 0).toBe(true);
    expect(box!.y + box!.height).toBeLessThanOrEqual(screen!.height);
    await dialog.getByRole("button", { name: "Got it" }).click();
  });

  await test.step("the Home Screen app has a start picture for this phone", async () => {
    const links = await page
      .locator('link[rel="apple-touch-startup-image"]')
      .evaluateAll((all) =>
        all.map((link) => ({
          href: (link as HTMLLinkElement).href,
          media: (link as HTMLLinkElement).media,
        })),
      );
    expect(links.length).toBeGreaterThan(10);
    for (const { href } of links) {
      expect((await request.get(href)).status(), href).toBe(200);
    }
  });

  const email = `iphone-${Date.now().toString(36)}@thinkfirst.test`;
  const password = "TestPassword123!";
  const created = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
      "Content-Type": "application/json",
    },
    data: { email, password, data: { full_name: "iPhone Learner" } },
  });
  expect(created.ok()).toBeTruthy();

  await test.step("sign in and start", async () => {
    await page.goto("/login/student");
    await page.getByLabel(/Email address/i).fill(email);
    await page.getByLabel(/Password/i).fill(password);
    await page.getByRole("button", { name: /Sign in/i }).click();
    await page.waitForURL("**/student/onboarding", { timeout: 25_000 });
    await page.getByLabel(/Full name/i).fill("iPhone Learner");
    await page
      .getByRole("button", { name: /Start My Learning Journey/i })
      .click();
    await page.waitForURL("**/student", { timeout: 25_000 });
  });

  await test.step("the app icon opens the learner's own home", async () => {
    await page.goto("/login?source=pwa");
    await page.waitForURL("**/student", { timeout: 25_000 });
  });

  await test.step("every main page fits the screen", async () => {
    for (const path of [
      "/student",
      "/student/lessons",
      "/student/daily-plan",
      "/student/problems",
      "/student/community",
      "/student/profile",
      "/student/settings",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("navigation").first()).toBeAttached();
      await expectFits(page);
    }
  });

  await test.step("reminders ask for the Home Screen app first", async () => {
    await expect(page.getByTestId("ios-pwa-push-hint")).toBeVisible();
    const toggle = page.getByRole("switch", {
      name: "Toggle Push notifications",
    });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  await test.step("code really runs", async () => {
    await page.goto("/student/problems");
    await page.locator('a[href^="/student/problems/"]').first().click();
    // On a phone the problem, the code and the results are separate tabs.
    await page
      .getByRole("tab", { name: "Editor", exact: true })
      .click({ timeout: 30_000 });
    const run = page.getByRole("button", { name: /Run Code/i }).first();
    await expect(run).toBeEnabled({ timeout: 30_000 });
    await expectFits(page);
    await run.click();
    await expect(page.getByText(/tests passed/i).first()).toBeVisible({
      timeout: 60_000,
    });
  });

  expect(errors).toEqual([]);
});

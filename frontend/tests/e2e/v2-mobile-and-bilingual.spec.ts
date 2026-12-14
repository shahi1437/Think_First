import { expect, test } from "@playwright/test";

test.describe("V2 Mobile Responsive (390x844 & 360x640) and Bilingual Switch", () => {
  for (const vp of [
    { name: "390x844", width: 390, height: 844 },
    { name: "360x640", width: 360, height: 640 },
  ]) {
    test(`renders public and auth screens cleanly with zero horizontal overflow at ${vp.name} in EN and BN`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const consoleErrors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });

      await page.goto("/", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(300);

      const overflowEn = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflowEn).toBe(false);

      // Switch to Bangla via visible one-click switch
      const bnBtn = page
        .locator('[data-testid="language-switch"]:visible button', {
          hasText: "বাংলা",
        })
        .first();
      await bnBtn.click();
      await expect(page.locator("html")).toHaveAttribute("lang", "bn");

      // Reload and confirm tf_lang cookie persists Bangla
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.locator("html")).toHaveAttribute("lang", "bn");

      const overflowBn = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflowBn).toBe(false);

      // Check /login/student at mobile viewport in Bangla
      await page.goto("/login/student", { waitUntil: "domcontentloaded" });
      const overflowLogin = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflowLogin).toBe(false);
      expect(consoleErrors).toEqual([]);
    });
  }
});

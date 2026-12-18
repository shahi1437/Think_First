import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import path from "node:path";

export { expect };
export type { Page };

export const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
export const BACKEND_PYTHON = path.join(
  REPO_ROOT,
  "backend",
  ".venv",
  ...(process.platform === "win32"
    ? ["Scripts", "python.exe"]
    : ["bin", "python"]),
);
export const BOOTSTRAP_SCRIPT = path.join(
  REPO_ROOT,
  "backend",
  "scripts",
  "bootstrap_first_admin.py",
);

/**
 * React streams a suspended route into `<div hidden id="S:n">` and moves it into
 * place shortly after load. Until then the same content can exist twice.
 *
 * This waits for React to finish and FAILS when a container is left behind: a
 * permanent copy would mean duplicate ids and labels for real users.
 */
export async function expectStreamingSettled(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page
          .evaluate(() =>
            Array.from(
              document.querySelectorAll('body div[hidden][id^="S:"]'),
            ).map((el) => `${location.pathname}#${el.id}`),
          )
          // A redirect can replace the document while we are looking at it.
          .catch(() => ["navigating"]),
      {
        message: "React left a hidden streaming container in the page",
        timeout: 10_000,
      },
    )
    .toEqual([]);
}

function settleAfterNavigation(page: Page): void {
  const goto = page.goto.bind(page);
  const reload = page.reload.bind(page);
  const waitForURL = page.waitForURL.bind(page);
  const isHtml = (contentType?: string) => contentType?.includes("text/html");

  page.goto = async (...args) => {
    const response = await goto(...args);
    if (isHtml(response?.headers()["content-type"])) {
      await expectStreamingSettled(page);
    }
    return response;
  };
  page.reload = async (...args) => {
    const response = await reload(...args);
    if (isHtml(response?.headers()["content-type"])) {
      await expectStreamingSettled(page);
    }
    return response;
  };
  page.waitForURL = async (...args) => {
    await waitForURL(...args);
    await expectStreamingSettled(page);
  };
}

function watchContext(context: BrowserContext): void {
  context.on("page", settleAfterNavigation);
}

export const test = base.extend<{ streamingGuard: void }>({
  context: async ({ context }, provide) => {
    watchContext(context);
    await provide(context);
  },
  streamingGuard: [
    async ({ browser }, provide) => {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (...args) => {
        const context = await newContext(...args);
        watchContext(context);
        return context;
      };
      await provide();
      browser.newContext = newContext;
    },
    { auto: true },
  ],
});

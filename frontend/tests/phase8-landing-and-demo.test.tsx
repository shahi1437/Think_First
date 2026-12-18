import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LandingPage from "@/app/(public)/page";
import { DemoTryWidget } from "@/components/landing/demo-try-widget";
import { I18nProvider } from "@/i18n/provider";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
}));

describe("Phase 8 Bilingual Landing Page & Public Demo Widget", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    document.cookie = "tf_lang=; Max-Age=0; path=/";
  });

  it("renders benefit-first headline in English and Bangla with 3-step illustrations and FAQ", () => {
    render(
      <I18nProvider initialLocale="en">
        <LandingPage />
      </I18nProvider>,
    );

    expect(
      screen.getByRole("heading", {
        name: /Write code, find your mistake, learn by thinking/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/How it works in 3 simple steps/i)).toBeInTheDocument();
    expect(screen.getByText(/Is Think First really free/i)).toBeInTheDocument();
    expect(screen.getByTestId("demo-try-widget")).toBeInTheDocument();

    // Switch to Bangla via navbar LanguageSwitch
    const bnButtons = screen.getAllByRole("button", { name: "বাংলা" });
    fireEvent.click(bnButtons[0]);
    expect(
      screen.getByRole("heading", {
        name: /কোড লিখুন, ভুল ধরুন, বুঝে শিখুন/,
      }),
    ).toBeInTheDocument();
  });

  it("hides DemoTryWidget when FF_DEMO_TRY is false and runs sample tests when enabled", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        passed_all: true,
        passed_count: 2,
        total_count: 2,
        outcomes: [
          {
            name: "Sample 1 (N=5)",
            passed: true,
            expected_output: "15",
            actual_output: "15",
            stderr: null,
          },
        ],
      }),
    } as Response);

    const { unmount } = render(
      <I18nProvider initialLocale="en">
        <DemoTryWidget />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Run Sample Tests/i }));
    await waitFor(() => {
      expect(screen.getByText("Sample 1 (N=5)")).toBeInTheDocument();
    });
    expect(
      screen.getByRole("link", { name: /Create a free account to save progress/i }),
    ).toHaveAttribute("href", "/register");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    unmount();

    vi.stubEnv("NEXT_PUBLIC_FF_DEMO_TRY", "false");
    render(
      <I18nProvider initialLocale="en">
        <DemoTryWidget />
      </I18nProvider>,
    );
    expect(screen.queryByTestId("demo-try-widget")).not.toBeInTheDocument();
  });
});

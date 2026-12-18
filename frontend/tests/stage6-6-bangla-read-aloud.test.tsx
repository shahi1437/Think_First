import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BanglaReadAloudButton } from "@/components/bangla-read-aloud-button";
import { I18nProvider } from "@/i18n/provider";

describe("Stage 6.6: Bangla Read Aloud Button", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("hides the button completely when the device has no Bangla voice", () => {
    vi.stubGlobal("speechSynthesis", {
      getVoices: () => [{ lang: "en-US", name: "English US" }],
      speak: vi.fn(),
      cancel: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const { container } = render(
      <I18nProvider initialLocale="bn">
        <BanglaReadAloudButton text="পাইথন শেখা সহজ।" />
      </I18nProvider>,
    );

    expect(container.firstChild).toBeNull();
  });

  it("renders and speaks using bn-BD voice when available", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", {
      getVoices: () => [
        { lang: "en-US", name: "English US" },
        { lang: "bn-BD", name: "Bangla Bangladesh" },
      ],
      speak,
      cancel,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        lang = "";
        voice: unknown = null;
        rate = 1;
        constructor(t: string) {
          this.text = t;
        }
      },
    );

    render(
      <I18nProvider initialLocale="bn">
        <BanglaReadAloudButton text="পাইথন শেখা সহজ।" />
      </I18nProvider>,
    );

    const btn = screen.getByRole("button", { name: "বাংলায় শুনুন" });
    fireEvent.click(btn);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "পড়া থামান" })).toBeInTheDocument();
  });
});

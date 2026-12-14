import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { LanguageSwitch } from "@/components/language-switch";
import { VerdictBadge } from "@/components/ui/verdict-badge";
import {
  formatLocalizedNumber,
  MESSAGES,
  TF_LANG_COOKIE,
  translateErrorCode,
  translateWithHint,
} from "@/i18n";
import { I18nProvider, useT } from "@/i18n/provider";

function Probe() {
  const { locale, t, tHint, formatNumber } = useT();
  const hint = tHint("nav.practice");
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="home">{t("nav.home")}</span>
      <span data-testid="practice-primary">{hint.primary}</span>
      <span data-testid="practice-hint">{hint.hint ?? ""}</span>
      <span data-testid="num">{formatNumber(42)}</span>
    </div>
  );
}

describe("Phase 3 bilingual i18n foundation", () => {
  beforeEach(() => {
    document.cookie = `${TF_LANG_COOKIE}=; Path=/; Max-Age=0`;
    document.documentElement.lang = "en";
  });

  it("maintains strict key parity, non-empty values, and matching placeholders between en.json and bn.json", () => {
    const enKeys = Object.keys(MESSAGES.en).sort();
    const bnKeys = Object.keys(MESSAGES.bn).sort();
    expect(bnKeys).toEqual(enKeys);

    for (const key of enKeys as Array<keyof typeof MESSAGES.en>) {
      expect(MESSAGES.en[key].trim().length).toBeGreaterThan(0);
      expect(MESSAGES.bn[key].trim().length).toBeGreaterThan(0);

      const enVars = Array.from(MESSAGES.en[key].matchAll(/\{(\w+)\}/g))
        .map((m) => m[1])
        .sort();
      const bnVars = Array.from(MESSAGES.bn[key].matchAll(/\{(\w+)\}/g))
        .map((m) => m[1])
        .sort();
      expect(bnVars).toEqual(enVars);
    }
  });

  it("switches UI immediately between Bangla and English, updates <html lang>, and persists tf_lang cookie", () => {
    render(
      <I18nProvider initialLocale="en">
        <LanguageSwitch />
        <Probe />
        <VerdictBadge verdict="accepted" />
      </I18nProvider>,
    );

    expect(screen.getByTestId("locale")).toHaveTextContent("en");
    expect(screen.getByTestId("home")).toHaveTextContent("Home");
    expect(screen.getByText("Accepted")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "বাংলা" }));

    expect(screen.getByTestId("locale")).toHaveTextContent("bn");
    expect(screen.getByTestId("home")).toHaveTextContent("হোম");
    expect(screen.getByTestId("practice-primary")).toHaveTextContent("অনুশীলন");
    expect(screen.getByTestId("practice-hint")).toHaveTextContent("Practice");
    expect(screen.getByText("সঠিক")).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("bn");
    expect(document.cookie).toContain(`${TF_LANG_COOKIE}=bn`);

    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(document.documentElement.lang).toBe("en");
    expect(document.cookie).toContain(`${TF_LANG_COOKIE}=en`);
  });

  it("maps backend error codes and supports optional Bangla digits and English hints", () => {
    expect(translateErrorCode("en", "RATE_LIMITED")).toMatch(/Too many requests/i);
    expect(translateErrorCode("bn", "RATE_LIMITED")).toContain("অনেক অনুরোধ");
    expect(translateErrorCode("bn", "TRANSFER_LOCKED")).toContain("নতুন সমস্যায় পরীক্ষা");

    expect(translateWithHint("bn", "nav.practice", true)).toEqual({
      primary: "অনুশীলন",
      hint: "Practice",
    });
    expect(translateWithHint("bn", "nav.practice", false)).toEqual({
      primary: "অনুশীলন",
      hint: null,
    });

    expect(formatLocalizedNumber(25, "bn", false)).toBe("25");
    expect(formatLocalizedNumber(25, "bn", true)).toBe("২৫");
  });
});

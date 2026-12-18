import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ExamModeBanner } from "@/features/classroom/exam-mode-banner";
import { I18nProvider } from "@/i18n/provider";

describe("Stage 6.4: Teacher Exam Mode Banner", () => {
  it("shows AI disabled notice and active remaining time in Bangla", () => {
    const start = new Date("2026-12-18T09:00:00Z").getTime();
    render(
      <I18nProvider initialLocale="bn">
        <ExamModeBanner
          startsAtIso="2026-12-18T09:00:00Z"
          endsAtIso="2026-12-18T10:00:00Z"
          nowMs={start + 15 * 60_000}
        />
      </I18nProvider>,
    );

    expect(
      screen.getByText("পরীক্ষা মোড চালু — এআই সহকারী বন্ধ"),
    ).toBeInTheDocument();
    expect(screen.getByText("বাকি সময়: ~45 মিনিট")).toBeInTheDocument();
  });
});

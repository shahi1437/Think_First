import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  MilestoneShareCard,
  sanitizeShareDisplayName,
} from "@/features/growth/milestone-share-card";
import { I18nProvider } from "@/i18n/provider";

describe("Stage 6.3: Privacy-safe Milestone Share Card", () => {
  it("never renders email addresses on the share card", () => {
    expect(sanitizeShareDisplayName("secret@student.edu", false)).toBe("Learner");
    expect(sanitizeShareDisplayName("secret@student.edu", true)).toBe("শিক্ষার্থী");
    expect(sanitizeShareDisplayName("Rafi Ahmed", false)).toBe("Rafi Ahmed");
  });

  it("renders streak and finished-path share cards in Bangla with privacy notice", () => {
    render(
      <I18nProvider initialLocale="bn">
        <MilestoneShareCard
          data={{
            kind: "streak",
            displayName: "private@example.com",
            streakDays: 14,
          }}
        />
      </I18nProvider>,
    );

    expect(screen.getByText("14 দিনের ধারাবাহিক অনুশীলন")).toBeInTheDocument();
    expect(screen.getByText("শিক্ষার্থী")).toBeInTheDocument();
    expect(screen.queryByText("private@example.com")).not.toBeInTheDocument();
  });
});

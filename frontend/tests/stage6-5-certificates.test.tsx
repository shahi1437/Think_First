import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CertificateCard } from "@/features/growth/certificate-card";
import { I18nProvider } from "@/i18n/provider";

describe("Stage 6.5: Verifiable Completion Certificate Card", () => {
  it("hides public verification copy button when private and lets student opt in", () => {
    const onToggle = vi.fn().mockResolvedValue(undefined);
    render(
      <I18nProvider initialLocale="bn">
        <CertificateCard
          certificate={{
            id: "cert-1",
            verification_code: "TF-abc123456789",
            track_slug: "absolute_beginner",
            language_slug: "python",
            recipient_display_name: "Rafi Ahmed",
            is_public: false,
            issued_at: "2026-12-17T12:00:00Z",
          }}
          onTogglePublic={onToggle}
        />
      </I18nProvider>,
    );

    expect(screen.getByText("প্রাইভেট")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "ভেরিফিকেশন লিংক কপি" }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "পাবলিক ভেরিফিকেশন চালু করুন" }),
    );
    expect(onToggle).toHaveBeenCalledWith("cert-1", true);
  });
});

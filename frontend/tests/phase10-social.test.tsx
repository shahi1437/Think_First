import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommunityHubClient } from "@/features/social/community-hub-client";
import { I18nProvider } from "@/i18n/provider";

vi.mock("@/lib/api-client", () => ({
  fetchWeeklyLeaderboard: vi.fn(),
  fetchMyStudyGroups: vi.fn(),
  updateLeaderboardOptIn: vi.fn().mockResolvedValue({
    iso_week: "2026-W50",
    show_on_leaderboard: true,
    entries: [
      {
        rank: 1,
        user_id: "u-1",
        display_name: "Amina Rahman",
        avatar_initials: "AR",
        weekly_xp: 120,
        is_current_user: true,
      },
    ],
  }),
  createStudyGroup: vi.fn(),
  joinStudyGroupByCode: vi.fn(),
  blockSocialUser: vi.fn().mockResolvedValue(undefined),
  reportSocialContent: vi.fn().mockResolvedValue(undefined),
}));

describe("Phase 10 Privacy-First Leaderboard & Study Groups", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("defaults opt-in switch to off, shows display name & XP only, and respects FF_SOCIAL=false", () => {
    const { unmount } = render(
      <I18nProvider initialLocale="en">
        <CommunityHubClient
          accessToken="tok"
          initialLeaderboard={{
            iso_week: "2026-W50",
            show_on_leaderboard: false,
            entries: [
              {
                rank: 1,
                user_id: "peer-1",
                display_name: "Tariq Hasan",
                avatar_initials: "TH",
                weekly_xp: 90,
                is_current_user: false,
              },
            ],
          }}
          initialGroups={[
            {
              id: "grp-1",
              name: "Python Loops Squad",
              description: "Evening practice",
              course_id: null,
              max_members: 20,
              member_count: 1,
              is_owner: true,
              members: [
                {
                  user_id: "u-1",
                  display_name: "Amina Rahman",
                  avatar_initials: "AR",
                  role: "owner",
                  current_streak: 4,
                  badges_unlocked: 3,
                  weekly_xp: 120,
                },
              ],
              created_at: "2026-12-14T00:00:00Z",
            },
          ]}
        />
      </I18nProvider>,
    );

    const optInSwitch = screen.getByRole("switch", {
      name: "Toggle leaderboard visibility",
    });
    expect(optInSwitch).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("Tariq Hasan")).toBeInTheDocument();
    expect(screen.getByText("90 points")).toBeInTheDocument();

    // Switch to Study Groups tab
    fireEvent.click(screen.getByRole("tab", { name: /Study Groups/i }));
    expect(screen.getByText("Python Loops Squad")).toBeInTheDocument();
    expect(screen.getByText("4d")).toBeInTheDocument();
    unmount();

    // Feature flag off hides community hub cleanly
    vi.stubEnv("NEXT_PUBLIC_FF_SOCIAL", "false");
    render(
      <I18nProvider initialLocale="en">
        <CommunityHubClient accessToken="tok" />
      </I18nProvider>,
    );
    expect(screen.getByTestId("social-disabled-notice")).toBeInTheDocument();
  });
});

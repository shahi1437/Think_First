import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DevicePreferencesCard } from "@/components/device-preferences-card";
import { ThinkyMascot } from "@/components/mascot/thinky";
import { EngagementFunSection } from "@/features/learning/dashboard/engagement-fun-section";
import { BadgeShelfAndShareCard } from "@/features/profile/badge-shelf-and-share-card";
import { I18nProvider } from "@/i18n/provider";
import type { BugOfTheDayView, EngagementOverviewView } from "@/types/growth";

const mockEngagement: EngagementOverviewView = {
  total_xp: 280,
  today_xp: 55,
  daily_xp_target: 50,
  daily_goal_completed: true,
  timezone: "Asia/Dhaka",
  current_streak: 4,
  longest_streak: 7,
  last_active_date: "2026-12-14",
  freeze_available_this_week: true,
  freeze_used_this_week: false,
  level: {
    level: 3,
    title_en: "Logic Builder",
    title_bn: "লজিক নির্মাতা",
    current_xp: 280,
    xp_for_current_level: 250,
    xp_for_next_level: 450,
    progress_pct: 15,
  },
  badges: [
    {
      slug: "first_run",
      name_en: "First Run",
      name_bn: "প্রথম রান",
      description_en: "Ran code for the first time.",
      description_bn: "প্রথমবার কোড চালিয়েছেন।",
      unlocked: true,
      unlocked_at: "2026-12-10T10:00:00Z",
    },
    {
      slug: "streak_7",
      name_en: "7-Day Streak",
      name_bn: "৭ দিনের ধারা",
      description_en: "Practiced for 7 consecutive days.",
      description_bn: "টানা ৭ দিন অনুশীলন করেছেন।",
      unlocked: false,
      unlocked_at: null,
    },
  ],
  weekly_chest: {
    iso_week: "2026-W50",
    weekly_xp_earned: 180,
    weekly_xp_target: 250,
    unlocked: false,
    reward_title_en: "Weekly Consistency Star",
    reward_title_bn: "সাপ্তাহিক ধারাবাহিকতার তারকা",
  },
  recent_xp_events_count: 9,
};

const mockBugOfDay: BugOfTheDayView = {
  date_key: "2026-12-14",
  problem_id: "prob-bug-1",
  slug: "debug-loop-boundary",
  title: "Debug: Off-by-One Range Sum",
  difficulty: "beginner",
  mode: "debugging",
  language_slug: "python",
  skill_slug: "loops",
  prompt_excerpt: "The loop misses the final element when adding 1..N.",
  already_solved: false,
  href: "/student/problems/prob-bug-1",
};

describe("Phase 6 Engagement, Thinky Mascot, Bug of the Day & Badge Shelf", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("renders Today's Goal, streak, level, Bug of the Day, and Thinky mascot in EN and BN", () => {
    const { rerender } = render(
      <I18nProvider initialLocale="en">
        <EngagementFunSection
          accessToken="tok"
          lang="en"
          initialEngagement={mockEngagement}
          initialBugOfDay={mockBugOfDay}
        />
      </I18nProvider>,
    );

    expect(screen.getByTestId("engagement-fun-section")).toBeInTheDocument();
    expect(screen.getByText(/Today's Goal/i)).toBeInTheDocument();
    expect(screen.getByText(/Level 3 · Logic Builder/i)).toBeInTheDocument();
    expect(screen.getByTestId("bug-of-the-day-card")).toBeInTheDocument();
    expect(screen.getByTestId("thinky-mascot")).toHaveAttribute(
      "data-mood",
      "cheer",
    );

    rerender(
      <I18nProvider initialLocale="bn">
        <EngagementFunSection
          accessToken="tok"
          lang="bn"
          initialEngagement={mockEngagement}
          initialBugOfDay={mockBugOfDay}
        />
      </I18nProvider>,
    );
    expect(screen.getByText("আজকের লক্ষ্য")).toBeInTheDocument();
    expect(screen.getByText(/লেভেল 3 · লজিক নির্মাতা/)).toBeInTheDocument();
  });

  it("hides EngagementFunSection and ThinkyMascot when feature flags are disabled", () => {
    vi.stubEnv("NEXT_PUBLIC_FF_FUN_PACK", "false");
    vi.stubEnv("NEXT_PUBLIC_FF_MASCOT", "false");

    render(
      <>
        <EngagementFunSection
          accessToken="tok"
          lang="en"
          initialEngagement={mockEngagement}
          initialBugOfDay={mockBugOfDay}
        />
        <ThinkyMascot mood="idle" lang="en" />
      </>,
    );

    expect(
      screen.queryByTestId("engagement-fun-section"),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("thinky-mascot")).not.toBeInTheDocument();
  });

  it("renders BadgeShelfAndShareCard and Fun Mode / Micro Sounds settings controls", () => {
    render(
      <I18nProvider initialLocale="en">
        <BadgeShelfAndShareCard
          accessToken="tok"
          displayName="Amina Rahman"
          initialEngagement={mockEngagement}
        />
        <DevicePreferencesCard />
      </I18nProvider>,
    );

    expect(screen.getByTestId("badge-shelf-section")).toBeInTheDocument();
    expect(screen.getByText("First Run")).toBeInTheDocument();
    expect(screen.getByText("7-Day Streak")).toBeInTheDocument();

    const soundsSwitch = screen.getByRole("switch", {
      name: "Toggle Micro sounds",
    });
    expect(soundsSwitch).toHaveAttribute("aria-checked", "false");
    fireEvent.click(soundsSwitch);
    expect(soundsSwitch).toHaveAttribute("aria-checked", "true");
  });
});

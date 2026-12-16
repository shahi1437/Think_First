import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";
import { EngagementFunSection } from "@/features/learning/dashboard/engagement-fun-section";
import { LessonViewer } from "@/features/learning/lesson-viewer";
import { CommunityHubClient } from "@/features/social/community-hub-client";
import { I18nProvider } from "@/i18n/provider";
import type { LessonDetailView } from "@/types/learning";

vi.mock("next/navigation", () => ({
  usePathname: () => "/student",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/features/workspace/code-editor", () => ({
  CodeEditor: () => <div data-testid="mock-code-editor" />,
}));

const SAMPLE_LESSON: LessonDetailView = {
  lesson_id: "00000000-0000-0000-0000-000000000001",
  version_id: "00000000-0000-0000-0000-000000000002",
  slug: "sample-multi-heading",
  title_en: "Sample Lesson",
  title_bn: "নমুনা পাঠ",
  summary_en: "Summary",
  summary_bn: "সারাংশ",
  language_slug: "python",
  skill_slug: "programming_basics",
  prerequisite_lesson_slugs: [],
  track_slugs: ["absolute-beginner"],
  estimated_minutes: 8,
  display_order: 1,
  prerequisites_met: true,
  progress_status: "not_started",
  reading_completed: false,
  exercise_passed: false,
  exercise_attempts: 0,
  last_verdict: null,
  last_code: null,
  content_en_md:
    "## Step 1: Basics\nVariables hold values.\n\n## Step 2: Printing\nUse print().\n",
  content_bn_md:
    "## ধাপ ১: মৌলিক\nভেরিয়েবল মান রাখে।\n\n## ধাপ ২: প্রিন্ট\nprint() ব্যবহার করুন।\n",
  learning_objectives: ["Use variables", "Print output"],
  interactive_examples: [],
  guided_exercise: {
    prompt_en: "Print 42",
    prompt_bn: "42 প্রিন্ট করুন",
    language_slug: "python",
    starter_code: "print(42)\n",
    test_cases: [{ name: "basic", input_data: "", expected_output: "42" }],
  },
};

const ALL_FLAG_ENVS = [
  "NEXT_PUBLIC_FF_BOTTOM_NAV",
  "NEXT_PUBLIC_FF_LESSON_PLAYER",
  "NEXT_PUBLIC_FF_FUN_PACK",
  "NEXT_PUBLIC_FF_MASCOT",
  "NEXT_PUBLIC_FF_SOCIAL",
  "NEXT_PUBLIC_FF_DEMO_TRY",
] as const;

afterEach(() => {
  for (const key of ALL_FLAG_ENVS) {
    delete process.env[key];
  }
});

describe("Stage 3.5 Feature-Flag Kill-Switch Matrix", () => {
  it("FF_BOTTOM_NAV=false hides mobile bottom tab bar cleanly", () => {
    process.env.NEXT_PUBLIC_FF_BOTTOM_NAV = "false";
    render(
      <I18nProvider>
        <MobileBottomNav activeRole="student" />
      </I18nProvider>,
    );
    expect(screen.queryByTestId("mobile-bottom-nav")).toBeNull();
  });

  it("FF_LESSON_PLAYER=false falls back to classic LessonViewer without step player", () => {
    process.env.NEXT_PUBLIC_FF_LESSON_PLAYER = "false";
    render(
      <I18nProvider>
        <LessonViewer
          accessToken="test-token"
          initialLesson={SAMPLE_LESSON}
          usePlainEditor
        />
      </I18nProvider>,
    );
    expect(screen.queryByTestId("lesson-step-player")).toBeNull();
    expect(screen.getByText(/Sample Lesson/i)).toBeInTheDocument();
  });

  it("FF_FUN_PACK=false hides engagement hero & bug-of-the-day section cleanly", () => {
    process.env.NEXT_PUBLIC_FF_FUN_PACK = "false";
    render(
      <I18nProvider>
        <EngagementFunSection
          accessToken="test-token"
          languageSlug="python"
          lang="en"
        />
      </I18nProvider>,
    );
    expect(screen.queryByTestId("engagement-fun-section")).toBeNull();
  });

  it("FF_MASCOT=false hides mascot Thinky while keeping engagement section working", () => {
    process.env.NEXT_PUBLIC_FF_MASCOT = "false";
    render(
      <I18nProvider>
        <EngagementFunSection
          accessToken="test-token"
          languageSlug="python"
          lang="en"
          initialEngagement={{
            total_xp: 75,
            today_xp: 25,
            daily_xp_target: 50,
            daily_goal_completed: false,
            current_streak: 2,
            longest_streak: 2,
            last_active_date: "2026-12-16",
            freeze_available_this_week: true,
            freeze_used_this_week: false,
            timezone: "Asia/Dhaka",
            level: {
              level: 1,
              title_en: "Seed Coder",
              title_bn: "নতুন কোডার",
              current_xp: 75,
              xp_for_current_level: 0,
              xp_for_next_level: 100,
              progress_pct: 75,
            },
            badges: [],
            weekly_chest: {
              iso_week: "2026-W51",
              weekly_xp_earned: 75,
              weekly_xp_target: 250,
              unlocked: false,
              reward_title_en: "Weekly Explorer",
              reward_title_bn: "সাপ্তাহিক অভিযাত্রী",
            },
            recent_xp_events_count: 3,
          }}
        />
      </I18nProvider>,
    );
    expect(screen.getByTestId("engagement-fun-section")).toBeInTheDocument();
    expect(screen.queryByTestId("mascot-thinky")).toBeNull();
  });

  it("FF_SOCIAL=false shows disabled notice on Community hub cleanly", () => {
    process.env.NEXT_PUBLIC_FF_SOCIAL = "false";
    render(
      <I18nProvider>
        <CommunityHubClient accessToken="test-token" />
      </I18nProvider>,
    );
    expect(screen.getByTestId("social-disabled-notice")).toBeInTheDocument();
  });
});

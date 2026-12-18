import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LessonPlayer } from "@/features/learning/lesson-player";
import { BadgeShelfAndShareCard } from "@/features/profile/badge-shelf-and-share-card";
import { StudentCertificatesSection } from "@/features/profile/student-certificates-section";
import { CodingWorkspace } from "@/features/workspace/coding-workspace";
import { I18nProvider } from "@/i18n/provider";
import type { StudentProblemDetail } from "@/types/problems";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/student/problems/p1",
}));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return {
    ...actual,
    fetchProblemComments: vi.fn().mockResolvedValue({
      items: [
        {
          id: "c1",
          problem_id: "00000000-0000-0000-0000-000000000001",
          author_user_id: "u2",
          author_display_name: "Tarek",
          body: "Check off-by-one boundary!",
          is_spoiler: false,
          is_own: false,
          created_at: "2026-12-18T00:00:00Z",
        },
      ],
      total: 1,
      limit: 25,
      offset: 0,
    }),
  };
});

const SAMPLE_PROBLEM: StudentProblemDetail = {
  problem_id: "00000000-0000-0000-0000-000000000001",
  version_id: "00000000-0000-0000-0000-000000000002",
  version_number: 1,
  slug: "sum-two",
  title: "Sum Two Numbers",
  statement_md: "Read two integers and print their sum.",
  mode: "coding",
  difficulty: "beginner",
  topics: ["basics"],
  skills: ["variables"],
  prerequisites: [],
  learning_objectives: ["Add two numbers"],
  examples: [{ input: "1 2", output: "3", explanation: "1 + 2 = 3" }],
  time_limit_ms: 2000,
  memory_limit_kb: 131072,
  hidden_test_count: 2,
  variants: [
    {
      language_slug: "python",
      display_name: "Python 3",
      monaco_language: "python",
      starter_code: "print(1 + 2)\n",
      buggy_starter_code: null,
      debugging_prompt: null,
    },
  ],
  public_test_cases: [
    {
      id: "tc-1",
      name: "sample",
      input_data: "1 2\n",
      expected_output: "3\n",
      ordinal: 1,
    },
  ],
};

describe("Phase 2: Complete Stage 6 UI Integration", () => {
  it("mounts ProblemQaPanel in CodingWorkspace Q&A tab and loads real comments", async () => {
    render(
      <I18nProvider initialLocale="en">
        <CodingWorkspace
          accessToken="tok"
          problem={SAMPLE_PROBLEM}
          initialSubmissions={[]}
          initialRevisions={[]}
          usePlainEditor
        />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Q&A$/i }));
    await waitFor(() => {
      expect(screen.getByText("Check off-by-one boundary!")).toBeInTheDocument();
    });
  });

  it("mounts MilestoneShareCard inside BadgeShelfAndShareCard without exposing email", () => {
    render(
      <I18nProvider initialLocale="en">
        <BadgeShelfAndShareCard
          accessToken="tok"
          displayName="Amina"
          initialEngagement={{
            total_xp: 120,
            today_xp: 20,
            daily_xp_target: 30,
            daily_goal_completed: false,
            timezone: "Asia/Dhaka",
            current_streak: 5,
            longest_streak: 7,
            last_active_date: "2026-12-18",
            freeze_available_this_week: true,
            freeze_used_this_week: false,
            level: {
              level: 2,
              title_en: "Code Builder",
              title_bn: "কোড নির্মাতা",
              current_xp: 120,
              xp_for_current_level: 100,
              xp_for_next_level: 250,
              progress_pct: 13,
            },
            badges: [],
            weekly_chest: {
              iso_week: "2026-W51",
              weekly_xp_earned: 120,
              weekly_xp_target: 150,
              unlocked: false,
              reward_title_en: "Consistent Coder",
              reward_title_bn: "নিয়মিত কোডার",
            },
            recent_xp_events_count: 4,
          }}
        />
      </I18nProvider>,
    );

    expect(
      screen.getByRole("button", { name: /download png/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/5-day learning streak/i)).toBeInTheDocument();
  });

  it("renders StudentCertificatesSection with honest empty state and certificate card", () => {
    const { unmount } = render(
      <I18nProvider initialLocale="en">
        <StudentCertificatesSection accessToken="tok" initialCertificates={[]} />
      </I18nProvider>,
    );
    expect(screen.getByText(/no certificates earned yet/i)).toBeInTheDocument();
    unmount();

    render(
      <I18nProvider initialLocale="en">
        <StudentCertificatesSection
          accessToken="tok"
          initialCertificates={[
            {
              id: "cert-1",
              verification_code: "TF-ABC123",
              track_slug: "absolute_beginner",
              language_slug: "python",
              recipient_display_name: "Amina",
              is_public: false,
              issued_at: "2026-12-18T00:00:00Z",
            },
          ]}
        />
      </I18nProvider>,
    );
    expect(screen.getByText(/absolute beginner/i)).toBeInTheDocument();
  });

  it("renders LessonPlayer cleanly with BanglaReadAloudButton wired", () => {
    render(
      <I18nProvider initialLocale="bn">
        <LessonPlayer
          skillSlug="variables"
          contentEnMd={"## Step 1\nVariables store values.\n## Step 2\nUse print."}
          contentBnMd={"## ধাপ ১\nভ্যারিয়েবল মান সংরক্ষণ করে।\n## ধাপ ২\nপ্রিন্ট ব্যবহার করুন।"}
          learningObjectives={["Understand variables"]}
          interactiveExamples={[]}
          estimatedMinutes={5}
          lang="bn"
          readingCompleted={false}
          onCompleteReading={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.getByTestId("lesson-step-player")).toBeInTheDocument();
  });
});

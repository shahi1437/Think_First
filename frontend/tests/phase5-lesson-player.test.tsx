import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  normalizeOutputForComparison,
  parseLessonSteps,
} from "@/features/learning/lesson-parser";
import { LessonPlayer } from "@/features/learning/lesson-player";
import { LessonViewer } from "@/features/learning/lesson-viewer";
import { PredictOutputCard } from "@/features/learning/predict-output-card";
import {
  getVisualForSkillSlug,
  VISUAL_SPECS_BY_KIND,
} from "@/features/learning/visuals/registry";
import { VisualExplainerPlayer } from "@/features/learning/visuals/visual-player";
import { I18nProvider } from "@/i18n/provider";
import type { LessonDetailView } from "@/types/learning";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

const multiSectionLesson: LessonDetailView = {
  lesson_id: "lesson-loops-1",
  version_id: "ver-loops-1",
  slug: "python-loops-visual",
  skill_slug: "loops",
  display_order: 4,
  title_en: "Loops & Accumulation",
  title_bn: "লুপ ও যোগফল হিসাব",
  summary_en: "Repeat actions safely with range().",
  summary_bn: "range() দিয়ে পুনরাবৃত্তি শিখুন।",
  content_en_md:
    "## Why Loops Matter\nLoops prevent repeating code.\n```python\n# comment inside code block\nfor i in range(3):\n    print(i)\n```\n## Off-by-One Boundaries\nRemember range(1, 4) stops before 4.",
  content_bn_md:
    "## কেন লুপ দরকার\nএকই কাজ বারবার করতে লুপ লাগে।\n## বাউন্ডারি নিয়ম\nrange(1, 4) চারের আগেই থামে।",
  learning_objectives: [
    "Trace loop variables across iterations",
    "Avoid off-by-one boundary bugs",
  ],
  prerequisite_lesson_slugs: ["variables"],
  track_slugs: ["absolute_beginner"],
  estimated_minutes: 12,
  progress_status: "not_started",
  reading_completed: false,
  exercise_passed: false,
  exercise_attempts: 0,
  prerequisites_met: true,
  interactive_examples: [
    {
      title: "Sum 1 to 3",
      code: "total = 0\nfor i in range(1, 4):\n    total += i\nprint(total)",
      input_data: "",
      expected_output: "6",
      explanation_en: "1 + 2 + 3 equals 6.",
      explanation_bn: "১ + ২ + ৩ = ৬।",
    },
  ],
  guided_exercise: {
    prompt_en: "Print numbers 1 to 3.",
    prompt_bn: "১ থেকে ৩ প্রিন্ট করো।",
    language_slug: "python",
    starter_code: "for i in range(1, 4):\n    print(i)\n",
    test_cases: [{ name: "Basic", input_data: "", expected_output: "1\n2\n3" }],
  },
};

describe("Phase 5 Lesson Player, Parser, Visual Explainers & Predict-the-Output", () => {
  afterEach(() => {
    document.cookie = "tf_lang=; Max-Age=0; path=/";
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("parses markdown headings while keeping fenced code blocks intact, and falls back when <2 steps", () => {
    const parsed = parseLessonSteps(multiSectionLesson.content_en_md, 12);
    expect(parsed.useStepPlayer).toBe(true);
    expect(parsed.steps).toHaveLength(2);
    expect(parsed.steps[0].heading).toBe("Why Loops Matter");
    expect(parsed.steps[0].bodyMd).toContain("# comment inside code block");
    expect(parsed.steps[1].heading).toBe("Off-by-One Boundaries");

    expect(parseLessonSteps("## Only One Heading\nBody").useStepPlayer).toBe(false);
    expect(parseLessonSteps("").useStepPlayer).toBe(false);
    expect(parseLessonSteps(null).useStepPlayer).toBe(false);
  });

  it("maps real repository skill slugs to visuals and renders all 9 visual explainers cleanly", () => {
    expect(getVisualForSkillSlug("variables")?.kind).toBe("variable_boxes");
    expect(getVisualForSkillSlug("loops")?.kind).toBe("loop_stepper");
    expect(getVisualForSkillSlug("conditions")?.kind).toBe("condition_flow");
    expect(getVisualForSkillSlug("functions")?.kind).toBe("function_machine");
    expect(getVisualForSkillSlug("lists")?.kind).toBe("list_index_strip");
    expect(getVisualForSkillSlug("debugging_basics")?.kind).toBe("error_anatomy");
    expect(getVisualForSkillSlug("unknown_unmapped_slug")).toBeNull();

    for (const spec of Object.values(VISUAL_SPECS_BY_KIND)) {
      const { unmount } = render(<VisualExplainerPlayer spec={spec} lang="en" />);
      expect(screen.getByTestId("visual-explainer")).toHaveAttribute(
        "data-visual-kind",
        spec.kind,
      );
      expect(screen.getByText(/Illustration/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Next visual step" }));
      expect(screen.getByText(`2/${spec.steps.length}`)).toBeInTheDocument();
      unmount();
    }
  });

  it("compares normalized predictions before revealing explanation in PredictOutputCard", () => {
    expect(normalizeOutputForComparison("  6 \r\n ")).toBe("6");

    render(
      <PredictOutputCard
        example={multiSectionLesson.interactive_examples[0]}
        lang="en"
      />,
    );
    const input = screen.getByLabelText(/what will this code print/i);
    fireEvent.change(input, { target: { value: "  6  " } });
    fireEvent.click(screen.getByRole("button", { name: /Check & Reveal Output/i }));

    expect(screen.getByText(/Spot on/i)).toBeInTheDocument();
    expect(screen.getByText("1 + 2 + 3 equals 6.")).toBeInTheDocument();
  });

  it("navigates steps via buttons and keyboard arrows, switches EN/BN, and marks reading complete on final step", async () => {
    const onMarkReading = vi.fn().mockResolvedValue({
      ...multiSectionLesson,
      reading_completed: true,
      progress_status: "in_progress",
    });

    render(
      <I18nProvider initialLocale="en">
        <LessonViewer
          accessToken="token-test"
          initialLesson={multiSectionLesson}
          usePlainEditor
          onMarkReading={onMarkReading}
        />
      </I18nProvider>,
    );

    expect(screen.getByTestId("lesson-step-player")).toBeInTheDocument();
    expect(screen.getByTestId("visual-explainer")).toHaveAttribute(
      "data-visual-kind",
      "loop_stepper",
    );

    // Switch to Bangla inside the lesson
    fireEvent.click(screen.getByRole("button", { name: "বাংলা" }));
    expect(screen.getByText("এই পাঠে যা শিখবেন")).toBeInTheDocument();

    // Advance via keyboard ArrowRight through all 5 cards (objectives -> 2 sections -> predict -> summary)
    for (let i = 0; i < 4; i += 1) {
      fireEvent.keyDown(window, { key: "ArrowRight" });
    }

    const markBtn = screen.getByTestId("lesson-player-mark-reading");
    fireEvent.click(markBtn);
    await waitFor(() => {
      expect(onMarkReading).toHaveBeenCalledWith(multiSectionLesson.lesson_id);
    });
    expect(screen.getByTestId("lesson-take-test-cta")).toBeInTheDocument();
  });

  it("falls back to classic full-page viewer when FF_LESSON_PLAYER is false", () => {
    vi.stubEnv("NEXT_PUBLIC_FF_LESSON_PLAYER", "false");
    render(
      <I18nProvider initialLocale="en">
        <LessonViewer
          accessToken="token-test"
          initialLesson={multiSectionLesson}
          usePlainEditor
        />
      </I18nProvider>,
    );

    expect(screen.queryByTestId("lesson-step-player")).not.toBeInTheDocument();
    expect(screen.getByText(/Concept Explanation/i)).toBeInTheDocument();
  });

  it("respects prefers-reduced-motion with static step-through in VisualExplainerPlayer and supports offline LessonPlayer", async () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    try {
      const spec = getVisualForSkillSlug("variables");
      expect(spec).not.toBeNull();
      render(<VisualExplainerPlayer spec={spec!} lang="en" />);
      const playBtn = screen.getByRole("button", { name: "Play visual" });
      expect(playBtn).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Next visual step" }));
      expect(screen.getByText(`2/${spec!.steps.length}`)).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: originalMatchMedia,
      });
    }

    const onOfflineComplete = vi.fn().mockResolvedValue(undefined);
    render(
      <LessonPlayer
        skillSlug={multiSectionLesson.skill_slug}
        contentEnMd={multiSectionLesson.content_en_md}
        contentBnMd={multiSectionLesson.content_bn_md}
        learningObjectives={multiSectionLesson.learning_objectives}
        interactiveExamples={multiSectionLesson.interactive_examples}
        estimatedMinutes={multiSectionLesson.estimated_minutes}
        lang="en"
        readingCompleted={false}
        markingRead={false}
        offlineMode
        onCompleteReading={onOfflineComplete}
        onStartTest={vi.fn()}
      />,
    );

    // Step through to final completion card and confirm offline reading queue callback fires
    for (let i = 0; i < 4; i += 1) {
      fireEvent.keyDown(window, { key: "ArrowRight" });
    }
    fireEvent.click(screen.getByTestId("lesson-player-mark-reading"));
    await waitFor(() => {
      expect(onOfflineComplete).toHaveBeenCalledTimes(1);
    });
  });
});

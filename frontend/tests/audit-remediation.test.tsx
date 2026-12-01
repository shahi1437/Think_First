import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";
import { NotificationCenter } from "@/components/notification-center";
import { AdminProblemStudio } from "@/features/admin/problem-studio";
import { DiagnosticsKnowledgeClient } from "@/features/admin/diagnostics-knowledge-client";
import { VerifiedProgressPanel } from "@/features/growth/verified-progress-panel";
import { OnboardingForm } from "@/features/onboarding/onboarding-form";
import { ProblemBankClient } from "@/features/problems/problem-bank-client";
import { StudentAssignmentDetailClient } from "@/features/student-classroom/student-assignment-detail-client";
import {
  resolvePostLoginRedirect,
  safeInternalHref,
  sanitizeInternalPath,
} from "@/lib/auth/roles";

const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    refresh: refreshMock,
  }),
}));

const apiMocks = vi.hoisted(() => ({
  fetchAdminProblemDetail: vi.fn(),
  updateAdminProblem: vi.fn(),
  fetchAdminProblems: vi.fn(),
  createAdminDiagnostic: vi.fn(),
  fetchAdminDiagnostics: vi.fn(),
  upsertAdminKnowledgeDoc: vi.fn(),
  createSubmission: vi.fn(),
  fetchSubmissionDetail: vi.fn(),
  saveWorkspaceRevision: vi.fn(),
  submitStudentAssignment: vi.fn(),
  updateUserPreferences: vi.fn(),
  fetchNotifications: vi.fn(),
  fetchProblems: vi.fn(),
}));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return {
    ...actual,
    fetchAdminProblemDetail: apiMocks.fetchAdminProblemDetail,
    updateAdminProblem: apiMocks.updateAdminProblem,
    fetchAdminProblems: apiMocks.fetchAdminProblems,
    createAdminDiagnostic: apiMocks.createAdminDiagnostic,
    fetchAdminDiagnostics: apiMocks.fetchAdminDiagnostics,
    upsertAdminKnowledgeDoc: apiMocks.upsertAdminKnowledgeDoc,
    createSubmission: apiMocks.createSubmission,
    fetchSubmissionDetail: apiMocks.fetchSubmissionDetail,
    saveWorkspaceRevision: apiMocks.saveWorkspaceRevision,
    submitStudentAssignment: apiMocks.submitStudentAssignment,
    updateUserPreferences: apiMocks.updateUserPreferences,
    fetchNotifications: apiMocks.fetchNotifications,
    fetchProblems: apiMocks.fetchProblems,
  };
});

describe("Audit remediation regressions (CR-06..CR-80)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("CR-06 & CR-61: blocks backslash/external/protocol open redirects and supports query-bearing role routes", () => {
    expect(sanitizeInternalPath("/\\evil.com")).toBeNull();
    expect(sanitizeInternalPath("//evil.com/phish")).toBeNull();
    expect(sanitizeInternalPath("https://evil.com")).toBeNull();
    expect(sanitizeInternalPath("javascript:alert(1)")).toBeNull();
    expect(sanitizeInternalPath("/auth/callback?code=123")).toBeNull();
    expect(sanitizeInternalPath("/student\r\nSet-Cookie:a=b")).toBeNull();
    expect(safeInternalHref("/\\evil.com")).toBeNull();
    expect(safeInternalHref("/student/problems/abc?tab=verify")).toBe(
      "/student/problems/abc?tab=verify",
    );

    expect(resolvePostLoginRedirect(["admin"], "/admin?tab=audit")).toBe(
      "/admin?tab=audit",
    );
    expect(resolvePostLoginRedirect(["teacher"], "/teacher?course=1")).toBe(
      "/teacher?course=1",
    );
    expect(resolvePostLoginRedirect(["student"], "/admin?tab=audit")).toBe(
      "/student",
    );
  });

  it("CR-60: next.config.ts includes CSP and HSTS security headers", async () => {
    expect(nextConfig.headers).toBeDefined();
    const rules = await nextConfig.headers!();
    const globalHeaders = rules[0]?.headers ?? [];
    const headerNames = globalHeaders.map((h) => h.key.toLowerCase());
    expect(headerNames).toContain("content-security-policy");
    expect(headerNames).toContain("strict-transport-security");
    expect(headerNames).toContain("x-frame-options");
  });

  it("CR-32: VerifiedProgressPanel renders non-zero height wrappers (h-full) for 14-day chart bars", () => {
    const { container } = render(
      <VerifiedProgressPanel
        progress={{
          problems_attempted: 4,
          problems_solved_verified: 3,
          total_submissions: 8,
          accepted_submissions: 5,
          languages_used: [
            {
              language_slug: "python",
              problems_attempted: 4,
              problems_solved_verified: 3,
              lessons_completed: 2,
              total_submissions: 8,
            },
          ],
          concepts_mastered_verified: ["variables", "loops"],
          concepts_in_progress: ["functions"],
          assignments_completed_verified: 1,
          assignments_total: 2,
          average_published_grade_pct: 90,
          transfer_verifications_passed: 1,
          retention_checks_passed: 0,
          consistency_active_days_14d: 2,
          daily_activity_14d: [
            {
              day: "2026-11-28",
              submissions_count: 3,
              accepted_count: 1,
              lessons_completed: 1,
            },
            {
              day: "2026-11-29",
              submissions_count: 2,
              accepted_count: 1,
              lessons_completed: 0,
            },
          ],
          improvement_trend: "improving",
          early_acceptance_rate_pct: 50,
          recent_acceptance_rate_pct: 75,
          estimated_lessons_completed: 2,
          estimated_diagnostic_sessions: 1,
          estimated_guided_skills_count: 1,
          methodology_note: "All metrics come from verified execution.",
        }}
      />,
    );

    const barWrappers = container.querySelectorAll(
      '[aria-label="14-day activity chart"] .h-full',
    );
    expect(barWrappers.length).toBeGreaterThanOrEqual(2);
  });

  it("CR-30: AdminProblemStudio preserves non-Python variants when editing Python and saving", async () => {
    const problemDetail = {
      problem_id: "11111111-1111-1111-1111-111111111111",
      version_id: "22222222-2222-2222-2222-222222222222",
      version_number: 1,
      slug: "double-number",
      title: "Double Number",
      statement_md: "Print 2*n.",
      difficulty: "beginner" as const,
      track_slug: "absolute_beginner",
      mode: "coding" as const,
      status: "draft" as const,
      topics: ["variables"],
      skills: ["variables"],
      prerequisites: [],
      learning_objectives: ["Read stdin"],
      examples: [{ input: "5", output: "10", explanation: "sample" }],
      time_limit_ms: 2000,
      memory_limit_kb: 131072,
      variants: [
        {
          id: "var-py",
          language_slug: "python",
          starter_code: "n = int(input())\n",
          reference_solution: "print(int(input()) * 2)\n",
          buggy_starter_code: null,
          debugging_prompt: null,
          expected_bug_summary: null,
          expected_failure_category: null,
        },
        {
          id: "var-js",
          language_slug: "javascript",
          starter_code: "// js starter\n",
          reference_solution: "console.log(10);\n",
          buggy_starter_code: null,
          debugging_prompt: null,
          expected_bug_summary: null,
          expected_failure_category: null,
        },
      ],
      test_cases: [
        {
          id: "tc-1",
          ordinal: 1,
          name: "Public",
          input_data: "5",
          expected_output: "10",
          is_hidden: false,
          weight: 1,
        },
        {
          id: "tc-2",
          ordinal: 2,
          name: "Hidden",
          input_data: "7",
          expected_output: "14",
          is_hidden: true,
          weight: 1,
        },
      ],
      reviews: [],
      assigned_courses_count: 0,
      validation_summary: null,
    };

    apiMocks.fetchAdminProblemDetail.mockResolvedValue(problemDetail);
    apiMocks.updateAdminProblem.mockResolvedValue(problemDetail);
    apiMocks.fetchAdminProblems.mockResolvedValue({
      items: [],
      total: 0,
      limit: 100,
      offset: 0,
    });

    render(
      <AdminProblemStudio
        accessToken="admin-token"
        initialProblems={[
          {
            problem_id: problemDetail.problem_id,
            slug: problemDetail.slug,
            latest_version_id: problemDetail.version_id,
            latest_version_number: 1,
            title: problemDetail.title,
            difficulty: "beginner",
            mode: "coding",
            status: "draft",
            topics: ["variables"],
            is_published: false,
            is_archived: false,
            updated_at: "2026-11-29T00:00:00Z",
          },
        ]}
        initialSelectedProblemId={problemDetail.problem_id}
      />,
    );

    await waitFor(() => {
      expect(apiMocks.fetchAdminProblemDetail).toHaveBeenCalledWith(
        "admin-token",
        problemDetail.problem_id,
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /save draft/i }));

    await waitFor(() => {
      expect(apiMocks.updateAdminProblem).toHaveBeenCalledTimes(1);
    });

    const submittedPayload = apiMocks.updateAdminProblem.mock.calls[0][2] as {
      variants: Array<{ language_slug: string }>;
    };
    const submittedLangs = submittedPayload.variants.map((v) => v.language_slug);
    expect(submittedLangs).toContain("python");
    expect(submittedLangs).toContain("javascript");
  });

  it("CR-31: DiagnosticsKnowledgeClient submits editable MCQ options and selected RAG language", async () => {
    apiMocks.createAdminDiagnostic.mockResolvedValue({});
    apiMocks.fetchAdminDiagnostics.mockResolvedValue([]);
    apiMocks.upsertAdminKnowledgeDoc.mockResolvedValue({
      id: "doc-1",
      slug: "cpp-pointers",
      title: "C++ Pointers",
      language_slug: "cpp",
      topic: "memory",
      error_codes: ["runtime_error"],
      source_name: "Guide",
      source_version: "2.0",
      status: "approved",
      chunk_count: 2,
      updated_at: "2026-11-29T00:00:00Z",
    });

    render(
      <DiagnosticsKnowledgeClient
        accessToken="admin-token"
        initialQuestions={[]}
        initialKnowledgeDocs={[]}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText("diag-slug-kebab"), {
      target: { value: "diag-loop-check" },
    });
    fireEvent.change(screen.getByPlaceholderText("Prompt (English)"), {
      target: { value: "What prints?" },
    });
    fireEvent.change(screen.getByLabelText("Option A (English)"), {
      target: { value: "0 1 2" },
    });
    fireEvent.change(screen.getByLabelText("Option B (English)"), {
      target: { value: "1 2 3" },
    });
    fireEvent.change(screen.getByLabelText("Option C (English)"), {
      target: { value: "0 1 2 3" },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /publish diagnostic item/i }),
    );

    await waitFor(() => {
      expect(apiMocks.createAdminDiagnostic).toHaveBeenCalledTimes(1);
    });
    const diagPayload = apiMocks.createAdminDiagnostic.mock.calls[0][1] as {
      options: Array<{ id: string; text_en: string }>;
    };
    expect(diagPayload.options[0].text_en).toBe("0 1 2");
    expect(diagPayload.options[1].text_en).toBe("1 2 3");

    // RAG document language selector sends selected non-Python language
    fireEvent.change(screen.getByPlaceholderText("doc-slug-kebab"), {
      target: { value: "cpp-pointers" },
    });
    fireEvent.change(screen.getByPlaceholderText("Document Title"), {
      target: { value: "C++ Pointers" },
    });
    fireEvent.change(
      screen.getByLabelText("RAG document programming language"),
      { target: { value: "cpp" } },
    );
    fireEvent.change(
      screen.getByPlaceholderText(
        "Conceptual explanation in Markdown (no hidden test keys)",
      ),
      { target: { value: "Check pointer validity before dereferencing." } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: /approve & index pgvector/i }),
    );

    await waitFor(() => {
      expect(apiMocks.upsertAdminKnowledgeDoc).toHaveBeenCalledWith(
        "admin-token",
        expect.objectContaining({ language_slug: "cpp" }),
      );
    });
  });

  it("CR-29: StudentAssignmentDetailClient supports multi-language variant selection on run", async () => {
    apiMocks.createSubmission.mockResolvedValue({
      id: "sub-js-1",
      problem_id: "prob-1",
      problem_version_id: "ver-1",
      language_slug: "javascript",
      submission_kind: "run",
      source_code: "console.log(10);",
      status: "completed",
      verdict: "accepted",
      passed_tests: 1,
      total_tests: 1,
      execution_evidence: {},
      results: [],
      created_at: "2026-11-29T00:00:00Z",
    });

    render(
      <StudentAssignmentDetailClient
        accessToken="student-token"
        usePlainEditor
        initialDetail={{
          assignment: {
            assignment_id: "asgn-1",
            course_id: "course-1",
            course_code: "CS101",
            course_title: "Intro CS",
            title: "Lab 1",
            workflow_status: "not_started",
            due_at: null,
            max_marks: 10,
            max_attempts: 3,
            attempts_used: 0,
            problem_count: 1,
            allow_ai_hints: true,
            hint_limit: 2,
            allow_late_submissions: true,
            allow_resubmission_on_revision: true,
            is_overdue: false,
            is_late: false,
          },
          instructions_md: "Solve in Python or JavaScript.",
          grading_policy: "judge0_assisted_manual",
          problems: [
            {
              link_id: "link-1",
              problem_id: "prob-1",
              problem_version_id: "ver-1",
              version_number: 1,
              slug: "double-num",
              title: "Double Num",
              mode: "coding",
              difficulty: "beginner",
              ordinal: 1,
              points: 10,
            },
          ],
          attempts: [],
          grade: null,
          feedback: [],
          can_submit: true,
          submit_block_reason: null,
        }}
        problemsById={{
          "prob-1": {
            problem_id: "prob-1",
            version_id: "ver-1",
            version_number: 1,
            slug: "double-num",
            title: "Double Num",
            statement_md: "Double the input.",
            difficulty: "beginner",
            mode: "coding",
            topics: ["variables"],
            skills: ["variables"],
            prerequisites: [],
            learning_objectives: [],
            examples: [],
            time_limit_ms: 2000,
            memory_limit_kb: 131072,
            variants: [
              {
                language_slug: "python",
                display_name: "Python 3",
                monaco_language: "python",
                starter_code: "print(10)\n",
              },
              {
                language_slug: "javascript",
                display_name: "JavaScript",
                monaco_language: "javascript",
                starter_code: "console.log(10);\n",
              },
            ],
            public_test_cases: [],
            hidden_test_count: 1,
          },
        }}
      />,
    );

    fireEvent.change(screen.getByLabelText("Assignment programming language"), {
      target: { value: "javascript" },
    });
    fireEvent.click(screen.getByRole("button", { name: /run public tests/i }));

    await waitFor(() => {
      expect(apiMocks.createSubmission).toHaveBeenCalledWith(
        "student-token",
        expect.objectContaining({
          language_slug: "javascript",
          source_code: "console.log(10);\n",
        }),
      );
    });
  });

  it("CR-68: OnboardingForm in settings mode submits even when disabled full_name is empty", async () => {
    apiMocks.updateUserPreferences.mockResolvedValue({
      id: "u-1",
      email: "student@example.edu",
      full_name: "",
      roles: ["student"],
      onboarding_completed: true,
      preferences: {
        programming_experience: "beginner",
        preferred_language: "python",
        learning_goal: "university_coursework",
        daily_practice_minutes: 30,
        preferred_explanation_language: "en",
        starting_preference: "guided_beginner",
        recommended_entry_track: "foundation_lessons",
        recommendation_rationale: "Updated.",
      },
    });

    render(
      <OnboardingForm
        mode="settings"
        accessToken="student-token"
        initialUser={{
          id: "u-1",
          email: "student@example.edu",
          full_name: "",
          roles: ["student"],
          onboarding_completed: true,
          preferences: null,
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /save preferences/i }));

    await waitFor(() => {
      expect(apiMocks.updateUserPreferences).toHaveBeenCalledTimes(1);
    });
  });

  it("PR #16 CR4-06: NotificationCenter preserves filter & surfaces errors when open during token replacement", async () => {
    apiMocks.fetchNotifications
      .mockResolvedValueOnce({ items: [], unread_count: 1 })
      .mockResolvedValueOnce({ items: [], unread_count: 1 })
      .mockResolvedValueOnce({ items: [], unread_count: 1 })
      .mockRejectedValueOnce(new Error("Notification upstream down"));

    const { rerender } = render(
      <NotificationCenter accessToken="tok-1" activeRole="student" />,
    );

    await waitFor(() => {
      expect(apiMocks.fetchNotifications).toHaveBeenCalledTimes(1);
    });

    // Open panel and switch to Unread filter
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));
    await waitFor(() => {
      expect(apiMocks.fetchNotifications).toHaveBeenCalledTimes(2);
    });
    fireEvent.click(screen.getByRole("button", { name: /^unread/i }));
    await waitFor(() => {
      expect(apiMocks.fetchNotifications).toHaveBeenLastCalledWith(
        "tok-1",
        expect.objectContaining({ unread_only: true }),
      );
    });

    // Token refresh while panel is OPEN preserves unread_only=true and surfaces errors
    rerender(<NotificationCenter accessToken="tok-2" activeRole="student" />);
    await waitFor(() => {
      expect(apiMocks.fetchNotifications).toHaveBeenLastCalledWith(
        "tok-2",
        expect.objectContaining({ unread_only: true }),
      );
      expect(screen.getByText(/Notification upstream down/i)).toBeInTheDocument();
    });
  });

  it("PR #16 CR4-08: AdminProblemStudio locks authoring fields while loading while keeping New Problem active", async () => {
    let resolveDetail: ((val: unknown) => void) | undefined;
    apiMocks.fetchAdminProblemDetail.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDetail = resolve;
        }),
    );

    render(
      <AdminProblemStudio
        accessToken="admin-token"
        initialProblems={[
          {
            problem_id: "11111111-1111-1111-1111-111111111111",
            slug: "loading-test",
            latest_version_id: "22222222-2222-2222-2222-222222222222",
            latest_version_number: 1,
            title: "Loading Test",
            difficulty: "beginner",
            mode: "coding",
            status: "draft",
            topics: ["variables"],
            is_published: false,
            is_archived: false,
            updated_at: "2026-11-29T00:00:00Z",
          },
        ]}
        initialSelectedProblemId="11111111-1111-1111-1111-111111111111"
      />,
    );

    const titleInput = screen.getByLabelText("Title");
    const newBtn = screen.getByRole("button", { name: /New Problem/i });

    await waitFor(() => {
      expect(titleInput).toBeDisabled();
    });
    expect(newBtn).not.toBeDisabled();

    // Clicking New Problem cancels pending load and unlocks the authoring form
    fireEvent.click(newBtn);
    await waitFor(() => {
      expect(titleInput).not.toBeDisabled();
    });
    resolveDetail?.(null);
  });

  it("PR #16 CR4-09: ProblemBankClient Retry retries failed next-page vs failed refresh appropriately", async () => {
    const sampleProblem = {
      problem_id: "p-1",
      version_id: "ver-1",
      slug: "sum-two",
      title: "Sum Two",
      difficulty: "beginner" as const,
      mode: "coding" as const,
      topics: ["variables"],
      skills: ["variables"],
      supported_languages: ["python"],
      completion_status: "unattempted" as const,
      attempts_count: 0,
      is_recommended: false,
      estimated_minutes: 10,
      has_hints: true,
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    // 1. Background refresh failure triggers Retry -> refetch (offset=0)
    // 2. Next-page failure triggers Retry -> fetchNextPage (offset=1)
    apiMocks.fetchProblems
      .mockRejectedValueOnce(new Error("Refresh failed"))
      .mockResolvedValueOnce({ items: [sampleProblem], total: 2 })
      .mockRejectedValueOnce(new Error("Page 2 timeout"))
      .mockResolvedValueOnce({
        items: [
          {
            ...sampleProblem,
            problem_id: "p-2",
            slug: "sum-three",
            title: "Sum Three",
          },
        ],
        total: 2,
      });

    render(
      <QueryClientProvider client={queryClient}>
        <ProblemBankClient
          accessToken="student-token"
          initialProblems={[sampleProblem]}
          initialTotal={2}
        />
      </QueryClientProvider>,
    );

    // Background refresh fails first -> Retry calls refetch (offset=0)
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /Could not refresh problems: Refresh failed/i,
      );
    });
    fireEvent.click(screen.getByRole("button", { name: /^Retry$/i }));
    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
    expect(apiMocks.fetchProblems).toHaveBeenLastCalledWith(
      "student-token",
      expect.objectContaining({ offset: 0 }),
    );

    // Load More fails next -> Retry calls fetchNextPage (offset=1)
    fireEvent.click(screen.getByRole("button", { name: /Load More Problems/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /Could not load more problems: Page 2 timeout/i,
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /^Retry$/i }));
    await waitFor(() => {
      expect(screen.getByText("Sum Three")).toBeInTheDocument();
    });
    expect(apiMocks.fetchProblems).toHaveBeenLastCalledWith(
      "student-token",
      expect.objectContaining({ offset: 1 }),
    );
  });
});

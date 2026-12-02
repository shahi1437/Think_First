import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AdminDashboardClient } from "@/features/admin/admin-dashboard-client";
import { AuditAccessClient } from "@/features/admin/audit-access-client";
import { CurriculumManagerClient } from "@/features/admin/curriculum-manager-client";
import { DiagnosticsKnowledgeClient } from "@/features/admin/diagnostics-knowledge-client";
import { AdminProblemStudio } from "@/features/admin/problem-studio";
import { fetchAdminProblemDetail } from "@/lib/api-client";
import type { AdminDashboardOverview } from "@/types/admin";
import type { LearningTrackView } from "@/types/learning";
import type { AdminProblemDetail, AdminProblemListItem } from "@/types/problems";

function assertAccessibleFormControls(container: HTMLElement) {
  const controls = Array.from(
    container.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >("input, select, textarea"),
  );
  expect(controls.length).toBeGreaterThan(0);

  const seenIds = new Set<string>();
  for (const el of controls) {
    const id = el.getAttribute("id")?.trim() ?? "";
    const name = el.getAttribute("name")?.trim() ?? "";
    expect(id, `missing id on <${el.tagName.toLowerCase()}>`).not.toBe("");
    expect(name, `missing name on #${id}`).not.toBe("");
    expect(seenIds.has(id), `duplicate form control id #${id}`).toBe(false);
    seenIds.add(id);
    expect(el).toHaveAccessibleName();
  }
}

vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual("@/lib/api-client");
  return {
    ...actual,
    fetchAdminProblemDetail: vi.fn(),
    validateAdminProblem: vi.fn(),
  };
});

describe("Phase 8 Admin Dashboard & Advanced Studio", () => {
  it("renders real DB overview metrics, review queue, track coverage, and audit trail", () => {
    const overview: AdminDashboardOverview = {
      problems_total: 18,
      problems_published: 16,
      problems_draft: 1,
      problems_validated: 1,
      problems_in_review: 1,
      problems_approved: 0,
      problems_archived: 0,
      problems_intermediate_or_advanced: 12,
      lessons_published: 24,
      lessons_total: 24,
      diagnostic_published: 26,
      diagnostic_stretch_count: 8,
      knowledge_approved: 16,
      knowledge_total: 16,
      skill_nodes_count: 18,
      review_queue: [
        {
          problem_id: "00000000-0000-0000-0000-000000000111",
          version_id: "00000000-0000-0000-0000-000000000112",
          slug: "adv-graph-check",
          title: "Advanced BFS Hop Count",
          difficulty: "advanced",
          mode: "coding",
          status: "in_review",
          version_number: 2,
          updated_at: "2026-11-20T12:00:00Z",
        },
      ],
      track_coverage: [
        {
          track_slug: "intermediate",
          title_en: "Intermediate",
          title_bn: "ইন্টারমিডিয়েট ট্র্যাক",
          lesson_count: 8,
          problem_count: 6,
          focus_skills: ["searching_sorting", "dictionaries_strings"],
        },
      ],
      recent_audit_logs: [
        {
          id: "00000000-0000-0000-0000-000000000201",
          actor_user_id: "00000000-0000-0000-0000-000000000001",
          actor_email: "admin@thinkfirst.test",
          actor_name: "Lead Admin",
          action: "problem.published",
          target_type: "problem_version",
          target_id: "v1",
          metadata: {},
          request_id: "req-1",
          created_at: "2026-11-20T12:00:00Z",
        },
      ],
    };

    render(<AdminDashboardClient adminName="Lead Admin" overview={overview} />);

    expect(
      screen.getByText(/Curriculum & Assessment Control Center/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/12 Intermediate & Advanced/i)).toBeInTheDocument();
    expect(screen.getByText(/Advanced BFS Hop Count/i)).toBeInTheDocument();
    expect(screen.getByText(/problem.published/i)).toBeInTheDocument();
    expect(screen.getByText(/8 lessons/i)).toBeInTheDocument();
  });

  it("renders full governance controls and filters in Admin Problem Studio", () => {
    const items: AdminProblemListItem[] = [
      {
        problem_id: "00000000-0000-0000-0000-000000000301",
        slug: "inter-two-sum-pairs",
        latest_version_id: "00000000-0000-0000-0000-000000000302",
        latest_version_number: 1,
        title: "Two-Sum Pair Count in O(n)",
        difficulty: "intermediate",
        track_slug: "intermediate",
        mode: "coding",
        status: "published",
        topics: ["dictionaries"],
        is_published: true,
        is_archived: false,
        updated_at: "2026-11-20T12:00:00Z",
      },
    ];

    render(
      <AdminProblemStudio accessToken="token-123" initialProblems={items} />,
    );

    expect(
      screen.getByText(/Author, Validate, Review & Publish Problems/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Two-Sum Pair Count in O\(n\)/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Submit Review/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reject/i })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Publish$/i }),
    ).toBeInTheDocument();
  });

  it("ensures every Admin form control has unique id, name, and accessible label", async () => {
    const items: AdminProblemListItem[] = [
      {
        problem_id: "00000000-0000-0000-0000-000000000301",
        slug: "inter-two-sum-pairs",
        latest_version_id: "00000000-0000-0000-0000-000000000302",
        latest_version_number: 1,
        title: "Two-Sum Pair Count in O(n)",
        difficulty: "intermediate",
        track_slug: "intermediate",
        mode: "coding",
        status: "in_review",
        topics: ["dictionaries"],
        is_published: false,
        is_archived: false,
        updated_at: "2026-11-20T12:00:00Z",
      },
    ];

    const detail: AdminProblemDetail = {
      problem_id: items[0].problem_id,
      version_id: items[0].latest_version_id,
      version_number: 1,
      slug: items[0].slug,
      title: items[0].title,
      statement_md: "Count pairs summing to target.",
      difficulty: "intermediate",
      track_slug: "intermediate",
      mode: "coding",
      status: "in_review",
      is_archived: false,
      topics: ["dictionaries"],
      skills: ["hashing"],
      prerequisites: [],
      learning_objectives: ["Use hash maps in O(n)"],
      examples: [{ input: "3 5\n1 2 3", output: "1", explanation: "2+3=5" }],
      time_limit_ms: 2000,
      memory_limit_kb: 131072,
      variants: [
        {
          id: "var-py",
          language_slug: "python",
          starter_code: "print(0)\n",
          reference_solution: "print(1)\n",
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
          name: "Sample",
          input_data: "3 5\n1 2 3",
          expected_output: "1",
          is_hidden: false,
          weight: 1,
        },
      ],
      reviews: [],
      assigned_courses_count: 0,
      validated_at: null,
      published_at: null,
    };
    vi.mocked(fetchAdminProblemDetail).mockResolvedValueOnce(detail);

    const studio = render(
      <AdminProblemStudio accessToken="token-123" initialProblems={items} />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Two-Sum Pair Count in O\(n\)/i }),
    );
    const rejectBtn = screen.getByRole("button", { name: /Reject/i });
    await waitFor(() => {
      expect(rejectBtn).toBeEnabled();
    });
    fireEvent.click(rejectBtn);
    expect(
      studio.container.querySelector("#problem-reject-notes"),
    ).toBeInTheDocument();
    assertAccessibleFormControls(studio.container);
    studio.unmount();

    const audit = render(
      <AuditAccessClient
        accessToken="token-123"
        initialUsers={[]}
        initialLogs={[]}
      />,
    );
    assertAccessibleFormControls(audit.container);
    audit.unmount();

    const tracks: LearningTrackView[] = [
      {
        slug: "intermediate",
        title_en: "Intermediate",
        title_bn: "ইন্টারমিডিয়েট",
        summary_en: "Core algorithms and data structures.",
        summary_bn: "মূল অ্যালগরিদম।",
        target_audience_en: "University learners preparing for DSA.",
        target_audience_bn: "বিশ্ববিদ্যালয়ের শিক্ষার্থীরা।",
        recommended_focus_skills: ["arrays", "hashing"],
        display_order: 3,
      },
    ];
    const curriculum = render(
      <CurriculumManagerClient
        accessToken="token-123"
        initialTracks={tracks}
        initialLessons={[]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Edit$/i }));
    assertAccessibleFormControls(curriculum.container);
    curriculum.unmount();

    const diagnostics = render(
      <DiagnosticsKnowledgeClient
        accessToken="token-123"
        initialQuestions={[]}
        initialKnowledgeDocs={[]}
      />,
    );
    assertAccessibleFormControls(diagnostics.container);
    diagnostics.unmount();
  });
});

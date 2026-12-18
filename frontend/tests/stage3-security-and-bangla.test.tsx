import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceHeader } from "@/features/workspace/workspace-header";
import { I18nProvider } from "@/i18n/provider";
import { parseErrorResponse } from "@/lib/api/core";
import type { StudentProblemDetail } from "@/types/problems";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const sampleProblem: StudentProblemDetail = {
  problem_id: "prob-1",
  slug: "fix-sum",
  version_id: "ver-1",
  version_number: 1,
  title: "Fix Sum",
  mode: "debugging",
  difficulty: "beginner",
  statement_md: "Fix the sum function.",
  topics: [],
  skills: [],
  prerequisites: [],
  learning_objectives: [],
  examples: [],
  time_limit_ms: 2000,
  memory_limit_kb: 262144,
  variants: [],
  public_test_cases: [],
  hidden_test_count: 1,
};

describe("Stage 3: WorkspaceHeader Bangla & localized server errors", () => {
  afterEach(() => {
    document.cookie = "tf_lang=; Max-Age=0; path=/";
  });

  it("renders Bangla phone tabs and debugging step labels in WorkspaceHeader when locale is bn", () => {
    render(
      <I18nProvider initialLocale="bn">
        <WorkspaceHeader
          problem={sampleProblem}
          isDebugging={true}
          executionStatus={null}
          refreshingRunnerStatus={false}
          onRefreshRunnerStatus={() => {}}
          hasAcceptedSubmit={false}
          transferChallenge={null}
          debuggingSteps={[
            { label: "Understand", done: true },
            { label: "Predict", done: false },
            { label: "Run", done: false },
            { label: "Investigate", done: false },
            { label: "Explain", done: false },
            { label: "Fix", done: false },
            { label: "Verify", done: false },
          ]}
          mobileTab="problem"
          onSelectMobileTab={() => {}}
          onOpenTransferVerify={() => {}}
        />
      </I18nProvider>,
    );

    // Phone tab labels in Bangla
    expect(screen.getByRole("tab", { name: "সমস্যা" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "এডিটর" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "ফলাফল" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "AI সহকারী" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "একা" })).toBeInTheDocument();

    // Debugging step labels in Bangla
    expect(screen.getByText("বোঝো")).toBeInTheDocument();
    expect(screen.getByText("অনুমান")).toBeInTheDocument();
    expect(screen.getByText("ঠিক করো")).toBeInTheDocument();
    expect(screen.getByText("যাচাই")).toBeInTheDocument();
  });

  it("translates backend server errors into Bangla when tf_lang=bn cookie is active", async () => {
    document.cookie = "tf_lang=bn; path=/";
    const resp = new Response(
      JSON.stringify({
        code: "STUDY_GROUP_FULL",
        message: "Study group is full.",
      }),
      { status: 409, headers: { "Content-Type": "application/json" } },
    );
    const err = await parseErrorResponse(resp);
    expect(err.code).toBe("STUDY_GROUP_FULL");
    expect(err.message).toContain("স্টাডি গ্রুপের সর্বোচ্চ সদস্য সংখ্যা পূর্ণ");

    // In English mode, preserves server English message
    document.cookie = "tf_lang=en; path=/";
    const enResp = new Response(
      JSON.stringify({
        code: "STUDY_GROUP_FULL",
        message: "Study group is full.",
      }),
      { status: 409, headers: { "Content-Type": "application/json" } },
    );
    const enErr = await parseErrorResponse(enResp);
    expect(enErr.message).toBe("Study group is full.");
  });
});

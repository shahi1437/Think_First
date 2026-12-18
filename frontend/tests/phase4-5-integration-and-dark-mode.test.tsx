import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CodingWorkspace } from "@/features/workspace/coding-workspace";
import { I18nProvider } from "@/i18n/provider";
import type { StudentProblemDetail } from "@/types/problems";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/student/problems/p1",
}));

function makeProblem(languageSlug: "python" | "javascript"): StudentProblemDetail {
  return {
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
        language_slug: languageSlug,
        display_name: languageSlug === "python" ? "Python 3" : "JavaScript",
        monaco_language: languageSlug,
        starter_code:
          languageSlug === "python" ? "print(1 + 2)\n" : "console.log(1 + 2);\n",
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
}

describe("Phase 4 & 5: CodingWorkspace BrowserPythonRunner integration & Dark Mode", () => {
  it("mounts BrowserPythonRunner inside CodingWorkspace for Python problems", () => {
    render(
      <I18nProvider initialLocale="en">
        <CodingWorkspace
          accessToken="tok"
          problem={makeProblem("python")}
          initialSubmissions={[]}
          initialRevisions={[]}
          usePlainEditor
        />
      </I18nProvider>,
    );

    expect(
      screen.getByRole("button", { name: /run in browser \(practice\)/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/official submit always grades on the server/i),
    ).toBeInTheDocument();
  });

  it("hides BrowserPythonRunner for non-Python problems", () => {
    render(
      <I18nProvider initialLocale="en">
        <CodingWorkspace
          accessToken="tok"
          problem={makeProblem("javascript")}
          initialSubmissions={[]}
          initialRevisions={[]}
          usePlainEditor
        />
      </I18nProvider>,
    );

    expect(
      screen.queryByRole("button", { name: /run in browser/i }),
    ).not.toBeInTheDocument();
  });

  it("includes extended dark-mode harmony selectors in globals.css", () => {
    const cssPath = path.resolve(process.cwd(), "src/app/globals.css");
    const css = readFileSync(cssPath, "utf-8");

    expect(css).toContain('html.dark [role="dialog"] [class~="bg-white"]');
    expect(css).toContain('[class~="border-slate-200/80"]');
    expect(css).toContain('[class~="bg-indigo-50/25"]');
    expect(css).toContain('[class~="bg-amber-50/50"]');
    expect(css).toContain('[class~="hover:bg-rose-100/60"]');
  });
});

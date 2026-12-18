import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProblemQaPanel } from "@/features/workspace/problem-qa-panel";
import { I18nProvider } from "@/i18n/provider";

describe("Stage 6.2: Problem Q&A Panel (spoiler, report, block)", () => {
  it("hides spoiler comments until revealed and supports report/block actions in Bangla", () => {
    const onReport = vi.fn().mockResolvedValue(undefined);
    const onBlock = vi.fn().mockResolvedValue(undefined);
    const onPost = vi.fn().mockResolvedValue(undefined);

    render(
      <I18nProvider initialLocale="bn">
        <ProblemQaPanel
          comments={[
            {
              id: "c1",
              problem_id: "p1",
              author_user_id: "u2",
              author_display_name: "Rafi",
              body: "Use modulo 4 to check window seats!",
              is_spoiler: true,
              is_own: false,
              created_at: "2026-12-17T10:00:00Z",
            },
          ]}
          onPost={onPost}
          onReport={onReport}
          onBlockUser={onBlock}
        />
      </I18nProvider>,
    );

    expect(
      screen.queryByText("Use modulo 4 to check window seats!"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "স্পয়লার দেখুন" }));
    expect(
      screen.getByText("Use modulo 4 to check window seats!"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "রিপোর্ট" }));
    expect(onReport).toHaveBeenCalledWith(
      "c1",
      "Inappropriate or unflagged spoiler",
    );

    fireEvent.click(screen.getByRole("button", { name: "ব্লক" }));
    expect(onBlock).toHaveBeenCalledWith("u2");
  });
});

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SafetyReports } from "@/features/admin/safety-reports";

afterEach(() => vi.unstubAllGlobals());

it("closes a reported group, then removes the report from the list", async () => {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
      const body =
        init?.method === "POST"
          ? {}
          : [
              {
                id: "r1",
                status: "open",
                reason: "Rude name",
                reporter_name: "Amina",
                target_user_id: null,
                target_user_name: null,
                group_id: "g1",
                group_name: "Loops",
                created_at: "2026-12-16T10:00:00Z",
              },
            ];
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  render(<SafetyReports accessToken="token" />);
  expect(await screen.findByText("Group: Loops")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close this group" }));
  await waitFor(() => expect(screen.getByText("No reports here.")).toBeTruthy());
  expect(calls.slice(-2)).toEqual([
    "POST /api/v1/social/study-groups/g1/moderate",
    "POST /api/v1/social/reports/r1/resolve",
  ]);
});

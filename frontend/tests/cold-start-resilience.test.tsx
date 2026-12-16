import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ColdStartBanner } from "@/components/cold-start-banner";
import {
  clearApiClientTokenCache,
  createSubmission,
  fetchBackendConnectivity,
} from "@/lib/api-client";
import { resetColdStartStore } from "@/lib/api/cold-start-store";

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return { ...actual, isSupabaseConfigured: () => false };
});

describe("Phase 1 cold-start banner & safe GET backoff", () => {
  beforeEach(() => {
    clearApiClientTokenCache();
    resetColdStartStore();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetColdStartStore();
  });

  it("retries safe GET up to 6 attempts with backoff and displays + clears the bilingual banner", async () => {
    render(<ColdStartBanner />);
    expect(screen.queryByTestId("cold-start-banner")).not.toBeInTheDocument();

    let metaAttempts = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/v1/meta")) {
        metaAttempts += 1;
        if (metaAttempts < 5) {
          return new Response(JSON.stringify({ message: "Waking up" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            service: "CodeMentor AI API",
            api_version: "v1",
            app_version: "0.1.0",
            environment: "production",
            request_id: "req-ok",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          status: "ok",
          service: "CodeMentor AI API",
          version: "0.1.0",
          database: "ok",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const promise = fetchBackendConnectivity();

    // First attempt returns 503 immediately -> triggers waking state for attempt 2/6
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByTestId("cold-start-banner")).toBeInTheDocument();
    expect(screen.getByText(/Server is waking up/i)).toBeInTheDocument();
    expect(screen.getByText(/সার্ভার চালু হচ্ছে/)).toBeInTheDocument();

    // Advance through remaining retries up to attempt 5
    await act(async () => {
      await vi.advanceTimersByTimeAsync(25_000);
    });
    const result = await promise;

    expect(metaAttempts).toBe(5);
    expect(result.meta.environment).toBe("production");
    expect(screen.queryByTestId("cold-start-banner")).not.toBeInTheDocument();
  });

  it("shows waking banner when a single request exceeds 3 seconds and hides it on success", async () => {
    render(<ColdStartBanner />);

    let resolveFetch!: (res: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/v1/meta")) {
        return new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        });
      }
      return new Response(
        JSON.stringify({
          status: "ok",
          service: "CodeMentor AI API",
          version: "0.1.0",
          database: "ok",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const promise = fetchBackendConnectivity();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_900);
    });
    expect(screen.queryByTestId("cold-start-banner")).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(screen.getByTestId("cold-start-banner")).toBeInTheDocument();

    await act(async () => {
      resolveFetch(
        new Response(
          JSON.stringify({
            service: "CodeMentor AI API",
            api_version: "v1",
            app_version: "0.1.0",
            environment: "production",
            request_id: "req-slow-ok",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      await promise;
    });

    expect(screen.queryByTestId("cold-start-banner")).not.toBeInTheDocument();
  });

  it("stops retrying safe GET after 6 attempts and never auto-retries mutating POST", async () => {
    let getAttempts = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/v1/meta")) {
        getAttempts += 1;
      }
      return new Response(JSON.stringify({ message: "Still waking" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    });

    const getPromise = fetchBackendConnectivity();
    const caught = getPromise.catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(40_000);
    const err = await caught;
    expect(err).toBeInstanceOf(Error);
    expect(getAttempts).toBe(6);

    fetchMock.mockClear();
    await expect(
      createSubmission("token-1", {
        problem_id: "prob-1",
        language_slug: "python",
        submission_kind: "run",
        source_code: "print(1)",
      }),
    ).rejects.toThrow("Still waking");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

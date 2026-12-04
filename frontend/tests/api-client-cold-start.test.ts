import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearApiClientTokenCache,
  createSubmission,
  fetchBackendConnectivity,
  verifyLoginPortal,
} from "@/lib/api-client";

describe("api-client Render cold-start resilience", () => {
  beforeEach(() => {
    clearApiClientTokenCache();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("retries idempotent GET once on transient 503 during Render cold start", async () => {
    let metaAttempts = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/v1/meta")) {
        metaAttempts += 1;
        if (metaAttempts === 1) {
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
            request_id: "req-1",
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
    await vi.advanceTimersByTimeAsync(2_500);
    const result = await promise;

    expect(metaAttempts).toBe(2);
    expect(result.meta.environment).toBe("production");
    expect(result.readiness.database).toBe("ok");
    expect(fetchMock).toHaveBeenCalled();
  });

  it("never auto-retries mutating POST requests on 503", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          code: "EXECUTION_SERVICE_UNAVAILABLE",
          message: "Execution worker busy",
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(
      createSubmission("token-123", {
        problem_id: "prob-1",
        language_slug: "python",
        submission_kind: "run",
        source_code: "print(1)",
      }),
    ).rejects.toThrow("Execution worker busy");

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries portal verification once on transient 503 during Render cold start", async () => {
    let attempts = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response(JSON.stringify({ message: "Waking up" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          id: "teacher-1",
          email: "teacher@example.edu",
          full_name: "Teacher",
          roles: ["teacher"],
          onboarding_completed: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const promise = verifyLoginPortal(
      "session-token",
      "teacher",
      "https://api.example.test",
    );
    await vi.advanceTimersByTimeAsync(2_500);

    await expect(promise).resolves.toMatchObject({ roles: ["teacher"] });
    expect(attempts).toBe(2);
  });
});

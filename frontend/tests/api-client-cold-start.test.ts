import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearApiClientTokenCache,
  createSubmission,
  diagnoseSubmission,
  fetchBackendConnectivity,
  sendMentorTurn,
  startOrResumeMentorSession,
  verifyLoginPortal,
} from "@/lib/api-client";

const mockGetSession = vi.hoisted(() => vi.fn());
const mockRefreshSession = vi.hoisted(() => vi.fn());

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return { ...actual, isSupabaseConfigured: () => true };
});

vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => ({
    auth: {
      getSession: mockGetSession,
      refreshSession: mockRefreshSession,
    },
  }),
}));

function makeJwt(subject: string, expSeconds?: number, issuedAt = 1): string {
  const claims: Record<string, unknown> = { sub: subject, iat: issuedAt };
  if (typeof expSeconds === "number") {
    claims.exp = expSeconds;
  }
  const payload = btoa(JSON.stringify(claims))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  return `header.${payload}.signature`;
}

const sampleMentorSession = {
  id: "11111111-1111-4111-8111-111111111111",
  problem_id: "22222222-2222-4222-8222-222222222222",
  problem_version_id: "33333333-3333-4333-8333-333333333333",
  latest_submission_id: "44444444-4444-4444-8444-444444444444",
  current_state: "asking_question",
  explanation_language: "en",
  learner_level: "beginner",
  hints_used: 0,
  max_hints: 3,
  provider_mode: "deterministic_fallback",
  latest_diagnosis: null,
  latest_citations: [],
  turns: [],
  transfer_unlocked: false,
  verification_link_id: null,
  created_at: "2026-12-08T00:00:00Z",
  updated_at: "2026-12-08T00:00:00Z",
};

const sampleDiagnosis = {
  id: "55555555-5555-4555-8555-555555555555",
  submission_id: "44444444-4444-4444-8444-444444444444",
  model_version: "error_classifier_v1",
  predicted_error_code: "loop_boundary_error",
  predicted_display_name: "Loop Boundary / Off-By-One Error",
  confidence: 0.82,
  is_low_confidence: false,
  uncertainty_note: "",
  top_candidates: [],
};

describe("api-client Render cold-start resilience", () => {
  beforeEach(() => {
    clearApiClientTokenCache();
    mockGetSession.mockReset();
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    mockRefreshSession.mockReset();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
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

  it("refreshes a same-user session once after portal verification returns 401", async () => {
    const makeToken = (subject: string, issuedAt: number) => {
      const payload = btoa(JSON.stringify({ sub: subject, iat: issuedAt }))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");
      return `header.${payload}.signature`;
    };
    const originalToken = makeToken("teacher-user", 1);
    const refreshedToken = makeToken("teacher-user", 2);
    const authorizationHeaders: string[] = [];
    const attemptedTokens: string[] = [];
    mockRefreshSession.mockResolvedValue({
      data: { session: { access_token: refreshedToken } },
      error: null,
    });
    vi.stubGlobal("window", {});
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      authorizationHeaders.push(
        new Headers(init?.headers).get("Authorization") ?? "",
      );
      if (authorizationHeaders.length === 1) {
        return new Response(JSON.stringify({ message: "Invalid token" }), {
          status: 401,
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

    await expect(
      verifyLoginPortal(
        originalToken,
        "teacher",
        "https://api.example.test",
        (token) => attemptedTokens.push(token),
      ),
    ).resolves.toMatchObject({ roles: ["teacher"] });

    expect(mockRefreshSession).toHaveBeenCalledOnce();
    expect(authorizationHeaders).toEqual([
      `Bearer ${originalToken}`,
      `Bearer ${refreshedToken}`,
    ]);
    expect(attemptedTokens).toEqual([originalToken, refreshedToken]);
  });

  it("reports the refreshed token when its verification retry is rejected", async () => {
    const makeToken = (subject: string, issuedAt: number) => {
      const payload = btoa(JSON.stringify({ sub: subject, iat: issuedAt }))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");
      return `header.${payload}.signature`;
    };
    const originalToken = makeToken("teacher-user", 1);
    const refreshedToken = makeToken("teacher-user", 2);
    const attemptedTokens: string[] = [];
    mockRefreshSession.mockResolvedValue({
      data: { session: { access_token: refreshedToken } },
      error: null,
    });
    vi.stubGlobal("window", {});
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "Invalid token" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(
      verifyLoginPortal(
        originalToken,
        "teacher",
        "https://api.example.test",
        (token) => attemptedTokens.push(token),
      ),
    ).rejects.toMatchObject({ status: 401 });

    expect(attemptedTokens).toEqual([originalToken, refreshedToken]);
  });

  it("does not retry portal verification with a token for another user", async () => {
    const makeToken = (subject: string) => {
      const payload = btoa(JSON.stringify({ sub: subject }))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");
      return `header.${payload}.signature`;
    };
    const originalToken = makeToken("teacher-user");
    const otherUserToken = makeToken("different-user");
    mockRefreshSession.mockResolvedValue({
      data: { session: { access_token: otherUserToken } },
      error: null,
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "Invalid token" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("window", {});

    await expect(
      verifyLoginPortal(
        originalToken,
        "teacher",
        "https://api.example.test",
      ),
    ).rejects.toMatchObject({ status: 401 });

    expect(mockRefreshSession).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe("api-client AI Mentor token freshness & safe 401 refresh", () => {
  beforeEach(() => {
    clearApiClientTokenCache();
    mockGetSession.mockReset();
    mockRefreshSession.mockReset();
    vi.stubGlobal("window", {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("uses a newer valid browser session token for AI Mentor session creation without calling refreshSession", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const stalePropToken = makeJwt("student-1", nowSec - 120, 1);
    const currentSessionToken = makeJwt("student-1", nowSec + 1800, 2);
    const sentAuthHeaders: string[] = [];

    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: currentSessionToken,
          expires_at: nowSec + 1800,
        },
      },
      error: null,
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      sentAuthHeaders.push(new Headers(init?.headers).get("Authorization") ?? "");
      return new Response(JSON.stringify(sampleMentorSession), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    });

    const session = await startOrResumeMentorSession(
      stalePropToken,
      {
        problem_id: sampleMentorSession.problem_id,
        submission_id: sampleMentorSession.latest_submission_id,
      },
      "https://api.example.test",
    );

    expect(session.id).toBe(sampleMentorSession.id);
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(sentAuthHeaders).toEqual([`Bearer ${currentSessionToken}`]);
  });

  it("proactively refreshes expiring tokens and deduplicates concurrent AI Mentor POST refreshes", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const expiringToken = makeJwt("student-1", nowSec + 20, 1);
    const refreshedToken = makeJwt("student-1", nowSec + 3600, 2);
    const sentAuthHeaders: string[] = [];

    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: expiringToken,
          expires_at: nowSec + 20,
        },
      },
      error: null,
    });
    mockRefreshSession.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                data: { session: { access_token: refreshedToken } },
                error: null,
              }),
            15,
          ),
        ),
    );
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      sentAuthHeaders.push(new Headers(init?.headers).get("Authorization") ?? "");
      const url = String(input);
      if (url.includes("/diagnose/")) {
        return new Response(JSON.stringify(sampleDiagnosis), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          ...sampleMentorSession,
          hints_used: 1,
          current_state: "giving_hint",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const [diagnosis, hintSession] = await Promise.all([
      diagnoseSubmission(
        expiringToken,
        sampleDiagnosis.submission_id,
        "https://api.example.test",
      ),
      sendMentorTurn(
        expiringToken,
        sampleMentorSession.id,
        {
          action: "request_hint",
          requested_hint_level: 1,
        },
        "https://api.example.test",
      ),
    ]);

    expect(diagnosis.predicted_error_code).toBe("loop_boundary_error");
    expect(hintSession.hints_used).toBe(1);
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(sentAuthHeaders).toEqual([
      `Bearer ${refreshedToken}`,
      `Bearer ${refreshedToken}`,
    ]);
  });

  it("never sends an expired cached token when refresh fails or returns a different user", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const expiredToken = makeJwt("student-1", nowSec - 60, 1);
    const differentUserToken = makeJwt("student-2", nowSec + 3600, 2);

    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: expiredToken,
          expires_at: nowSec - 60,
        },
      },
      error: null,
    });
    mockRefreshSession.mockResolvedValue({
      data: { session: { access_token: differentUserToken } },
      error: null,
    });
    const fetchMock = vi.spyOn(globalThis, "fetch");

    await expect(
      startOrResumeMentorSession(
        expiredToken,
        { problem_id: sampleMentorSession.problem_id },
        "https://api.example.test",
      ),
    ).rejects.toMatchObject({ status: 401, code: "SESSION_EXPIRED" });

    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows at most one safe retry on pre-handler 401 UNAUTHORIZED for AI Mentor diagnosis and hint POSTs, and never retries 503", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const validToken = makeJwt("student-1", nowSec + 900, 1);
    const refreshedToken = makeJwt("student-1", nowSec + 3600, 2);
    const sentAuthHeaders: string[] = [];

    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: validToken,
          expires_at: nowSec + 900,
        },
      },
      error: null,
    });
    mockRefreshSession.mockResolvedValue({
      data: { session: { access_token: refreshedToken } },
      error: null,
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      sentAuthHeaders.push(new Headers(init?.headers).get("Authorization") ?? "");
      if (sentAuthHeaders.length === 1) {
        return new Response(
          JSON.stringify({
            code: "UNAUTHORIZED",
            message: "Authentication token validation failed.",
          }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          ...sampleMentorSession,
          hints_used: 2,
          current_state: "giving_hint",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const updated = await sendMentorTurn(
      validToken,
      sampleMentorSession.id,
      { action: "request_hint", requested_hint_level: 2 },
      "https://api.example.test",
    );

    expect(updated.hints_used).toBe(2);
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(sentAuthHeaders).toEqual([
      `Bearer ${validToken}`,
      `Bearer ${refreshedToken}`,
    ]);

    // Confirm AI Mentor POST NEVER blindly retries on 503
    const fetch503Mock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          code: "MENTOR_UNAVAILABLE",
          message: "Mentor temporarily unavailable",
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      ),
    );
    fetch503Mock.mockClear();
    await expect(
      startOrResumeMentorSession(
        validToken,
        { problem_id: sampleMentorSession.problem_id },
        "https://api.example.test",
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(fetch503Mock).toHaveBeenCalledTimes(1);
  });
});

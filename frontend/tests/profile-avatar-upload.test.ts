import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  refreshSession: vi.fn(),
}));

vi.mock("@/lib/env", () => ({
  publicEnv: { NEXT_PUBLIC_API_BASE_URL: "https://api.example.test" },
  isSupabaseConfigured: () => true,
}));

vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => ({
    auth: { refreshSession: mocks.refreshSession },
  }),
}));

import {
  ApiClientError,
  BackendUnavailableError,
  clearApiClientTokenCache,
  requestPrivateProfile,
  uploadPrivateProfileAvatar,
} from "@/lib/api-client";

interface XhrResponse {
  status: number;
  statusText: string;
  body: string;
}

let xhrResponses: XhrResponse[];

class MockXmlHttpRequest extends EventTarget {
  static latest: MockXmlHttpRequest | null = null;
  readonly upload = new EventTarget();
  timeout = 0;
  status = 200;
  statusText = "OK";
  responseText = "";
  open = vi.fn();
  setRequestHeader = vi.fn();

  constructor() {
    super();
    MockXmlHttpRequest.latest = this;
    const response = xhrResponses.shift() ?? {
      status: 201,
      statusText: "Created",
      body: JSON.stringify({ avatar_path: "user/avatar.webp", signed_url: null }),
    };
    this.status = response.status;
    this.statusText = response.statusText;
    this.responseText = response.body;
  }

  send = vi.fn(() => {
    const progress = new Event("progress");
    Object.defineProperties(progress, {
      lengthComputable: { value: true },
      loaded: { value: 3 },
      total: { value: 4 },
    });
    this.upload.dispatchEvent(progress);
    this.dispatchEvent(new Event("load"));
  });
}

function jwt(subject: string, marker: string): string {
  const payload = btoa(JSON.stringify({ sub: subject, marker }));
  return `eyJhbGciOiJub25lIn0.${payload}.signature`;
}

beforeEach(() => {
  vi.clearAllMocks();
  xhrResponses = [];
  clearApiClientTokenCache();
  vi.stubGlobal("XMLHttpRequest", MockXmlHttpRequest);
});

describe("private profile mutations", () => {
  it("reports measured upload progress and returns the saved avatar", async () => {
    const progress = vi.fn();
    const file = new File(["photo"], "avatar.webp", { type: "image/webp" });

    await expect(uploadPrivateProfileAvatar("session-token", file, progress)).resolves.toEqual({
      avatar_path: "user/avatar.webp",
      signed_url: null,
    });

    expect(progress).toHaveBeenCalledWith(75);
    expect(MockXmlHttpRequest.latest?.open).toHaveBeenCalledWith(
      "POST",
      "https://api.example.test/api/v1/users/me/profile/avatar",
    );
    expect(MockXmlHttpRequest.latest?.setRequestHeader).toHaveBeenCalledWith(
      "Authorization",
      "Bearer session-token",
    );
    expect(MockXmlHttpRequest.latest?.send).toHaveBeenCalledWith(file);
  });

  it("preserves server upload errors", async () => {
    xhrResponses = [{
      status: 413,
      statusText: "Payload Too Large",
      body: JSON.stringify({
        code: "INVALID_AVATAR",
        message: "Choose an image no larger than 2 MB.",
      }),
    }];
    const file = new File(["photo"], "avatar.webp", { type: "image/webp" });

    await expect(uploadPrivateProfileAvatar("session-token", file)).rejects.toMatchObject({
      name: "ApiClientError",
      message: "Choose an image no larger than 2 MB.",
      status: 413,
      code: "INVALID_AVATAR",
    });
  });

  it("retries a profile mutation once with a refreshed token for the same account", async () => {
    const currentToken = jwt("user-1", "current");
    const refreshedToken = jwt("user-1", "refreshed");
    xhrResponses = [
      { status: 401, statusText: "Unauthorized", body: "{}" },
      {
        status: 201,
        statusText: "Created",
        body: JSON.stringify({ avatar_path: "user-1/avatar.webp", signed_url: null }),
      },
    ];
    mocks.refreshSession.mockResolvedValue({
      data: { session: { access_token: refreshedToken } },
      error: null,
    });
    const file = new File(["photo"], "avatar.webp", { type: "image/webp" });

    await expect(uploadPrivateProfileAvatar(currentToken, file)).resolves.toMatchObject({
      avatar_path: "user-1/avatar.webp",
    });

    expect(mocks.refreshSession).toHaveBeenCalledOnce();
    expect(MockXmlHttpRequest.latest?.setRequestHeader).toHaveBeenCalledWith(
      "Authorization",
      `Bearer ${refreshedToken}`,
    );
  });

  it("retries a profile PATCH with a refreshed token but never retries a network failure", async () => {
    const currentToken = jwt("user-1", "current");
    const refreshedToken = jwt("user-1", "refreshed");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        full_name: "Ada",
        email: "ada@example.test",
        portal: "student",
        authorized_instructor: false,
        account_created_at: "2026-01-01T00:00:00Z",
        completion_percent: 20,
        learning_preferences: null,
        common: {},
        student: {},
        teacher: null,
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    mocks.refreshSession.mockResolvedValue({
      data: { session: { access_token: refreshedToken } },
      error: null,
    });

    await requestPrivateProfile(currentToken, "student", {
      update: { full_name: "Ada" },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(mocks.refreshSession).toHaveBeenCalledOnce();

    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network unavailable")));
    await expect(requestPrivateProfile(currentToken, "student", {
      update: { full_name: "Ada" },
    })).rejects.toBeInstanceOf(BackendUnavailableError);
    expect(mocks.refreshSession).not.toHaveBeenCalled();
  });

  it("rejects a refreshed token for a different account", async () => {
    const currentToken = jwt("user-1", "current");
    const otherAccountToken = jwt("user-2", "refreshed");
    xhrResponses = [{ status: 401, statusText: "Unauthorized", body: "{}" }];
    mocks.refreshSession.mockResolvedValue({
      data: { session: { access_token: otherAccountToken } },
      error: null,
    });
    const file = new File(["photo"], "avatar.webp", { type: "image/webp" });

    await expect(uploadPrivateProfileAvatar(currentToken, file)).rejects.toBeInstanceOf(
      ApiClientError,
    );

    expect(MockXmlHttpRequest.latest?.send).toHaveBeenCalledOnce();
  });
});

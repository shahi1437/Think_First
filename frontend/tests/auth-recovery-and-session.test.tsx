import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as authCallbackGet } from "@/app/auth/callback/route";
import { AuthSessionSync } from "@/components/auth-session-sync";
import { LogoutButton } from "@/components/logout-button";
import { ForgotPasswordForm } from "@/features/auth/forgot-password-form";
import { formatAuthError, LoginForm } from "@/features/auth/login-form";
import { ResetPasswordForm } from "@/features/auth/reset-password-form";
import { ApiClientError, BackendUnavailableError } from "@/lib/api-client";
import {
  AUTH_LOGOUT_STORAGE_KEY,
  buildAuthCallbackUrl,
  formatRecoveryOtpError,
  formatRecoveryRequestError,
  mapAuthPageError,
  sanitizeCallbackNextPath,
  setAccountDeletionRedirectPending,
} from "@/lib/auth/auth-helpers";
import { proxy } from "@/proxy";

const pushMock = vi.fn();
const replaceMock = vi.fn();
const refreshMock = vi.fn();

const mockSignInWithPassword = vi.fn();
const mockGetSession = vi.fn();
const mockGetUser = vi.fn();
const mockSignOut = vi.fn();
const mockResend = vi.fn();
const mockResetPasswordForEmail = vi.fn();
const mockVerifyOtp = vi.fn();
const mockExchangeCodeForSession = vi.fn();
const mockSetSession = vi.fn();
const mockUpdateUser = vi.fn();
const mockOnAuthStateChange = vi.fn();

const mockServerVerifyOtp = vi.fn();
const mockServerExchangeCode = vi.fn();
const mockServerGetSession = vi.fn();
const mockServerGetUser = vi.fn();

const mockFetchCurrentUser = vi.fn();
const mockVerifyLoginPortal = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    refresh: refreshMock,
  }),
}));

vi.mock("@/lib/env", () => ({
  publicEnv: {
    NEXT_PUBLIC_APP_URL: "https://think-first-pi.vercel.app",
    NEXT_PUBLIC_API_BASE_URL: "https://codementor-ai-backend-6sbr.onrender.com",
    NEXT_PUBLIC_SUPABASE_URL: "https://vsmrwfoqqjvomtjpypyv.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-public-anon-key-value-123456",
  },
  isSupabaseConfigured: () => true,
  normalizeBaseUrl: (raw: string) => raw.trim().replace(/\/+$/, ""),
}));

vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => ({
    auth: {
      signInWithPassword: mockSignInWithPassword,
      getSession: mockGetSession,
      getUser: mockGetUser,
      signOut: mockSignOut,
      resend: mockResend,
      resetPasswordForEmail: mockResetPasswordForEmail,
      verifyOtp: mockVerifyOtp,
      exchangeCodeForSession: mockExchangeCodeForSession,
      setSession: mockSetSession,
      updateUser: mockUpdateUser,
      onAuthStateChange: mockOnAuthStateChange,
    },
  }),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    opts?: {
      cookies?: {
        setAll?: (
          cookiesToSet: Array<{
            name: string;
            value: string;
            options: Record<string, unknown>;
          }>,
        ) => void;
      };
    },
  ) => ({
    auth: {
      verifyOtp: async (...args: unknown[]) => {
        const res = await mockServerVerifyOtp(...args);
        if (!res?.error) {
          opts?.cookies?.setAll?.([
            {
              name: "sb-vsmrwfoqqjvomtjpypyv-auth-token",
              value: "mock-session-cookie",
              options: { path: "/" },
            },
          ]);
        }
        return res;
      },
      exchangeCodeForSession: async (...args: unknown[]) => {
        const res = await mockServerExchangeCode(...args);
        if (!res?.error) {
          opts?.cookies?.setAll?.([
            {
              name: "sb-vsmrwfoqqjvomtjpypyv-auth-token",
              value: "mock-session-cookie",
              options: { path: "/" },
            },
          ]);
        }
        return res;
      },
      getSession: mockServerGetSession,
      getUser: mockServerGetUser,
    },
  }),
}));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return {
    ...actual,
    fetchCurrentUser: (...args: unknown[]) => mockFetchCurrentUser(...args),
    verifyLoginPortal: (...args: unknown[]) => mockVerifyLoginPortal(...args),
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  mockSignOut.mockResolvedValue({ error: null });
  mockOnAuthStateChange.mockReturnValue({
    data: { subscription: { unsubscribe: vi.fn() } },
  });
  window.history.replaceState(null, "", "/");
  window.location.hash = "";
});

describe("auth-helpers security & formatting", () => {
  it("validates same-origin callback paths and rejects open redirects", () => {
    const origin = "https://think-first-pi.vercel.app";
    expect(
      sanitizeCallbackNextPath("/reset-password?portal=teacher", origin),
    ).toBe("/reset-password?portal=teacher");
    expect(sanitizeCallbackNextPath("/student/lessons", origin)).toBe(
      "/student/lessons",
    );
    expect(sanitizeCallbackNextPath("//evil.example.com", origin)).toBeNull();
    expect(
      sanitizeCallbackNextPath("https://evil.example.com/steal", origin),
    ).toBeNull();
    expect(sanitizeCallbackNextPath("/\\evil.example.com", origin)).toBeNull();
    expect(sanitizeCallbackNextPath("/login/student", origin)).toBeNull();
    expect(sanitizeCallbackNextPath("/auth/callback", origin)).toBeNull();
  });

  it("builds safe callback URLs and maps recovery/session error codes", () => {
    expect(
      buildAuthCallbackUrl(
        "/reset-password?portal=admin",
        "https://think-first-pi.vercel.app",
      ),
    ).toBe(
      "https://think-first-pi.vercel.app/auth/callback?next=%2Freset-password%3Fportal%3Dadmin",
    );
    expect(mapAuthPageError("recovery_expired")).toMatch(/invalid, expired/i);
    expect(mapAuthPageError("session_expired")).toMatch(/expired or was signed out/i);
    expect(formatRecoveryRequestError("Email rate limit exceeded (429)")).toMatch(
      /Too many recovery requests/i,
    );
    expect(formatRecoveryOtpError("Token has expired or is invalid")).toMatch(
      /expired/i,
    );
    expect(formatRecoveryOtpError("Invalid otp token")).toMatch(
      /invalid or has already been used/i,
    );
    expect(formatRecoveryOtpError("429 Too Many Requests")).toMatch(
      /Too many verification attempts/i,
    );
    expect(formatAuthError("Email not confirmed", "student")).toMatch(
      /not confirmed yet/i,
    );
  });
});

describe("GET /auth/callback route handler", () => {
  it("verifies cross-device/mobile token_hash recovery links and propagates cookies", async () => {
    mockServerVerifyOtp.mockResolvedValue({
      data: { session: { access_token: "tok-recovery" } },
      error: null,
    });

    const req = new NextRequest(
      "https://think-first-pi.vercel.app/auth/callback?token_hash=hash123&type=recovery&next=%2Freset-password%3Fportal%3Dteacher",
    );
    const res = await authCallbackGet(req);

    expect(mockServerVerifyOtp).toHaveBeenCalledWith({
      token_hash: "hash123",
      type: "recovery",
    });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://think-first-pi.vercel.app/reset-password?portal=teacher",
    );
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("set-cookie")).toContain(
      "sb-vsmrwfoqqjvomtjpypyv-auth-token=mock-session-cookie",
    );
  });

  it("routes expired or failed recovery callbacks to /reset-password?error=recovery_expired", async () => {
    mockServerExchangeCode.mockResolvedValue({
      data: { session: null },
      error: { message: "PKCE code verifier not found" },
    });

    const req = new NextRequest(
      "https://think-first-pi.vercel.app/auth/callback?code=bad-mobile-code&next=%2Freset-password%3Fportal%3Dadmin",
    );
    const res = await authCallbackGet(req);

    expect(res.headers.get("location")).toBe(
      "https://think-first-pi.vercel.app/reset-password?error=recovery_expired&portal=admin",
    );
  });

  it("handles Supabase otp_expired error query params cleanly", async () => {
    const req = new NextRequest(
      "https://think-first-pi.vercel.app/auth/callback?error=access_denied&error_code=otp_expired&next=%2Freset-password%3Fportal%3Dstudent",
    );
    const res = await authCallbackGet(req);

    expect(res.headers.get("location")).toBe(
      "https://think-first-pi.vercel.app/reset-password?error=recovery_expired&portal=student",
    );
  });

  it("blocks open-redirect targets on verified signup callback", async () => {
    mockServerVerifyOtp.mockResolvedValue({
      data: { session: { access_token: "tok-stu" } },
      error: null,
    });
    mockFetchCurrentUser.mockResolvedValue({
      id: "u1",
      email: "s@thinkfirst.test",
      full_name: "Student",
      roles: ["student"],
      onboarding_completed: true,
    });

    const req = new NextRequest(
      "https://think-first-pi.vercel.app/auth/callback?token_hash=ok&type=signup&next=//evil.example.com",
    );
    const res = await authCallbackGet(req);

    expect(res.headers.get("location")).toBe(
      "https://think-first-pi.vercel.app/student",
    );
  });
});

describe("LoginForm portal verification & error distinction", () => {
  it("distinguishes valid password with wrong portal role and suggests authorized portal", async () => {
    mockSignInWithPassword.mockResolvedValue({ error: null });
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: "valid-jwt" } },
    });
    mockVerifyLoginPortal.mockRejectedValue(
      new ApiClientError(
        "This account does not have Teacher portal access.",
        403,
        "PORTAL_ACCESS_DENIED",
      ),
    );
    mockFetchCurrentUser.mockResolvedValue({
      id: "stu-1",
      email: "student@thinkfirst.test",
      full_name: "Student",
      roles: ["student"],
      onboarding_completed: true,
    });

    render(<LoginForm portal="teacher" />);
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "student@thinkfirst.test" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "ValidPassword123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Sign in as Teacher/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /password was accepted, but this account does not have Teacher portal access/i,
      );
    });
    expect(
      screen.getByRole("link", { name: /Open Student Login/i }),
    ).toHaveAttribute("href", "/login/student");
    expect(mockSignOut).toHaveBeenCalled();
  });

  it("shows distinct confirmation guidance and resend button for unconfirmed email", async () => {
    mockSignInWithPassword.mockResolvedValue({
      error: { message: "Email not confirmed" },
    });
    mockResend.mockResolvedValue({ error: null });

    render(<LoginForm portal="student" />);
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "pending@thinkfirst.test" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "ValidPassword123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Sign in as Student/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/not confirmed yet/i);
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Resend confirmation email/i }),
    );
    await waitFor(() => {
      expect(mockResend).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "signup",
          email: "pending@thinkfirst.test",
        }),
      );
    });
  });

  it.each([undefined, 502, 503, 504])("keeps a verified login retry available for transient failure %s", async (status) => {
    mockSignInWithPassword.mockResolvedValue({ error: null });
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: "expired-jwt",
          user: { id: "admin-user" },
        },
      },
    });
    mockVerifyLoginPortal.mockRejectedValueOnce(
      new ApiClientError("Invalid JWT", 401, "UNAUTHORIZED"),
    );

    const { unmount } = render(<LoginForm portal="admin" />);
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "admin@thinkfirst.test" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "ValidPassword123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Sign in as Admin/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /could not be verified by the learning server/i,
      );
    });
    expect(mockSignOut).toHaveBeenCalled();
    unmount();

    mockSignOut.mockClear();
    mockSignInWithPassword.mockClear();
    mockVerifyLoginPortal.mockClear();
    pushMock.mockClear();
    mockSignInWithPassword.mockResolvedValue({
      data: {
        session: {
          access_token: "teacher-original-token",
          user: { id: "teacher-user" },
        },
      },
      error: null,
    });
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: "teacher-refreshed-token",
          user: { id: "teacher-user" },
        },
      },
      error: null,
    });
    mockVerifyLoginPortal
      .mockRejectedValueOnce(status ? new ApiClientError("Upstream unavailable", status) : new BackendUnavailableError())
      .mockResolvedValueOnce({
        id: "teacher-1",
        email: "teacher@thinkfirst.test",
        full_name: "Teacher",
        roles: ["teacher"],
        onboarding_completed: true,
      });
    render(<LoginForm portal="teacher" />);
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "teacher@thinkfirst.test" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "ValidPassword123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Sign in as Teacher/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /learning server is temporarily unreachable/i,
      );
    });
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /Retry permission check/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Sign in as Teacher/i }),
    ).toBeDisabled();

    fireEvent.click(
      screen.getByRole("button", { name: /Retry permission check/i }),
    );
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/teacher");
    });
    expect(mockSignInWithPassword).toHaveBeenCalledTimes(1);
    expect(mockVerifyLoginPortal).toHaveBeenCalledTimes(2);
    expect(mockVerifyLoginPortal).toHaveBeenNthCalledWith(
      2,
      "teacher-refreshed-token",
      "teacher",
      undefined,
      expect.any(Function),
    );
  });

  it("keeps a refreshed same-user session after the original token gets a 401", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: {
        session: {
          access_token: "teacher-original-token",
          user: { id: "teacher-user" },
        },
      },
      error: null,
    });
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: "teacher-refreshed-token",
          user: { id: "teacher-user" },
        },
      },
      error: null,
    });
    mockVerifyLoginPortal.mockRejectedValueOnce(
      new ApiClientError("Invalid JWT", 401, "UNAUTHORIZED"),
    );

    render(<LoginForm portal="teacher" />);
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "teacher@thinkfirst.test" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "ValidPassword123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Sign in as Teacher/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /session was refreshed.*retry the permission check/i,
      );
    });
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /Retry permission check/i }),
    ).toBeInTheDocument();
  });

  it("uses the current retry token when deciding whether a rejected token was refreshed", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: {
        session: {
          access_token: "teacher-original-token",
          user: { id: "teacher-user" },
        },
      },
      error: null,
    });
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: "teacher-refreshed-token",
          user: { id: "teacher-user" },
        },
      },
      error: null,
    });
    mockVerifyLoginPortal
      .mockRejectedValueOnce(new ApiClientError("Upstream unavailable", 503))
      .mockRejectedValueOnce(new ApiClientError("Invalid JWT", 401, "UNAUTHORIZED"));

    render(<LoginForm portal="teacher" />);
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "teacher@thinkfirst.test" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "ValidPassword123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Sign in as Teacher/i }));
    await screen.findByRole("button", { name: /Retry permission check/i });

    fireEvent.click(screen.getByRole("button", { name: /Retry permission check/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /session could not be verified by the learning server.*sign in again/i,
      );
    });
    expect(mockVerifyLoginPortal).toHaveBeenNthCalledWith(
      2,
      "teacher-refreshed-token",
      "teacher",
      undefined,
      expect.any(Function),
    );
    expect(mockSignOut).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole("button", { name: /Retry permission check/i }),
    ).not.toBeInTheDocument();
  });

  it("preserves the valid session when refreshing the retry token fails transiently", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: {
        session: {
          access_token: "teacher-original-token",
          user: { id: "teacher-user" },
        },
      },
      error: null,
    });
    mockVerifyLoginPortal.mockRejectedValueOnce(new BackendUnavailableError());
    mockGetSession.mockResolvedValueOnce({
      data: { session: null },
      error: new Error("temporary auth network error"),
    });

    render(<LoginForm portal="teacher" />);
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "teacher@thinkfirst.test" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "ValidPassword123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Sign in as Teacher/i }));
    await screen.findByRole("button", { name: /Retry permission check/i });

    fireEvent.click(screen.getByRole("button", { name: /Retry permission check/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /unable to refresh your sign-in session right now/i,
      );
    });
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(mockVerifyLoginPortal).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: /Retry permission check/i }),
    ).toBeInTheDocument();
  });

  it("ignores a retry when the account changes while reading the current session", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: {
        session: {
          access_token: "teacher-original-token",
          user: { id: "first-user" },
        },
      },
      error: null,
    });
    mockVerifyLoginPortal.mockRejectedValueOnce(new BackendUnavailableError());
    let resolveSession: (value: {
      data: {
        session: {
          access_token: string;
          user: { id: string };
        };
      };
      error: null;
    }) => void = () => {};
    mockGetSession.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSession = resolve;
      }),
    );

    render(<LoginForm portal="teacher" />);
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "teacher@thinkfirst.test" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "ValidPassword123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Sign in as Teacher/i }));
    await screen.findByRole("button", { name: /Retry permission check/i });

    fireEvent.click(screen.getByRole("button", { name: /Retry permission check/i }));
    await waitFor(() => expect(mockGetSession).toHaveBeenCalledTimes(1));
    const onAuthChange = mockOnAuthStateChange.mock.lastCall?.[0];
    await act(async () => {
      onAuthChange("SIGNED_IN", { user: { id: "second-user" } });
      resolveSession({
        data: {
          session: {
            access_token: "second-user-token",
            user: { id: "second-user" },
          },
        },
        error: null,
      });
    });

    expect(mockVerifyLoginPortal).toHaveBeenCalledTimes(1);
    expect(pushMock).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
  });
});

it.each(["SIGNED_OUT", "SIGNED_IN"])("ignores a pending portal result after %s", async (event) => {
  mockSignInWithPassword.mockResolvedValue({ data: { session: { access_token: "first-token", user: { id: "first" } } }, error: null });
  let resolveVerification: (value: { roles: string[] }) => void = () => {};
  mockVerifyLoginPortal.mockReturnValue(new Promise((resolve) => { resolveVerification = resolve; }));
  render(<LoginForm portal="teacher" />);
  fireEvent.change(screen.getByLabelText(/Email address/i), { target: { value: "teacher@thinkfirst.test" } });
  fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: "ValidPassword123!" } });
  fireEvent.click(screen.getByRole("button", { name: /Sign in as Teacher/i }));
  await waitFor(() => expect(mockVerifyLoginPortal).toHaveBeenCalled());
  const onAuthChange = mockOnAuthStateChange.mock.lastCall?.[0];
  await act(async () => {
    onAuthChange(event, event === "SIGNED_OUT" ? null : { user: { id: "second" } });
    resolveVerification({ roles: ["teacher"] });
  });
  expect(pushMock).not.toHaveBeenCalled();
  expect(mockSignOut).not.toHaveBeenCalled();
});

it("does not start verification while account sign-out is pending", async () => {
  mockSignInWithPassword.mockResolvedValue({ data: { session: { access_token: "first-token", user: { id: "first" } } }, error: null });
  mockVerifyLoginPortal.mockRejectedValueOnce(new ApiClientError("Unavailable", 503));
  let completeSignOut: (value: { error: null }) => void = () => {};
  mockSignOut.mockReturnValueOnce(new Promise((resolve) => { completeSignOut = resolve; }));
  render(<LoginForm portal="teacher" />);
  fireEvent.change(screen.getByLabelText(/Email address/i), { target: { value: "teacher@thinkfirst.test" } });
  fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: "ValidPassword123!" } });
  fireEvent.click(screen.getByRole("button", { name: /Sign in as Teacher/i }));
  await screen.findByRole("button", { name: /Retry permission check/i });
  fireEvent.click(screen.getByRole("button", { name: /Use a different account/i }));
  const retry = screen.getByRole("button", { name: /Retry permission check/i });
  expect(retry).toBeDisabled();
  fireEvent.click(retry);
  expect(mockVerifyLoginPortal).toHaveBeenCalledTimes(1);
  await act(async () => completeSignOut({ error: null }));
  expect(pushMock).not.toHaveBeenCalled();
});

describe("ForgotPasswordForm & ResetPasswordForm (6-digit Email OTP)", () => {
  it("renders Forgot Password form and rejects invalid email formats without calling Supabase", async () => {
    render(<ForgotPasswordForm portal="student" />);

    expect(
      screen.getByRole("link", { name: /Back to sign in/i }),
    ).toHaveAttribute("href", "/login/student");

    fireEvent.change(screen.getByLabelText(/Account email/i), {
      target: { value: "not-an-email" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Send verification code/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Please enter a valid email address/i),
      ).toBeInTheDocument();
    });
    expect(mockResetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("requests a 6-digit OTP without redirectTo, shows generic non-enumerating feedback, and handles resend cooldown", async () => {
    mockResetPasswordForEmail.mockResolvedValue({ error: null });
    render(<ForgotPasswordForm portal="teacher" />);

    fireEvent.change(screen.getByLabelText(/Account email/i), {
      target: { value: "  Teacher@ThinkFirst.test  " },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Send verification code/i }),
    );

    await waitFor(() => {
      expect(mockResetPasswordForEmail).toHaveBeenCalledWith(
        "teacher@thinkfirst.test",
      );
    });
    expect(mockResetPasswordForEmail.mock.calls[0]).toHaveLength(1);
    expect(screen.getByText(/Verification code sent/i)).toBeInTheDocument();
    expect(
      screen.getByText(
        /If an account exists with this email address, a 6-digit verification code has been sent/i,
      ),
    ).toBeInTheDocument();

    const resendBtn = screen.getByRole("button", { name: /Resend in 60s/i });
    expect(resendBtn).toBeDisabled();
  });

  it("supports OTP resend after 60-second cooldown expires and Change email reset", async () => {
    vi.useFakeTimers();
    try {
      mockResetPasswordForEmail.mockResolvedValue({ error: null });
      render(<ForgotPasswordForm portal="admin" />);

      fireEvent.change(screen.getByLabelText(/Account email/i), {
        target: { value: "admin@thinkfirst.test" },
      });
      await act(async () => {
        fireEvent.submit(
          screen
            .getByRole("button", { name: /Send verification code/i })
            .closest("form")!,
        );
      });

      expect(screen.getByText(/Verification code sent/i)).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /Resend in 60s/i }),
      ).toBeDisabled();

      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });

      const resendBtn = screen.getByRole("button", { name: /Resend code/i });
      expect(resendBtn).not.toBeDisabled();

      await act(async () => {
        fireEvent.click(resendBtn);
      });

      expect(mockResetPasswordForEmail).toHaveBeenCalledTimes(2);
      expect(
        screen.getByText(/A new 6-digit verification code has been requested/i),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /Resend in 60s/i }),
      ).toBeDisabled();

      fireEvent.click(screen.getByRole("button", { name: /Change email/i }));
      expect(screen.getByLabelText(/Account email/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("validates 6-digit OTP format, sanitizes pasted digits, handles invalid/expired OTP errors, and redirects on valid OTP", async () => {
    mockResetPasswordForEmail.mockResolvedValue({ error: null });
    render(<ForgotPasswordForm portal="teacher" />);

    fireEvent.change(screen.getByLabelText(/Account email/i), {
      target: { value: "teacher@thinkfirst.test" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Send verification code/i }),
    );

    const otpInput = await screen.findByLabelText(/6-digit verification code/i);

    // Reject incomplete OTP without calling Supabase
    fireEvent.change(otpInput, { target: { value: "12ab3" } });
    expect(otpInput).toHaveValue("123");
    fireEvent.click(screen.getByRole("button", { name: /Verify code/i }));
    expect(
      screen.getByText(/Please enter the 6-digit verification code/i),
    ).toBeInTheDocument();
    expect(mockVerifyOtp).not.toHaveBeenCalled();

    // Paste formatted 6-digit code with leading zeros ("004 219") -> sanitized to "004219" preserving leading zeros
    fireEvent.paste(otpInput, {
      clipboardData: { getData: () => "004 219" },
    });
    expect(otpInput).toHaveValue("004219");

    // Invalid OTP response
    mockVerifyOtp.mockResolvedValueOnce({
      error: { message: "Invalid token" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Verify code/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /invalid or has already been used/i,
      );
    });
    expect(pushMock).not.toHaveBeenCalled();

    // Expired OTP response
    mockVerifyOtp.mockResolvedValueOnce({
      error: { message: "Token has expired or is invalid" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Verify code/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/expired/i);
    });
    expect(pushMock).not.toHaveBeenCalled();

    // Valid OTP response -> verifyOtp({ email, token, type: "recovery" }) preserving leading zeros & redirect
    mockVerifyOtp.mockResolvedValueOnce({ error: null });
    fireEvent.click(screen.getByRole("button", { name: /Verify code/i }));
    await waitFor(() => {
      expect(mockVerifyOtp).toHaveBeenLastCalledWith({
        email: "teacher@thinkfirst.test",
        token: "004219",
        type: "recovery",
      });
      expect(pushMock).toHaveBeenCalledWith("/reset-password?portal=teacher");
    });
  });

  it("blocks /reset-password when recovery session is missing or invalid and never trusts URL params", async () => {
    window.history.replaceState(
      null,
      "",
      "/reset-password?portal=teacher&token_hash=forged-hash&type=recovery",
    );
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    mockGetSession.mockResolvedValue({ data: { session: null } });

    render(<ResetPasswordForm portal="teacher" />);

    await waitFor(() => {
      expect(
        screen.getByText(/Password recovery session unavailable/i),
      ).toBeInTheDocument();
    });
    expect(mockVerifyOtp).not.toHaveBeenCalled();
    expect(mockExchangeCodeForSession).not.toHaveBeenCalled();
    expect(mockSetSession).not.toHaveBeenCalled();
    expect(
      screen.getByRole("link", { name: /Request a New Verification Code/i }),
    ).toHaveAttribute("href", "/forgot-password?portal=teacher");
  });

  it("renders clear expired-session state when initialErrorCode is recovery_expired", () => {
    render(
      <ResetPasswordForm portal="teacher" initialErrorCode="recovery_expired" />,
    );

    expect(
      screen.getByText(/Password recovery session unavailable/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Request a New Verification Code/i }),
    ).toHaveAttribute("href", "/forgot-password?portal=teacher");
  });

  it("allows password reset with an active recovery session, enforces password rules, signs out globally, and redirects to portal login", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "u-teacher", email: "teacher@thinkfirst.test" } },
      error: null,
    });
    mockUpdateUser.mockResolvedValue({ error: null });

    render(<ResetPasswordForm portal="teacher" />);

    await waitFor(() => {
      expect(screen.getByLabelText(/^New password$/i)).toBeInTheDocument();
    });

    // Reject weak password (too short)
    fireEvent.change(screen.getByLabelText(/^New password$/i), {
      target: { value: "short1" },
    });
    fireEvent.change(screen.getByLabelText(/Confirm new password/i), {
      target: { value: "short1" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save New Password/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Password must be at least 8 characters/i),
      ).toBeInTheDocument();
    });

    // Reject password without numbers
    fireEvent.change(screen.getByLabelText(/^New password$/i), {
      target: { value: "NoNumbersHere" },
    });
    fireEvent.change(screen.getByLabelText(/Confirm new password/i), {
      target: { value: "NoNumbersHere" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save New Password/i }));
    await waitFor(() => {
      expect(
        screen.getByText(
          /Password must include at least one letter and one number/i,
        ),
      ).toBeInTheDocument();
    });

    // Reject password mismatch
    fireEvent.change(screen.getByLabelText(/^New password$/i), {
      target: { value: "NewSecurePass123!" },
    });
    fireEvent.change(screen.getByLabelText(/Confirm new password/i), {
      target: { value: "MismatchPass123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save New Password/i }));
    await waitFor(() => {
      expect(screen.getByText(/Passwords do not match/i)).toBeInTheDocument();
    });
    expect(mockUpdateUser).not.toHaveBeenCalled();

    // Valid matching password -> updateUser + global signOut + portal login CTA
    fireEvent.change(screen.getByLabelText(/Confirm new password/i), {
      target: { value: "NewSecurePass123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save New Password/i }));

    await waitFor(() => {
      expect(mockUpdateUser).toHaveBeenCalledWith({
        password: "NewSecurePass123!",
      });
      expect(mockSignOut).toHaveBeenCalledWith({ scope: "global" });
      expect(
        screen.getByText(/Password updated successfully/i),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole("link", { name: /Continue to Teacher Login/i }),
    ).toHaveAttribute("href", "/login/teacher");
  });

  it("transitions to invalid state if recovery session expires during password submission", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "u-student", email: "student@thinkfirst.test" } },
      error: null,
    });
    mockUpdateUser.mockResolvedValue({
      error: { message: "Auth session missing!" },
    });

    render(<ResetPasswordForm portal="student" />);

    await waitFor(() => {
      expect(screen.getByLabelText(/^New password$/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/^New password$/i), {
      target: { value: "ValidPass123!" },
    });
    fireEvent.change(screen.getByLabelText(/Confirm new password/i), {
      target: { value: "ValidPass123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save New Password/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Password recovery session unavailable/i),
      ).toBeInTheDocument();
    });
  });
});

describe("LogoutButton, AuthSessionSync & proxy session protection", () => {
  it("clears React Query cache, broadcasts logout, and replaces route to /login", async () => {
    const queryClient = new QueryClient();
    const clearSpy = vi.spyOn(queryClient, "clear");

    render(
      <QueryClientProvider client={queryClient}>
        <LogoutButton />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Sign out/i }));

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledWith({ scope: "global" });
      expect(clearSpy).toHaveBeenCalled();
      expect(replaceMock).toHaveBeenCalledWith("/login");
    });
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("clears session state without racing the account-deletion receipt", async () => {
    const queryClient = new QueryClient();
    const clearSpy = vi.spyOn(queryClient, "clear");
    render(
      <QueryClientProvider client={queryClient}>
        <AuthSessionSync activeRole="student" />
      </QueryClientProvider>,
    );
    const onAuthChange = mockOnAuthStateChange.mock.calls.at(-1)![0];
    setAccountDeletionRedirectPending(true);
    try {
      act(() => onAuthChange("SIGNED_OUT", null));
      expect(clearSpy).toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      setAccountDeletionRedirectPending(false);
    }
  });

  it("synchronizes logout across tabs via storage event", async () => {
    const queryClient = new QueryClient();
    const clearSpy = vi.spyOn(queryClient, "clear");

    render(
      <QueryClientProvider client={queryClient}>
        <AuthSessionSync activeRole="student" />
      </QueryClientProvider>,
    );

    window.dispatchEvent(
      new StorageEvent("storage", {
        key: AUTH_LOGOUT_STORAGE_KEY,
        newValue: String(Date.now()),
      }),
    );

    await waitFor(() => {
      expect(clearSpy).toHaveBeenCalled();
      expect(replaceMock).toHaveBeenCalledWith("/login");
    });
  });

  it("clears stale sb-* cookies and redirects with session_expired when proxy getUser fails", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL =
      "https://vsmrwfoqqjvomtjpypyv.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-public-anon-key-value-123456";
    mockServerGetUser.mockResolvedValue({ data: { user: null } });

    const req = new NextRequest("https://think-first-pi.vercel.app/teacher", {
      headers: {
        cookie: "sb-vsmrwfoqqjvomtjpypyv-auth-token=stale-expired-value",
      },
    });
    const res = await proxy(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://think-first-pi.vercel.app/login/teacher?next=%2Fteacher&error=session_expired",
    );
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
  });
});

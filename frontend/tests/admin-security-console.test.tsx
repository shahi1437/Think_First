import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminSecurityPage from "@/app/admin/security/page";
import { SecurityConsole } from "@/features/admin/security-console";
import type { SecuritySession } from "@/features/admin/security-contract";
import { formatUtcDateTime } from "@/lib/format-date";

const { audit, users, guard } = vi.hoisted(() => ({
  audit: vi.fn<typeof import("@/lib/api-client").fetchAdminAuditLogs>(),
  users: vi.fn<typeof import("@/lib/api-client").fetchAdminUsers>(),
  guard: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({ fetchAdminAuditLogs: audit, fetchAdminUsers: users }));
vi.mock("@/lib/auth/server-guard", () => ({ requireAuthenticatedUser: guard }));

const ACCESS_TOKEN = "admin-access-token";
const RECORDED_AT = "2026-12-02T12:30:00Z";
const ACCOUNT = {
  id: "account-1",
  email: "avery@example.test",
  full_name: "Avery Ray",
  roles: ["student"],
  onboarding_completed: true,
  created_at: RECORDED_AT,
};
const OTHER_ACCOUNT = { ...ACCOUNT, id: "account-2", email: "kai@example.test", full_name: "Kai Lane" };
const SESSION: SecuritySession = {
  id: "session-1",
  userId: ACCOUNT.id,
  userEmail: ACCOUNT.email,
  userName: ACCOUNT.full_name,
  loggedInAt: "2026-12-02T12:00:00Z",
  loginMethod: "Password",
  lastActiveAt: RECORDED_AT,
  device: "Laptop",
  browser: "Firefox",
  status: "active",
  suspicion: { flagged: true, reasons: ["New device reported"] },
};
const OTHER_SESSION: SecuritySession = {
  ...SESSION,
  id: "session-2",
  userId: OTHER_ACCOUNT.id,
  userEmail: OTHER_ACCOUNT.email,
  userName: OTHER_ACCOUNT.full_name,
  browser: "Chrome",
  lastActiveAt: null,
  suspicion: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  guard.mockResolvedValue({ accessToken: ACCESS_TOKEN });
  users.mockResolvedValue({ items: [ACCOUNT, OTHER_ACCOUNT], total: 2 });
});

function findAccount(query = "  Avery  ") {
  fireEvent.change(screen.getByRole("searchbox", { name: "Find a user by name or email" }), { target: { value: query } });
  fireEvent.click(screen.getByRole("button", { name: "Search Accounts" }));
  return screen.findByRole("button", { name: `Select account ${ACCOUNT.email}` });
}

function confirmForm(action: string) {
  return within(screen.getByRole("form", { name: `Confirm: ${action}` }));
}

function fillReason(action: string, value: string) {
  fireEvent.change(confirmForm(action).getByRole("textbox", { name: "Reason" }), { target: { value } });
}

describe("Admin Security route", () => {
  it("verifies admin access first and serializes only exact portal denials with safe fields", async () => {
    const denial = {
      id: "portal-denial",
      action: "auth.portal_denied",
      target_type: "portal",
      target_id: "teacher",
      actor_email: ACCOUNT.email,
      actor_user_id: ACCOUNT.id,
      actor_name: ACCOUNT.full_name,
      created_at: RECORDED_AT,
      request_id: "private-request-id",
      metadata: { secret_fixture: "private-audit-context" },
    };
    audit.mockResolvedValue({
      total: 12,
      items: [
        denial,
        { ...denial, id: "different-action", action: "auth.portal_denied_extra" },
        { ...denial, id: "different-target", target_type: "other" },
      ],
    });

    const page = await AdminSecurityPage();
    expect(guard).toHaveBeenCalledWith({ allowedRoles: ["admin"], currentPath: "/admin/security" });
    expect(guard.mock.invocationCallOrder[0]).toBeLessThan(audit.mock.invocationCallOrder[0]);
    expect(audit).toHaveBeenCalledExactlyOnceWith(ACCESS_TOKEN, { action_prefix: "auth.portal_denied", limit: 50 });
    expect(page.props.portalDenials).toEqual({
      status: "ready",
      data: [{ id: denial.id, accountEmail: ACCOUNT.email, occurredAt: RECORDED_AT, portal: "teacher" }],
    });

    render(page);
    const access = within(screen.getByRole("region", { name: "Unauthorized Access Attempts" }));
    expect(access.getByText("Partial evidence")).toBeVisible();
    expect(access.getByText(/not failed password attempts or a complete security history/i)).toBeVisible();
    expect(access.getByText("teacher portal")).toBeVisible();
    expect(access.getByText(formatUtcDateTime(RECORDED_AT))).toBeVisible();
    expect(screen.getByRole("region", { name: "Failed Login Attempts" })).not.toHaveTextContent(ACCOUNT.email);
    expect(screen.getByRole("region", { name: "Security Event History" })).not.toHaveTextContent(ACCOUNT.email);
    expect(users).not.toHaveBeenCalled();
  });

  it("does not fetch data on a guard failure, and does not present a failed audit request as an empty feed", async () => {
    guard.mockRejectedValueOnce(new Error("guard rejected"));
    await expect(AdminSecurityPage()).rejects.toThrow("guard rejected");
    expect(audit).not.toHaveBeenCalled();

    audit.mockRejectedValueOnce(new Error("private error details"));
    render(await AdminSecurityPage());
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load portal access denials");
    expect(screen.queryByText(/private error details/)).not.toBeInTheDocument();
    expect(screen.queryByText(/no recent portal access denials/)).not.toBeInTheDocument();
  });
});

describe("SecurityConsole", () => {
  it("exposes the complete interface but disables disconnected controls with reasons", () => {
    render(<SecurityConsole accessToken={ACCESS_TOKEN} />);
    expect(screen.getByRole("heading", { name: "Security & Session Management" })).toBeVisible();
    expect(screen.getByRole("table", { name: /active user sessions/i })).toBeVisible();
    expect(screen.getByRole("searchbox", { name: "Search sessions" })).toBeDisabled();
    expect(screen.getByText(/active-session feed is unavailable/i)).toBeVisible();
    expect(screen.getByRole("searchbox", { name: "Find a user by name or email" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Search Accounts" })).toBeDisabled();
    expect(users).not.toHaveBeenCalled();

    for (const name of ["Revoke Session", "Log Out All Devices", "Force Logout", "Review Expiration Policy", "Temporarily Suspend", "Reactivate", "Force Password Reset", "Restrict Account Access", "Review Security History"]) {
      const control = screen.getByRole("button", { name });
      expect(control).toBeDisabled();
      expect(control).toHaveAccessibleDescription(/not connected/i);
    }
    expect(screen.getByRole("spinbutton", { name: "Idle limit (minutes)" })).toHaveValue(null);
    expect(screen.getByRole("spinbutton", { name: "Maximum duration (minutes)" })).toBeDisabled();
    for (const name of ["Failed Login Attempts", "Repeated Login Failures", "Suspicious Login Activity", "Unusual Session Changes", "Unauthorized Access Attempts", "Security Event History"]) {
      expect(within(screen.getByRole("region", { name })).getAllByRole("status")[0]).toHaveTextContent("Not connected.");
    }
  });

  it("searches reported session details and revokes only the confirmed selected session", async () => {
    const revokeSession = vi.fn().mockResolvedValue(undefined);
    render(<SecurityConsole sessions={{ status: "ready", data: [SESSION, OTHER_SESSION] }} handlers={{ revokeSession }} />);
    const sessions = within(screen.getByRole("table"));
    const revoke = screen.getByRole("button", { name: "Revoke Session" });
    expect(revoke).toBeDisabled();
    expect(revoke).toHaveAccessibleDescription("Select a session from the table.");
    expect(sessions.getByText("Not observed")).toBeVisible();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search sessions" }), { target: { value: "NEW DEVICE" } });
    expect(sessions.queryByText(OTHER_ACCOUNT.email)).not.toBeInTheDocument();
    for (const text of [ACCOUNT.email, "Password", formatUtcDateTime(SESSION.loggedInAt), formatUtcDateTime(RECORDED_AT), "Laptop", "Firefox", "Active", "Flagged", "New device reported"]) {
      expect(sessions.getByText(text)).toBeVisible();
    }
    fireEvent.click(sessions.getByRole("button", { name: `Select session ${SESSION.id} for ${ACCOUNT.email}` }));
    fireEvent.click(revoke);
    expect(screen.getByRole("heading", { name: "Confirm: Revoke Session" })).toHaveFocus();
    expect(confirmForm("Revoke Session").getByText(`${ACCOUNT.email} · session ${SESSION.id}`)).toBeVisible();
    fireEvent.click(confirmForm("Revoke Session").getByRole("button", { name: "Confirm Revoke Session" }));
    expect(revokeSession).not.toHaveBeenCalled();
    expect(confirmForm("Revoke Session").getByRole("alert")).toHaveTextContent("Enter a reason");
    fireEvent.click(confirmForm("Revoke Session").getByRole("button", { name: "Cancel" }));
    expect(revoke).toHaveFocus();

    fireEvent.click(revoke);
    fillReason("Revoke Session", "  Confirmed report  ");
    fireEvent.click(confirmForm("Revoke Session").getByRole("button", { name: "Confirm Revoke Session" }));
    await screen.findByText(/request accepted/i);
    expect(revokeSession).toHaveBeenCalledExactlyOnceWith({ userId: ACCOUNT.id, sessionId: SESSION.id, reason: "Confirmed report" });
    expect(sessions.getByText("Active")).toBeVisible(); // Only the feed changes the reported status.
  });

  it("renders independent ready, empty, loading, and error monitoring feeds without inferred incidents", () => {
    render(<SecurityConsole
      portalDenials={{ status: "ready", data: [] }}
      monitoring={{
        failedLoginAttempts: { status: "error" },
        repeatedLoginFailures: { status: "loading" },
        suspiciousLoginActivity: { status: "ready", data: [] },
        unusualSessionChanges: { status: "ready", data: [{ id: "reported-event", occurredAt: RECORDED_AT, title: "Session changed", detail: "Recorded by the supplied feed" }] },
      }}
    />);
    expect(within(screen.getByRole("region", { name: "Failed Login Attempts" })).getByRole("alert")).toHaveTextContent("Could not load security events");
    expect(within(screen.getByRole("region", { name: "Repeated Login Failures" })).getByRole("status")).toHaveTextContent("Loading security events");
    expect(within(screen.getByRole("region", { name: "Suspicious Login Activity" })).getByRole("status")).toHaveTextContent("No events were returned for this feed");
    expect(within(screen.getByRole("region", { name: "Unusual Session Changes" })).getByText("Session changed")).toBeVisible();
    expect(screen.getByText(/no recent portal access denials were returned. Other security events may exist./i)).toBeVisible();
  });

  it("looks up accounts only on submit, requires explicit selection, and clears stale account confirmations", async () => {
    const forceLogout = vi.fn().mockResolvedValue(undefined);
    const logoutAllDevices = vi.fn().mockResolvedValue(undefined);
    render(<SecurityConsole accessToken={ACCESS_TOKEN} handlers={{ forceLogout, logoutAllDevices }} />);
    const input = screen.getByRole("searchbox", { name: "Find a user by name or email" });
    fireEvent.change(input, { target: { value: "Avery" } });
    expect(users).not.toHaveBeenCalled();
    const select = await findAccount();
    expect(users).toHaveBeenCalledExactlyOnceWith(ACCESS_TOKEN, { q: "Avery", limit: 10, signal: expect.any(AbortSignal) });
    expect(screen.getByRole("button", { name: "Force Logout" })).toBeDisabled();
    fireEvent.click(select);
    fireEvent.click(screen.getByRole("button", { name: "Force Logout" }));
    expect(confirmForm("Force Logout").getByText(/next protected request/i)).toBeVisible();
    fillReason("Force Logout", "Account owner request");
    fireEvent.change(input, { target: { value: "Kai" } });
    expect(screen.queryByRole("form", { name: "Confirm: Force Logout" })).not.toBeInTheDocument();
    expect(forceLogout).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Search Accounts" }));
    fireEvent.click(await screen.findByRole("button", { name: `Select account ${OTHER_ACCOUNT.email}` }));
    for (const [label, handler, payload] of [
      ["Force Logout", forceLogout, { enforceOn: "next-protected-request" }],
      ["Log Out All Devices", logoutAllDevices, {}],
    ] as const) {
      fireEvent.click(screen.getByRole("button", { name: label }));
      expect(confirmForm(label).getByText(`${OTHER_ACCOUNT.email} · account ${OTHER_ACCOUNT.id}`)).toBeVisible();
      fillReason(label, "Account owner request");
      fireEvent.click(confirmForm(label).getByRole("button", { name: `Confirm ${label}` }));
      await screen.findByText(/request accepted/i);
      expect(handler).toHaveBeenCalledExactlyOnceWith({ userId: OTHER_ACCOUNT.id, reason: "Account owner request", ...payload });
    }
  });

  it("validates and confirms both policy limits without replacing the source policy", async () => {
    let acknowledge!: () => void;
    const updateExpirationPolicy = vi.fn(() => new Promise<void>((resolve) => { acknowledge = resolve; }));
    render(<SecurityConsole expirationPolicy={{ status: "ready", data: { idleMinutes: 15, maximumMinutes: 120 } }} handlers={{ updateExpirationPolicy }} />);
    const idle = screen.getByRole("spinbutton", { name: "Idle limit (minutes)" });
    const maximum = screen.getByRole("spinbutton", { name: "Maximum duration (minutes)" });
    expect(idle).toHaveValue(15);
    expect(maximum).toHaveValue(120);
    fireEvent.change(idle, { target: { value: "60" } });
    fireEvent.change(maximum, { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Review Expiration Policy" }));
    expect(screen.getByRole("alert")).toHaveTextContent("maximum must be at least the idle limit");
    expect(updateExpirationPolicy).not.toHaveBeenCalled();
    fireEvent.change(maximum, { target: { value: "180" } });
    fireEvent.click(screen.getByRole("button", { name: "Review Expiration Policy" }));
    const label = "Update Expiration Policy";
    expect(confirmForm(label).getByText("Platform session policy")).toBeVisible();
    expect(confirmForm(label).getByText(/idle limit to 60 minutes.*180 minutes/)).toBeVisible();
    fillReason(label, "Approved session policy");
    fireEvent.click(confirmForm(label).getByRole("button", { name: `Confirm ${label}` }));
    expect(updateExpirationPolicy).toHaveBeenCalledExactlyOnceWith({ idleMinutes: 60, maximumMinutes: 180, reason: "Approved session policy" });
    expect(screen.queryByText(/request accepted/i)).not.toBeInTheDocument();
    acknowledge();
    await screen.findByText(/request accepted/i);
    expect(screen.getByText("Current policy: 15 minutes idle; 120 minutes maximum.")).toBeVisible();
  });

  it("requires a future UTC suspension end and an explicit restriction scope", async () => {
    const suspendAccount = vi.fn().mockResolvedValue(undefined);
    const restrictAccountAccess = vi.fn().mockResolvedValue(undefined);
    render(<SecurityConsole
      accessToken={ACCESS_TOKEN}
      restrictionScopes={{ status: "ready", data: [{ id: "classroom-access", label: "Classroom access" }] }}
      handlers={{ suspendAccount, restrictAccountAccess }}
    />);
    fireEvent.click(await findAccount());

    fireEvent.click(screen.getByRole("button", { name: "Temporarily Suspend" }));
    const suspension = confirmForm("Temporarily Suspend");
    fillReason("Temporarily Suspend", "Pending security review");
    fireEvent.change(suspension.getByLabelText("Suspension ends (UTC)"), { target: { value: "2000-01-02T03:04" } });
    fireEvent.click(suspension.getByRole("button", { name: "Confirm Temporarily Suspend" }));
    expect(suspension.getByRole("alert")).toHaveTextContent("in the future (UTC)");
    expect(suspendAccount).not.toHaveBeenCalled();
    fireEvent.change(suspension.getByLabelText("Suspension ends (UTC)"), { target: { value: "2099-01-02T03:04" } });
    fireEvent.click(suspension.getByRole("button", { name: "Confirm Temporarily Suspend" }));
    await screen.findByText(/request accepted/i);
    expect(suspendAccount).toHaveBeenCalledExactlyOnceWith({ userId: ACCOUNT.id, endsAt: "2099-01-02T03:04:00.000Z", reason: "Pending security review" });

    fireEvent.click(screen.getByRole("button", { name: "Restrict Account Access" }));
    const restriction = confirmForm("Restrict Account Access");
    fillReason("Restrict Account Access", "Restrict only the affected area");
    fireEvent.click(restriction.getByRole("button", { name: "Confirm Restrict Account Access" }));
    expect(restriction.getByRole("alert")).toHaveTextContent("Select an access scope");
    expect(restrictAccountAccess).not.toHaveBeenCalled();
    fireEvent.change(restriction.getByRole("combobox", { name: "Access scope" }), { target: { value: "classroom-access" } });
    fireEvent.click(restriction.getByRole("button", { name: "Confirm Restrict Account Access" }));
    await screen.findByText(/request accepted/i);
    expect(restrictAccountAccess).toHaveBeenCalledExactlyOnceWith({ userId: ACCOUNT.id, scopeId: "classroom-access", reason: "Restrict only the affected area" });
  });

  it("does not collect passwords, reports rejected writes, and reviews only the selected account's history", async () => {
    const forcePasswordReset = vi.fn().mockResolvedValue(undefined);
    const reactivateAccount = vi.fn().mockRejectedValue(new Error("private backend reply"));
    const reviewSecurityHistory = vi.fn().mockResolvedValue([{ id: "history-1", occurredAt: RECORDED_AT, title: "Account security change" }]);
    const { container } = render(<SecurityConsole accessToken={ACCESS_TOKEN} handlers={{ forcePasswordReset, reactivateAccount, reviewSecurityHistory }} />);
    expect(reviewSecurityHistory).not.toHaveBeenCalled();
    fireEvent.click(await findAccount());
    fireEvent.click(screen.getByRole("button", { name: "Force Password Reset" }));
    expect(container.querySelector('input[type="password"]')).not.toBeInTheDocument();
    fillReason("Force Password Reset", "Account recovery requested");
    fireEvent.click(confirmForm("Force Password Reset").getByRole("button", { name: "Confirm Force Password Reset" }));
    await screen.findByText(/request accepted/i);
    expect(forcePasswordReset).toHaveBeenCalledExactlyOnceWith({ userId: ACCOUNT.id, reason: "Account recovery requested" });

    fireEvent.click(screen.getByRole("button", { name: "Reactivate" }));
    fillReason("Reactivate", "Review completed");
    fireEvent.click(confirmForm("Reactivate").getByRole("button", { name: "Confirm Reactivate" }));
    expect(await confirmForm("Reactivate").findByRole("alert")).toHaveTextContent("The server did not confirm this change");
    expect(reactivateAccount).toHaveBeenCalledExactlyOnceWith({ userId: ACCOUNT.id, reason: "Review completed" });
    expect(screen.queryByText(/request accepted|private backend reply/i)).not.toBeInTheDocument();
    fireEvent.click(confirmForm("Reactivate").getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getByRole("button", { name: "Review Security History" }));
    expect(await screen.findByText("Account security change")).toBeVisible();
    expect(reviewSecurityHistory).toHaveBeenCalledExactlyOnceWith(ACCOUNT.id, expect.any(AbortSignal));
    fireEvent.click(screen.getByRole("button", { name: `Select account ${OTHER_ACCOUNT.email}` }));
    await waitFor(() => expect(screen.queryByText("Account security change")).not.toBeInTheDocument());
  });
});

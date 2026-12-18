import type { AdminFeed } from "@/features/admin/admin-console";

export type PortalDenial = {
  id: string;
  occurredAt: string;
  accountEmail: string | null;
  portal: "student" | "teacher" | "admin" | null;
};

export type SecuritySession = {
  /** Administrative record identifier, never a session token. */
  id: string;
  userId: string;
  userEmail: string;
  userName?: string | null;
  loggedInAt: string;
  loginMethod?: string | null;
  lastActiveAt: string | null;
  device?: string | null;
  browser?: string | null;
  status: "active" | "idle" | "expired" | "revoked" | "unknown";
  suspicion?: { flagged: boolean; reasons: readonly string[] } | null;
};

export type SessionExpirationPolicy = {
  idleMinutes: number;
  maximumMinutes: number;
};

export type SecurityAccessScope = { id: string; label: string };

export type SecurityEvent = {
  id: string;
  occurredAt: string;
  title: string;
  accountEmail?: string | null;
  detail?: string | null;
};

type MonitoringSignal =
  | "failedLoginAttempts"
  | "repeatedLoginFailures"
  | "suspiciousLoginActivity"
  | "unusualSessionChanges"
  | "unauthorizedAccessAttempts"
  | "securityEventHistory";

export type SecurityMonitoringFeeds = Partial<
  Record<MonitoringSignal, AdminFeed<readonly SecurityEvent[]>>
>;

type AccountRequest = { userId: string; reason: string };

/** The adapter must await an authoritative backend response and reject on failure. */
export interface SecurityActionHandlers {
  revokeSession?: (request: AccountRequest & { sessionId: string }) => Promise<void>;
  logoutAllDevices?: (request: AccountRequest) => Promise<void>;
  forceLogout?: (
    request: AccountRequest & { enforceOn: "next-protected-request" },
  ) => Promise<void>;
  updateExpirationPolicy?: (
    request: SessionExpirationPolicy & { reason: string },
  ) => Promise<void>;
  suspendAccount?: (request: AccountRequest & { endsAt: string }) => Promise<void>;
  reactivateAccount?: (request: AccountRequest) => Promise<void>;
  forcePasswordReset?: (request: AccountRequest) => Promise<void>;
  restrictAccountAccess?: (request: AccountRequest & { scopeId: string }) => Promise<void>;
  reviewSecurityHistory?: (
    userId: string,
    signal: AbortSignal,
  ) => Promise<readonly SecurityEvent[]>;
}

import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  extractAccountIdFromToken,
  formatBytes,
} from "@/lib/pwa/offline-store";

const apiMocks = vi.hoisted(() => ({
  markLessonReadingComplete: vi.fn(),
  updateDailyPlanTaskStatus: vi.fn(),
}));

const storeMocks = vi.hoisted(() => ({
  events: [] as Array<{
    eventId: string;
    accountId: string;
    dedupeKey: string;
    type: "lesson_reading_complete" | "daily_plan_task_status";
    payload: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
    attempts: number;
    status: "pending" | "syncing" | "failed";
    lastError: string | null;
    nextRetryAt: number | null;
  }>,
  markedLocally: [] as Array<{ accountId: string; slug: string }>,
}));

vi.mock("@/lib/api-client", () => {
  class MockApiClientError extends Error {
    readonly status: number;
    readonly code: string;
    constructor(message: string, status: number, code = "API_ERROR") {
      super(message);
      this.name = "ApiClientError";
      this.status = status;
      this.code = code;
    }
  }
  return {
    ApiClientError: MockApiClientError,
    markLessonReadingComplete: apiMocks.markLessonReadingComplete,
    updateDailyPlanTaskStatus: apiMocks.updateDailyPlanTaskStatus,
  };
});

vi.mock("@/lib/env", () => ({
  isSupabaseConfigured: () => false,
  publicEnv: { NEXT_PUBLIC_API_BASE_URL: "https://api.example.test" },
}));

vi.mock("@/lib/pwa/offline-store", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/pwa/offline-store")>();
  return {
    ...actual,
    listOfflineProgressEvents: vi.fn(async (accountId?: string | null) =>
      storeMocks.events
        .filter((e) => !accountId || e.accountId === accountId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    ),
    updateOfflineProgressEvent: vi.fn(async (next) => {
      const idx = storeMocks.events.findIndex((e) => e.eventId === next.eventId);
      if (idx >= 0) storeMocks.events[idx] = next;
    }),
    removeOfflineProgressEvent: vi.fn(async (eventId: string) => {
      storeMocks.events = storeMocks.events.filter((e) => e.eventId !== eventId);
    }),
    markDownloadedLessonReadingLocally: vi.fn(
      async (accountId: string, slug: string) => {
        storeMocks.markedLocally.push({ accountId, slug });
      },
    ),
  };
});

import { ApiClientError } from "@/lib/api-client";
import { flushOfflineProgressQueue } from "@/lib/pwa/sync-engine";

function makeJwt(sub: string): string {
  const payload = btoa(JSON.stringify({ sub }));
  return `eyJhbGciOiJub25lIn0.${payload}.sig`;
}

beforeEach(() => {
  vi.clearAllMocks();
  storeMocks.events = [];
  storeMocks.markedLocally = [];
  Object.defineProperty(window.navigator, "onLine", {
    value: true,
    configurable: true,
  });
});

describe("Service Worker & Icon Asset Security Invariants", () => {
  it("enforces strict never-cache denylist for private portals, auth, API, and cross-origin traffic", () => {
    const swPath = path.resolve(process.cwd(), "public/sw.js");
    const swSource = fs.readFileSync(swPath, "utf-8");

    for (const protectedPrefix of [
      '"/api"',
      '"/auth"',
      '"/student"',
      '"/teacher"',
      '"/admin"',
      '"/login"',
      '"/register"',
      '"/reset-password"',
    ]) {
      expect(swSource).toContain(protectedPrefix);
    }

    expect(swSource).toContain("url.origin !== self.location.origin");
    expect(swSource).toContain('request.headers.has("authorization")');
    expect(swSource).toContain('cacheControl.includes("no-store")');
    expect(swSource).toContain('cacheControl.includes("private")');
    expect(swSource).toContain('response.headers.has("set-cookie")');
    expect(swSource).toContain('data.type === "CLEAR_RUNTIME_CACHES"');
    expect(swSource).toContain('self.addEventListener("push"');
    expect(swSource).toContain('self.addEventListener("notificationclick"');
    expect(swSource).toContain('!rawHref.startsWith("//")');
  });

  it("includes all required Think_First branded PNG icons in public/icons", () => {
    const iconFiles = [
      "public/icons/icon-192x192.png",
      "public/icons/icon-512x512.png",
      "public/icons/icon-maskable-512x512.png",
      "public/icons/apple-touch-icon.png",
    ];
    for (const rel of iconFiles) {
      const full = path.resolve(process.cwd(), rel);
      expect(fs.existsSync(full)).toBe(true);
      const bytes = fs.readFileSync(full);
      // Verify PNG magic bytes 89 50 4E 47
      expect(bytes[0]).toBe(0x89);
      expect(bytes[1]).toBe(0x50);
      expect(bytes[2]).toBe(0x4e);
      expect(bytes[3]).toBe(0x47);
    }
  });
});

describe("Offline Progress Sync Engine", () => {
  it("extracts account ID safely and formats storage bytes", () => {
    expect(extractAccountIdFromToken(makeJwt("user-abc"))).toBe("user-abc");
    expect(extractAccountIdFromToken("invalid")).toBeNull();
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
  });

  it("replays eligible events in FIFO order, passes idempotent eventId, and cleans confirmed records", async () => {
    const token = makeJwt("student-1");
    storeMocks.events = [
      {
        eventId: "evt-1",
        accountId: "student-1",
        dedupeKey: "student-1:lesson_reading:lsn-1",
        type: "lesson_reading_complete",
        payload: { lessonId: "lsn-1", slug: "intro-python", titleEn: "Intro" },
        createdAt: "2026-12-06T09:00:00.000Z",
        updatedAt: "2026-12-06T09:00:00.000Z",
        attempts: 0,
        status: "pending",
        lastError: null,
        nextRetryAt: null,
      },
      {
        eventId: "evt-2",
        accountId: "student-1",
        dedupeKey: "student-1:daily_task:task-9",
        type: "daily_plan_task_status",
        payload: { taskId: "task-9", status: "completed" },
        createdAt: "2026-12-06T09:01:00.000Z",
        updatedAt: "2026-12-06T09:01:00.000Z",
        attempts: 0,
        status: "pending",
        lastError: null,
        nextRetryAt: null,
      },
      {
        // Different user event MUST NEVER be replayed by student-1
        eventId: "evt-other-user",
        accountId: "student-2",
        dedupeKey: "student-2:lesson_reading:lsn-2",
        type: "lesson_reading_complete",
        payload: { lessonId: "lsn-2", slug: "loops", titleEn: "Loops" },
        createdAt: "2026-12-06T08:00:00.000Z",
        updatedAt: "2026-12-06T08:00:00.000Z",
        attempts: 0,
        status: "pending",
        lastError: null,
        nextRetryAt: null,
      },
    ];

    apiMocks.markLessonReadingComplete.mockResolvedValue({});
    apiMocks.updateDailyPlanTaskStatus.mockResolvedValue({});

    const result = await flushOfflineProgressQueue({ accessToken: token });

    expect(result).toEqual({
      syncedCount: 2,
      failedCount: 0,
      remainingCount: 0,
    });
    expect(apiMocks.markLessonReadingComplete).toHaveBeenCalledWith(
      token,
      "lsn-1",
      undefined,
      "evt-1",
    );
    expect(apiMocks.updateDailyPlanTaskStatus).toHaveBeenCalledWith(
      token,
      "task-9",
      "completed",
    );
    expect(storeMocks.markedLocally).toEqual([
      { accountId: "student-1", slug: "intro-python" },
    ]);
    // Other user's event untouched
    expect(storeMocks.events.map((e) => e.eventId)).toEqual(["evt-other-user"]);
  });

  it("preserves queued events on transient network failures and flags permanent 404/409 conflicts", async () => {
    const token = makeJwt("student-1");
    storeMocks.events = [
      {
        eventId: "evt-net",
        accountId: "student-1",
        dedupeKey: "student-1:lesson_reading:lsn-net",
        type: "lesson_reading_complete",
        payload: { lessonId: "lsn-net", slug: "s1", titleEn: "S1" },
        createdAt: "2026-12-06T09:00:00.000Z",
        updatedAt: "2026-12-06T09:00:00.000Z",
        attempts: 0,
        status: "pending",
        lastError: null,
        nextRetryAt: null,
      },
      {
        eventId: "evt-404",
        accountId: "student-1",
        dedupeKey: "student-1:daily_task:task-missing",
        type: "daily_plan_task_status",
        payload: { taskId: "task-missing", status: "completed" },
        createdAt: "2026-12-06T09:02:00.000Z",
        updatedAt: "2026-12-06T09:02:00.000Z",
        attempts: 0,
        status: "pending",
        lastError: null,
        nextRetryAt: null,
      },
    ];

    apiMocks.markLessonReadingComplete.mockRejectedValue(
      new Error("Temporary network error"),
    );
    apiMocks.updateDailyPlanTaskStatus.mockRejectedValue(
      new ApiClientError("Task not found", 404, "DAILY_TASK_NOT_FOUND"),
    );

    const result = await flushOfflineProgressQueue({ accessToken: token });

    expect(result.syncedCount).toBe(0);
    expect(result.failedCount).toBe(1);
    expect(result.remainingCount).toBe(2);

    const netEvent = storeMocks.events.find((e) => e.eventId === "evt-net");
    expect(netEvent?.status).toBe("pending");
    expect(netEvent?.attempts).toBe(1);
    expect(netEvent?.nextRetryAt).not.toBeNull();

    const conflictEvent = storeMocks.events.find((e) => e.eventId === "evt-404");
    expect(conflictEvent?.status).toBe("failed");
    expect(conflictEvent?.lastError).toBe("Task not found");
  });
});

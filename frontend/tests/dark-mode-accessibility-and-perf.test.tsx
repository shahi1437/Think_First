import fs from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageSelector } from "@/components/language-selector";
import { NotificationCenter } from "@/components/notification-center";
import { ProfileAvatar } from "@/components/profile-avatar";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { DailyPlanClient } from "@/features/growth/daily-plan-client";
import { CodeEditor } from "@/features/workspace/code-editor";
import type { DailyPlanWorkspaceView } from "@/types/growth";
import type { LanguageProgressOverview } from "@/types/learning";
import type { NotificationItemView } from "@/types/notifications";

const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: refreshMock,
  }),
}));

const apiMocks = vi.hoisted(() => ({
  fetchNotifications: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  selectActiveLanguage: vi.fn(),
  updateDailyPlanTaskStatus: vi.fn(),
  regenerateDailyPlan: vi.fn(),
  requestPrivateProfileAvatar: vi.fn(),
}));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return {
    ...actual,
    fetchNotifications: apiMocks.fetchNotifications,
    markNotificationRead: apiMocks.markNotificationRead,
    markAllNotificationsRead: apiMocks.markAllNotificationsRead,
    selectActiveLanguage: apiMocks.selectActiveLanguage,
    updateDailyPlanTaskStatus: apiMocks.updateDailyPlanTaskStatus,
    regenerateDailyPlan: apiMocks.regenerateDailyPlan,
    requestPrivateProfileAvatar: apiMocks.requestPrivateProfileAvatar,
  };
});

describe("Dark Mode, Theme Sync, Accessibility, Optimistic UI & Asset Hardening", () => {
  const storageMap = new Map<string, string>();

  beforeEach(() => {
    vi.clearAllMocks();
    storageMap.clear();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storageMap.set(key, String(value));
        },
        removeItem: (key: string) => {
          storageMap.delete(key);
        },
        clear: () => {
          storageMap.clear();
        },
      },
    });
    document.documentElement.classList.remove("dark");
    document.documentElement.style.colorScheme = "light";
  });

  it("synchronizes ThemeProvider across tabs, updates dynamic theme-color meta, and syncs CodeEditor theme", () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
        <CodeEditor language="python" value="print(1)" onChange={() => {}} />
      </ThemeProvider>,
    );

    const wrapper = document.querySelector("[data-editor-theme]");
    expect(wrapper?.getAttribute("data-editor-theme")).toBe("vs");

    // Toggle to Dark Mode
    fireEvent.click(
      screen.getByRole("button", { name: /Switch to dark theme/i }),
    );
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(wrapper?.getAttribute("data-editor-theme")).toBe("vs-dark");
    const themeMeta = document.querySelector(
      'meta[name="theme-color"][data-tf-dynamic="true"]',
    );
    expect(themeMeta?.getAttribute("content")).toBe("#070d1a");

    // Cross-tab storage event switching back to Light Mode
    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: "tf-theme", newValue: "light" }),
      );
    });
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(wrapper?.getAttribute("data-editor-theme")).toBe("vs");
    expect(themeMeta?.getAttribute("content")).toBe("#f8fafc");
  });

  it("ensures globals.css uses Tailwind v4 @layer utilities with :not([class*=\"dark:...\"]) guards and WCAG dark tokens", () => {
    const cssPath = path.resolve(process.cwd(), "src/app/globals.css");
    const css = fs.readFileSync(cssPath, "utf8");

    expect(css).toContain("@layer utilities {");
    expect(css).toContain('--status-emerald-bg:');
    expect(css).toContain('--status-indigo-ink:');
    expect(css).toContain('--ink-placeholder: #94a3b8;');
    expect(css).toContain(':not([class*="dark:bg-"])');
    expect(css).toContain(':not([class*="dark:text-"])');
    expect(css).toContain(':not([class*="dark:hover:bg-"])');
    expect(css).toContain(':not([class*="dark:border-"])');
  });

  it("verifies Service Worker bounds STATIC_CACHE size and uses theme-aware emergency offline HTML", () => {
    const swPath = path.resolve(process.cwd(), "public/sw.js");
    const sw = fs.readFileSync(swPath, "utf8");

    expect(sw).toContain("MAX_STATIC_CACHE_ENTRIES");
    expect(sw).toContain("trimStaticCache");
    expect(sw).toContain("prefers-color-scheme:dark");
    expect(sw).toContain("tf-theme");
  });

  it("rolls back only the failed NotificationCenter item on concurrent optimistic clicks and shows an alert", async () => {
    const n1: NotificationItemView = {
      id: "notif-1",
      recipient_role: "student",
      category: "assignment",
      title: "First assignment posted",
      body: "Due tomorrow",
      href: "/student/assignments",
      is_read: false,
      read_at: null,
      created_at: "2026-12-08T10:00:00Z",
      metadata: {},
    };
    const n2: NotificationItemView = {
      id: "notif-2",
      recipient_role: "student",
      category: "grading",
      title: "Grade published",
      body: "Score: 95%",
      href: "/student/assignments",
      is_read: false,
      read_at: null,
      created_at: "2026-12-08T10:05:00Z",
      metadata: {},
    };

    apiMocks.fetchNotifications.mockResolvedValue({
      items: [n1, n2],
      unread_count: 2,
    });

    let rejectFirst!: (err: Error) => void;
    let resolveSecond!: (val: NotificationItemView) => void;
    apiMocks.markNotificationRead
      .mockImplementationOnce(
        () =>
          new Promise<NotificationItemView>((_res, rej) => {
            rejectFirst = rej;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<NotificationItemView>((res) => {
            resolveSecond = res;
          }),
      );

    render(<NotificationCenter accessToken="tok-1" activeRole="student" />);
    await waitFor(() => {
      expect(screen.getByTestId("notification-unread-badge")).toHaveTextContent(
        "2",
      );
    });

    fireEvent.click(screen.getByTestId("notification-bell-button"));
    const markButtons = await screen.findAllByRole("button", {
      name: /^Mark read$/i,
    });
    expect(markButtons).toHaveLength(2);

    // Trigger both clicks concurrently -> unread badge optimistically drops to 0
    fireEvent.click(markButtons[0]);
    fireEvent.click(markButtons[1]);
    expect(
      screen.queryByTestId("notification-unread-badge"),
    ).not.toBeInTheDocument();

    // Second succeeds, first fails -> ONLY first rolls back (unread badge = 1) + error alert visible
    resolveSecond({ ...n2, is_read: true, read_at: "2026-12-08T10:06:00Z" });
    rejectFirst(new Error("Temporary database timeout"));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /Temporary database timeout/i,
      );
      expect(screen.getByTestId("notification-unread-badge")).toHaveTextContent(
        "1",
      );
    });
  });

  it("applies optimistic language switching with rollback on error and invalidates problems cache on success", async () => {
    const overview: LanguageProgressOverview = {
      active_language_slug: "python",
      languages: [
        {
          slug: "python",
          display_name: "Python 3",
          monaco_language: "python",
          version_label: "Python 3.12",
          is_enabled: true,
          is_active: true,
          selected_track_slug: "absolute_beginner",
          lessons_completed: 2,
          lessons_total: 10,
          diagnostic_sessions_completed: 1,
          submissions_count: 3,
        },
        {
          slug: "javascript",
          display_name: "JavaScript",
          monaco_language: "javascript",
          version_label: "Node.js 22",
          is_enabled: true,
          is_active: false,
          selected_track_slug: "absolute_beginner",
          lessons_completed: 0,
          lessons_total: 8,
          diagnostic_sessions_completed: 0,
          submissions_count: 0,
        },
      ],
    };

    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    let rejectSwitch!: (err: Error) => void;
    apiMocks.selectActiveLanguage.mockImplementationOnce(
      () =>
        new Promise((_res, rej) => {
          rejectSwitch = rej;
        }),
    );

    render(
      <QueryClientProvider client={queryClient}>
        <LanguageSelector accessToken="tok-1" initialOverview={overview} />
      </QueryClientProvider>,
    );

    const pyTab = screen.getByTestId("lang-tab-python");
    const jsTab = screen.getByTestId("lang-tab-javascript");
    expect(pyTab).toHaveAttribute("aria-selected", "true");

    // Click JavaScript -> optimistic switch happens immediately
    fireEvent.click(jsTab);
    expect(jsTab).toHaveAttribute("aria-selected", "true");

    // Failure rolls back to Python and shows alert
    rejectSwitch(new Error("Language switch failed"));
    await waitFor(() => {
      expect(pyTab).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("alert")).toHaveTextContent(
        /Language switch failed/i,
      );
    });

    // Retry succeeds and invalidates ["problems"] query cache
    apiMocks.selectActiveLanguage.mockResolvedValueOnce({
      ...overview,
      active_language_slug: "javascript",
    });
    fireEvent.click(jsTab);
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["problems"] });
    });
  });

  it("handles concurrent DailyPlanClient optimistic task toggles safely without cross-task rollback corruption", async () => {
    const workspace: DailyPlanWorkspaceView = {
      active_plan: {
        id: "plan-1",
        language_slug: "python",
        plan_date: "2026-12-08",
        version_number: 1,
        is_active: true,
        selected_track_slug: "absolute_beginner",
        available_minutes: 30,
        total_estimated_minutes: 25,
        completed_tasks: 0,
        total_tasks: 2,
        generation_reason_en: "Practice loops",
        generation_reason_bn: "লুপ অনুশীলন",
        created_at: "2026-12-08T00:00:00Z",
        updated_at: "2026-12-08T00:00:00Z",
        tasks: [
          {
            id: "task-a",
            task_order: 1,
            task_type: "lesson",
            skill_slug: "loops",
            target_id: "l-1",
            target_slug: "py-loops",
            title_en: "Loops Lesson",
            title_bn: "লুপ লেসন",
            reason_en: "Foundational",
            reason_bn: "মৌলিক",
            href: "/student/lessons/py-loops",
            estimated_minutes: 10,
            status: "pending",
            completed_at: null,
            completion_evidence_ref: null,
          },
          {
            id: "task-b",
            task_order: 2,
            task_type: "debugging",
            skill_slug: "conditions",
            target_id: "p-1",
            target_slug: "debug-if",
            title_en: "Condition Debug",
            title_bn: "কন্ডিশন ডিবাগ",
            reason_en: "Practice",
            reason_bn: "অনুশীলন",
            href: "/student/problems/p-1",
            estimated_minutes: 15,
            status: "pending",
            completed_at: null,
            completion_evidence_ref: null,
          },
        ],
      },
      history: [],
    };

    let rejectA!: (err: Error) => void;
    let resolveB!: (val: DailyPlanWorkspaceView["active_plan"]) => void;
    apiMocks.updateDailyPlanTaskStatus
      .mockImplementationOnce(
        () =>
          new Promise((_res, rej) => {
            rejectA = rej;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((res) => {
            resolveB = res;
          }),
      );

    render(<DailyPlanClient accessToken="tok-1" initialWorkspace={workspace} />);

    const btnA = screen.getByRole("button", { name: /Mark Loops Lesson completed/i });
    const btnB = screen.getByRole("button", {
      name: /Mark Condition Debug completed/i,
    });

    fireEvent.click(btnA);
    fireEvent.click(btnB);

    // Task B succeeds while Task A fails -> Task B stays completed and ONLY Task A rolls back
    resolveB({
      ...workspace.active_plan,
      completed_tasks: 1,
      tasks: [
        workspace.active_plan.tasks[0],
        { ...workspace.active_plan.tasks[1], status: "completed" },
      ],
    });
    rejectA(new Error("Task A failed"));

    await waitFor(() => {
      expect(screen.getByText(/Task A failed/i)).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /Mark Loops Lesson completed/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /Mark Condition Debug pending/i }),
      ).toBeInTheDocument();
    });
  });

  it("renders ProfileAvatar image with explicit intrinsic dimensions and async decoding", async () => {
    apiMocks.requestPrivateProfileAvatar.mockResolvedValue({
      avatar_path: "avatars/u1.webp",
      signed_url: "https://example.supabase.co/storage/v1/object/sign/avatars/u1.webp",
    });

    render(
      <ProfileAvatar
        accessToken="eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.sig"
        name="Ada Lovelace"
        email="ada@example.edu"
      />,
    );

    const img = await screen.findByRole("img", {
      name: /Ada Lovelace profile photo/i,
    });
    expect(img).toHaveAttribute("width", "36");
    expect(img).toHaveAttribute("height", "36");
    expect(img).toHaveAttribute("decoding", "async");
  });
});

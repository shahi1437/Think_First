import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PushNotificationCard } from "@/components/push-notification-card";
import { updateNotificationPreferences } from "@/lib/api-client";
import { I18nProvider } from "@/i18n/provider";

vi.mock("@/lib/api-client", () => ({
  fetchNotificationPreferences: vi.fn().mockResolvedValue({
    push_enabled: false,
    streak_reminders: true,
    retention_reminders: true,
    assignment_reminders: true,
    announcement_alerts: true,
    quiet_hours_start: 22,
    quiet_hours_end: 7,
    timezone: "Asia/Dhaka",
    daily_push_limit: 3,
    active_subscriptions_count: 0,
  }),
  fetchPushPublicConfig: vi.fn().mockResolvedValue({
    vapid_public_key: null,
    web_push_enabled: false,
  }),
  registerPushSubscription: vi.fn(),
  deletePushSubscription: vi.fn(),
  updateNotificationPreferences: vi.fn(),
}));

describe("Phase 7 Push Notification Card", () => {
  it("renders opt-in toggle, categories, quiet hours, and never auto-requests permission on mount", async () => {
    const requestPermissionSpy = vi.fn();
    Object.defineProperty(window, "Notification", {
      writable: true,
      value: { requestPermission: requestPermissionSpy },
    });

    render(
      <I18nProvider initialLocale="en">
        <PushNotificationCard accessToken="tok" />
      </I18nProvider>,
    );

    expect(screen.getByTestId("push-notification-card")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/Quiet hours: 22:00/i)).toBeInTheDocument();
    });
    expect(screen.getByText("Days-in-a-row reminders")).toBeInTheDocument();
    expect(requestPermissionSpy).not.toHaveBeenCalled();
  });

  it("says so when the site has no push key, and does not claim that reminders are on", async () => {
    const requestPermission = vi.fn();
    Object.defineProperty(window, "Notification", {
      writable: true,
      value: { requestPermission },
    });
    render(
      <I18nProvider initialLocale="en">
        <PushNotificationCard accessToken="tok" />
      </I18nProvider>,
    );
    await screen.findByText(/Quiet hours: 22:00/i);
    fireEvent.click(
      screen.getByRole("switch", { name: "Toggle Push notifications" }),
    );
    expect(
      await screen.findByText("Reminders are not set up on this site yet."),
    ).toBeInTheDocument();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(updateNotificationPreferences).not.toHaveBeenCalled();
  });
});

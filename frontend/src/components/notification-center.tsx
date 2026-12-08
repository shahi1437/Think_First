"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Bell,
  CheckCheck,
  ClipboardCheck,
  GraduationCap,
  Megaphone,
  MessageSquare,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/api-client";
import { safeInternalHref } from "@/lib/auth/roles";
import { formatUtcDateTime } from "@/lib/format-date";
import type { RoleName } from "@/types/identity";
import type {
  NotificationCategory,
  NotificationItemView,
} from "@/types/notifications";

interface NotificationCenterProps {
  accessToken?: string;
  activeRole: RoleName;
}

const CATEGORY_META: Record<
  NotificationCategory,
  { label: string; badgeClass: string; Icon: typeof Bell }
> = {
  assignment: {
    label: "Assignment",
    badgeClass:
      "bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-800/60",
    Icon: ClipboardCheck,
  },
  submission_feedback: {
    label: "Feedback",
    badgeClass:
      "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800/60",
    Icon: MessageSquare,
  },
  grading: {
    label: "Grade",
    badgeClass:
      "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800/60",
    Icon: GraduationCap,
  },
  announcement: {
    label: "Announcement",
    badgeClass:
      "bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800/60",
    Icon: Megaphone,
  },
  classroom: {
    label: "Classroom",
    badgeClass:
      "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
    Icon: Users,
  },
  ai_reminder: {
    label: "AI Reminder",
    badgeClass:
      "bg-teal-50 text-teal-900 border-teal-200 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-800/60",
    Icon: Sparkles,
  },
  system: {
    label: "System",
    badgeClass:
      "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
    Icon: Bell,
  },
};

const NOTIFICATION_CACHE_WINDOW_MS = 20_000;

function formatNotificationTimestamp(iso: string): string {
  return formatUtcDateTime(iso);
}

export function NotificationCenter({
  accessToken,
  activeRole,
}: NotificationCenterProps) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItemView[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [loading, setLoading] = useState(false);
  const [busyAll, setBusyAll] = useState(false);
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);
  const openRef = useRef(open);
  const filterRef = useRef(filter);
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const lastFetchedRef = useRef<{
    at: number;
    unreadOnly: boolean;
    role: RoleName;
  } | null>(null);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    filterRef.current = filter;
  }, [filter]);

  const loadNotifications = useCallback(
    async (unreadOnly: boolean = false, force: boolean = true) => {
      if (!accessToken) return;
      const last = lastFetchedRef.current;
      if (
        !force &&
        last &&
        last.role === activeRole &&
        last.unreadOnly === unreadOnly &&
        Date.now() - last.at < NOTIFICATION_CACHE_WINDOW_MS
      ) {
        return;
      }
      const reqId = ++requestIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const res = await fetchNotifications(accessToken, {
          role: activeRole,
          unread_only: unreadOnly,
          limit: 25,
        });
        if (requestIdRef.current === reqId) {
          setItems(res.items);
          setUnreadCount(res.unread_count);
          lastFetchedRef.current = {
            at: Date.now(),
            unreadOnly,
            role: activeRole,
          };
        }
      } catch (err) {
        if (requestIdRef.current === reqId) {
          setError(
            err instanceof Error ? err.message : "Could not load notifications.",
          );
        }
      } finally {
        if (requestIdRef.current === reqId) {
          setLoading(false);
        }
      }
    },
    [accessToken, activeRole],
  );

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;
    const reqId = ++requestIdRef.current;
    const panelOpen = openRef.current;
    const unreadOnly = panelOpen ? filterRef.current === "unread" : false;
    void fetchNotifications(accessToken, {
      role: activeRole,
      unread_only: unreadOnly,
      limit: 25,
    })
      .then((res) => {
        if (cancelled || requestIdRef.current !== reqId) return;
        setItems(res.items);
        setUnreadCount(res.unread_count);
        lastFetchedRef.current = {
          at: Date.now(),
          unreadOnly,
          role: activeRole,
        };
        if (openRef.current) {
          setError(null);
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled || requestIdRef.current !== reqId) return;
        if (openRef.current) {
          setError(
            err instanceof Error ? err.message : "Could not load notifications.",
          );
        }
        setLoading(false);
        // Keep badge-only failures silent when closed; surface errors when panel is open (CR4-06)
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, activeRole]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onPointerDown(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  if (!accessToken) {
    return null;
  }

  async function handleToggle() {
    const next = !open;
    setOpen(next);
    if (next) {
      await loadNotifications(filter === "unread", true);
    }
  }

  async function handleFilterChange(nextFilter: "all" | "unread") {
    setFilter(nextFilter);
    await loadNotifications(nextFilter === "unread", true);
  }

  async function handleMarkRead(item: NotificationItemView) {
    if (!accessToken || item.is_read || busyAll || pendingIdsRef.current.has(item.id)) {
      return;
    }
    const previousItem = item;
    const optimisticReadAt = new Date().toISOString();
    pendingIdsRef.current.add(item.id);
    setPendingIds(new Set(pendingIdsRef.current));
    setError(null);

    // Optimistic per-item update (safe under concurrent clicks)
    setItems((prev) =>
      filterRef.current === "unread"
        ? prev.filter((n) => n.id !== item.id)
        : prev.map((n) =>
            n.id === item.id
              ? { ...n, is_read: true, read_at: n.read_at ?? optimisticReadAt }
              : n,
          ),
    );
    setUnreadCount((c) => Math.max(0, c - 1));

    try {
      const updated = await markNotificationRead(accessToken, item.id);
      lastFetchedRef.current = null;
      setItems((prev) =>
        filterRef.current === "unread"
          ? prev.filter((n) => n.id !== item.id)
          : prev.map((n) => (n.id === item.id ? updated : n)),
      );
    } catch (err) {
      // Roll back ONLY this failed item without clobbering concurrent updates
      setItems((prev) => {
        if (filterRef.current === "unread") {
          const exists = prev.some((n) => n.id === previousItem.id);
          return exists ? prev : [previousItem, ...prev];
        }
        return prev.map((n) => (n.id === previousItem.id ? previousItem : n));
      });
      setUnreadCount((c) => c + 1);
      setError(
        err instanceof Error
          ? err.message
          : "Could not mark notification as read.",
      );
    } finally {
      pendingIdsRef.current.delete(item.id);
      setPendingIds(new Set(pendingIdsRef.current));
    }
  }

  async function handleMarkAllRead() {
    if (!accessToken || unreadCount === 0 || busyAll) return;
    const prevItems = items;
    const prevUnread = unreadCount;
    const optimisticReadAt = new Date().toISOString();

    setBusyAll(true);
    setError(null);
    setUnreadCount(0);
    setItems((prev) =>
      filter === "unread"
        ? []
        : prev.map((n) => ({
            ...n,
            is_read: true,
            read_at: n.read_at ?? optimisticReadAt,
          })),
    );
    try {
      const res = await markAllNotificationsRead(accessToken, activeRole);
      lastFetchedRef.current = null;
      setUnreadCount(res.unread_count);
    } catch (err) {
      setItems(prevItems);
      setUnreadCount(prevUnread);
      setError(
        err instanceof Error ? err.message : "Could not mark all as read.",
      );
    } finally {
      setBusyAll(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => void handleToggle()}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="notification-bell-button"
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800 dark:hover:text-white"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 ? (
          <span
            data-testid="notification-unread-badge"
            className="absolute -right-1 -top-1 inline-flex min-w-[1.125rem] items-center justify-center rounded-full bg-teal-700 px-1 text-[10px] font-semibold leading-4 text-white tabular-nums dark:bg-indigo-500"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <section
          role="dialog"
          aria-label="Notification Center"
          data-testid="notification-center-panel"
          className="fixed inset-x-3 top-16 z-50 max-h-[80vh] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-[24rem]"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-950 dark:text-slate-100">
                Notifications
              </h2>
              <p className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {unreadCount === 0
                  ? "All caught up"
                  : `${unreadCount} unread update${unreadCount === 1 ? "" : "s"}`}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 ? (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  disabled={busyAll}
                  data-testid="notification-mark-all-read"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Mark all read
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 border-b border-slate-100 bg-slate-50/70 px-4 py-2 dark:border-slate-800 dark:bg-slate-950/60">
            <button
              type="button"
              onClick={() => void handleFilterChange("all")}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                filter === "all"
                  ? "bg-slate-900 text-white dark:bg-indigo-600 dark:text-white"
                  : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => void handleFilterChange("unread")}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                filter === "unread"
                  ? "bg-slate-900 text-white dark:bg-indigo-600 dark:text-white"
                  : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              }`}
            >
              Unread
            </button>
          </div>

          {error && items.length > 0 ? (
            <div
              role="alert"
              className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200"
            >
              {error}
            </div>
          ) : null}

          <div className="max-h-[26rem] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {loading && items.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Loading notifications…
              </div>
            ) : error && items.length === 0 ? (
              <div
                role="alert"
                className="px-4 py-6 text-center text-xs text-rose-700 dark:text-rose-300"
              >
                {error}
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  {filter === "unread"
                    ? "No unread notifications"
                    : "No notifications yet"}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Assignments, grades, class announcements, and retention
                  reminders will appear here.
                </p>
              </div>
            ) : (
              items.map((item) => {
                const meta = CATEGORY_META[item.category];
                const Icon = meta.Icon;
                const isItemBusy = busyAll || pendingIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    data-testid="notification-item"
                    className={`px-4 py-3 transition-colors ${
                      item.is_read
                        ? "bg-white dark:bg-slate-900"
                        : "bg-teal-50/40 dark:bg-teal-950/30"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
                        >
                          <Icon className="h-3 w-3" aria-hidden="true" />
                          {meta.label}
                        </span>
                        {!item.is_read ? (
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-teal-600 dark:bg-teal-400"
                            aria-label="Unread"
                          />
                        ) : null}
                      </div>
                      <span className="shrink-0 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        {formatNotificationTimestamp(item.created_at)}
                      </span>
                    </div>

                    <p className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {item.body}
                    </p>

                    <div className="mt-2 flex items-center justify-between gap-2">
                      {(() => {
                        const safeHref = safeInternalHref(item.href);
                        return safeHref ? (
                          <Link
                            href={safeHref}
                            onClick={() => {
                              void handleMarkRead(item);
                              setOpen(false);
                            }}
                            className="text-xs font-medium text-teal-700 hover:text-teal-900 hover:underline dark:text-teal-300 dark:hover:text-teal-200"
                          >
                            Open →
                          </Link>
                        ) : (
                          <span />
                        );
                      })()}
                      {!item.is_read ? (
                        <button
                          type="button"
                          disabled={isItemBusy}
                          onClick={() => void handleMarkRead(item)}
                          className="text-[11px] font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50 dark:text-slate-300 dark:hover:text-white"
                        >
                          {isItemBusy ? "Updating…" : "Mark read"}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Read
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}

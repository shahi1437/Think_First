"use client";

import {
  Award,
  Flag,
  Flame,
  Plus,
  Shield,
  Trophy,
  UserPlus,
  UserX,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/provider";
import {
  blockSocialUser,
  createStudyGroup,
  fetchMyStudyGroups,
  fetchWeeklyLeaderboard,
  joinStudyGroupByCode,
  leaveStudyGroup,
  reportSocialContent,
  updateLeaderboardOptIn,
} from "@/lib/api-client";
import { isFeatureEnabled } from "@/lib/feature-flags";
import type { StudyGroupView, WeeklyLeaderboardView } from "@/types/social";

interface CommunityHubClientProps {
  accessToken: string;
  initialLeaderboard?: WeeklyLeaderboardView | null;
  initialGroups?: StudyGroupView[] | null;
}

export function CommunityHubClient({
  accessToken,
  initialLeaderboard = null,
  initialGroups = null,
}: CommunityHubClientProps) {
  const { isBn } = useI18n();
  const [tab, setTab] = useState<"leaderboard" | "groups">("leaderboard");
  const [leaderboard, setLeaderboard] = useState<WeeklyLeaderboardView | null>(
    initialLeaderboard,
  );
  const [groups, setGroups] = useState<StudyGroupView[]>(initialGroups ?? []);
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [newInviteCode, setNewInviteCode] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const enabled = isFeatureEnabled("FF_SOCIAL");

  useEffect(() => {
    if (!enabled || !accessToken) return;
    let active = true;
    if (!initialLeaderboard) {
      fetchWeeklyLeaderboard(accessToken)
        .then((d) => {
          if (active) setLeaderboard(d);
        })
        .catch(() => undefined);
    }
    if (!initialGroups) {
      fetchMyStudyGroups(accessToken)
        .then((g) => {
          if (active) setGroups(g);
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [accessToken, enabled, initialLeaderboard, initialGroups]);

  if (!enabled) {
    return (
      <section
        data-testid="social-disabled-notice"
        className="rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900"
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {isBn
            ? "লিডারবোর্ড ও স্টাডি গ্রুপ বর্তমানে নিষ্ক্রিয় আছে।"
            : "Leaderboard and study groups are currently turned off."}
        </p>
      </section>
    );
  }

  async function handleToggleOptIn() {
    if (!leaderboard || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateLeaderboardOptIn(
        accessToken,
        !leaderboard.show_on_leaderboard,
      );
      setLeaderboard(updated);
      setNotice(
        updated.show_on_leaderboard
          ? isBn
            ? "আপনি সাপ্তাহিক লিডারবোর্ডে যুক্ত হয়েছেন (শুধু নাম ও XP দেখাবে)।"
            : "You opted into the scoped weekly leaderboard (display name & weekly XP only)."
          : isBn
            ? "আপনাকে লিডারবোর্ড থেকে লুকানো হয়েছে।"
            : "You opted out — your name is hidden from the leaderboard.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update privacy.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!groupName.trim() || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setNewInviteCode(null);
    try {
      const created = await createStudyGroup(accessToken, {
        name: groupName.trim(),
        description: groupDesc.trim(),
      });
      setGroups((prev) => [created, ...prev]);
      setGroupName("");
      setGroupDesc("");
      setNewInviteCode(created.invite_code_plain ?? null);
      setNotice(
        isBn
          ? `স্টাডি গ্রুপ "${created.name}" তৈরি হয়েছে!`
          : `Study group "${created.name}" created!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create group.");
    } finally {
      setBusy(false);
    }
  }

  async function handleJoinGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!joinCode.trim() || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const joined = await joinStudyGroupByCode(accessToken, joinCode.trim());
      setGroups((prev) => [
        joined,
        ...prev.filter((g) => g.id !== joined.id),
      ]);
      setJoinCode("");
      setNotice(
        isBn
          ? `"${joined.name}" গ্রুপে যুক্ত হয়েছেন!`
          : `Joined "${joined.name}"!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid invite code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleBlock(userId: string) {
    setError(null);
    try {
      await blockSocialUser(accessToken, userId);
      setLeaderboard((prev) =>
        prev
          ? {
              ...prev,
              entries: prev.entries.filter((e) => e.user_id !== userId),
            }
          : prev,
      );
      setGroups((prev) =>
        prev.map((g) => ({
          ...g,
          members: g.members.filter((m) => m.user_id !== userId),
        })),
      );
      setNotice(isBn ? "ব্যবহারকারীকে ব্লক করা হয়েছে।" : "User blocked.");
    } catch {
      setError(isBn ? "ব্লক করা যায়নি।" : "Could not block user.");
    }
  }

  async function handleReport(target: { userId?: string; groupId?: string }) {
    setError(null);
    try {
      await reportSocialContent(accessToken, {
        target_user_id: target.userId,
        group_id: target.groupId,
        reason: "User reported inappropriate name or behavior",
      });
      setNotice(
        isBn
          ? "রিপোর্ট পাঠানো হয়েছে। শিক্ষক/অ্যাডমিন যাচাই করবেন।"
          : "Report submitted for moderator review.",
      );
    } catch {
      setError(isBn ? "রিপোর্ট পাঠানো যায়নি।" : "Could not submit report.");
    }
  }

  async function handleLeaveGroup(groupId: string, name: string) {
    setError(null);
    setNotice(null);
    try {
      await leaveStudyGroup(accessToken, groupId);
      setGroups((prev) => prev.filter((g) => g.id !== groupId));
      setNotice(
        isBn
          ? `"${name}" স্টাডি গ্রুপ ছেড়ে এসেছেন।`
          : `Left study group "${name}".`,
      );
    } catch {
      setError(isBn ? "গ্রুপ ছাড়া যায়নি।" : "Could not leave study group.");
    }
  }

  return (
    <div data-testid="community-hub" className="mx-auto max-w-5xl space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
          {isBn ? "কমিউনিটি · Privacy-First" : "Community · Privacy-First"}
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-950 dark:text-white sm:text-3xl">
          {isBn
            ? "লিডারবোর্ড ও স্টাডি গ্রুপ"
            : "Weekly Leaderboard & Study Groups"}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          {isBn
            ? "শুধুমাত্র আপনার ক্লাস ও স্টাডি গ্রুপের বন্ধুদের সাথে শেখার ধারাবাহিকতা দেখুন। ইমেইল বা কোড কখনো শেয়ার হয় না।"
            : "Compare weekly progress only with your class and study group peers. Emails, code, and test results are never shared."}
        </p>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Community sections"
        className="flex gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "leaderboard"}
          onClick={() => setTab("leaderboard")}
          className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition ${
            tab === "leaderboard"
              ? "bg-indigo-600 text-white"
              : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          }`}
        >
          <Trophy className="h-4 w-4" aria-hidden="true" />
          <span>{isBn ? "লিডারবোর্ড" : "Weekly Leaderboard"}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "groups"}
          onClick={() => setTab("groups")}
          className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition ${
            tab === "groups"
              ? "bg-indigo-600 text-white"
              : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          }`}
        >
          <Users className="h-4 w-4" aria-hidden="true" />
          <span>{isBn ? "স্টাডি গ্রুপ" : "Study Groups"}</span>
        </button>
      </div>

      {notice && (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {error}
        </p>
      )}

      {tab === "leaderboard" && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <Shield
                className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-bold text-slate-950 dark:text-white">
                  {isBn
                    ? "সাপ্তাহিক লিডারবোর্ডে আমার নাম দেখান (Opt-in)"
                    : "Show me on the weekly leaderboard (Opt-in)"}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {isBn
                    ? "ডিফল্টভাবে বন্ধ থাকে। চালু করলে শুধু আপনার নাম ও এই সপ্তাহের XP দেখা যাবে।"
                    : "Off by default. Only your display name and weekly verified XP are shown."}
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(leaderboard?.show_on_leaderboard)}
              aria-label="Toggle leaderboard visibility"
              disabled={busy || !leaderboard}
              onClick={handleToggleOptIn}
              className={`inline-flex min-h-[44px] shrink-0 items-center rounded-xl border px-4 py-2 text-xs font-bold transition ${
                leaderboard?.show_on_leaderboard
                  ? "border-indigo-500 bg-indigo-600 text-white"
                  : "border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              }`}
            >
              {leaderboard?.show_on_leaderboard
                ? isBn
                  ? "চালু · On"
                  : "On"
                : isBn
                  ? "বন্ধ · Off"
                  : "Off"}
            </button>
          </div>

          {leaderboard && leaderboard.entries.length > 0 ? (
            <ol className="space-y-2">
              {leaderboard.entries.map((entry) => (
                <li
                  key={entry.user_id}
                  className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                    entry.is_current_user
                      ? "border-indigo-300 bg-indigo-50/60 dark:border-indigo-700 dark:bg-indigo-950/40"
                      : "border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                      {entry.rank}
                    </span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                      {entry.avatar_initials}
                    </span>
                    <span className="text-sm font-semibold text-slate-950 dark:text-white">
                      {entry.display_name}
                      {entry.is_current_user && (
                        <span className="ml-1.5 text-xs font-normal text-indigo-600 dark:text-indigo-300">
                          ({isBn ? "আপনি" : "You"})
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-indigo-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-indigo-300 dark:ring-slate-700">
                      {entry.weekly_xp} XP
                    </span>
                    {!entry.is_current_user && (
                      <>
                        <button
                          type="button"
                          aria-label={`Report ${entry.display_name}`}
                          onClick={() => handleReport({ userId: entry.user_id })}
                          className="rounded-lg p-2 text-slate-500 hover:bg-slate-200/70 hover:text-amber-700 dark:hover:bg-slate-800"
                        >
                          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Block ${entry.display_name}`}
                          onClick={() => handleBlock(entry.user_id)}
                          className="rounded-lg p-2 text-slate-500 hover:bg-slate-200/70 hover:text-rose-700 dark:hover:bg-slate-800"
                        >
                          <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
              {isBn
                ? "এখনো কেউ অপ্ট-ইন করেননি। উপরের সুইচ চালু করে অথবা স্টাডি গ্রুপে যুক্ত হয়ে শুরু করুন।"
                : "No opted-in classmates or study-group peers yet. Turn on the switch above or join a study group to begin."}
            </p>
          )}
        </section>
      )}

      {tab === "groups" && (
        <section className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            {/* Create study group */}
            <form
              onSubmit={handleCreateGroup}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
                <Plus className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                {isBn ? "নতুন স্টাডি গ্রুপ তৈরি করুন" : "Create a Study Group"}
              </h2>
              <input
                type="text"
                required
                minLength={3}
                maxLength={60}
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder={
                  isBn ? "গ্রুপের নাম (যেমন: পাইথন লুপস)" : "Group name (e.g. Python Loops Squad)"
                }
                aria-label="Study group name"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="text"
                maxLength={240}
                value={groupDesc}
                onChange={(e) => setGroupDesc(e.target.value)}
                placeholder={isBn ? "সংক্ষিপ্ত বিবরণ (ঐচ্ছিক)" : "Short description (optional)"}
                aria-label="Study group description"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {isBn ? "গ্রুপ তৈরি করুন" : "Create Group"}
              </button>
              {newInviteCode && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-950 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-100">
                  {isBn ? "ইনভাইট কোড (বন্ধুদের দিন):" : "Share this invite code:"}{" "}
                  <code className="rounded bg-white px-2 py-0.5 font-mono font-bold text-indigo-700 dark:bg-slate-900 dark:text-indigo-300">
                    {newInviteCode}
                  </code>
                </div>
              )}
            </form>

            {/* Join study group */}
            <form
              onSubmit={handleJoinGroup}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
                <UserPlus className="h-4 w-4 text-teal-600" aria-hidden="true" />
                {isBn ? "ইনভাইট কোড দিয়ে যোগ দিন" : "Join with Invite Code"}
              </h2>
              <input
                type="text"
                required
                minLength={6}
                maxLength={32}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder={isBn ? "৮ অক্ষরের ইনভাইট কোড" : "8-character invite code"}
                aria-label="Study group invite code"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm uppercase dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {isBn ? "গ্রুপে যোগ দিন" : "Join Study Group"}
              </button>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isBn
                  ? "গ্রুপে শুধু সদস্যদের স্ট্রিক ও ব্যাজ সংখ্যা দেখা যায় — কোড কখনো দেখানো হয় না।"
                  : "Groups show member milestones only (streaks, badges, weekly XP) — never source code."}
              </p>
            </form>
          </div>

          {/* Group list */}
          <div className="space-y-4">
            {groups.map((grp) => (
              <article
                key={grp.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-950 dark:text-white">
                      {grp.name}
                    </h3>
                    {grp.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {grp.description}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {grp.member_count}/{grp.max_members}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleLeaveGroup(grp.id, grp.name)}
                      aria-label={`Leave group ${grp.name}`}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <span>{isBn ? "ছেড়ে দিন" : "Leave"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReport({ groupId: grp.id })}
                      aria-label={`Report group ${grp.name}`}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isBn ? "রিপোর্ট" : "Report"}</span>
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {grp.members.map((m) => (
                    <div
                      key={m.user_id}
                      className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-100 font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                          {m.avatar_initials}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {m.display_name}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-0.5">
                          <Flame className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                          {m.current_streak}d
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <Award className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
                          {m.badges_unlocked}
                        </span>
                        <span className="font-bold text-indigo-700 dark:text-indigo-300">
                          {m.weekly_xp} XP
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

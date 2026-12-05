"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  removePrivateProfileAvatar,
  requestPrivateProfile,
  requestPrivateProfileAvatar,
  requestPrivateProfileSummary,
  uploadPrivateProfileAvatar,
  type PrivateProfile,
  type PrivateProfileAvatar,
  type PrivateProfileSummary,
} from "@/lib/api-client";

type Portal = "student" | "teacher" | "admin";
type Field = [key: string, label: string, type?: "url" | "number" | "multiline"];
const COMMON: Field[] = [["institution", "Institution"], ["department", "Department"], ["biography", "Biography", "multiline"]];
const STUDENT: Field[] = [
  ["academic_id", "Academic ID (private and self-reported)"], ["semester", "Semester or academic year"],
  ["github", "GitHub", "url"], ["linkedin", "LinkedIn", "url"], ["portfolio", "Portfolio", "url"],
];
const TEACHER: Field[] = [
  ["designation", "Designation"], ["qualifications", "Academic qualifications", "multiline"],
  ["teaching_years", "Years teaching", "number"], ["expertise", "Areas of expertise", "multiline"],
  ["research_interests", "Research interests", "multiline"], ["github", "GitHub", "url"],
  ["linkedin", "LinkedIn", "url"], ["scholar", "Google Scholar", "url"], ["website", "Professional website", "url"],
];

const inputClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white";

export function ProfileEditor({
  accessToken,
  portal,
  initialEditing = false,
}: {
  accessToken: string;
  portal: Portal;
  initialEditing?: boolean;
}) {
  const [profile, setProfile] = useState<PrivateProfile | null>(null);
  const [summary, setSummary] = useState<PrivateProfileSummary | null>(null);
  const [avatar, setAvatar] = useState<PrivateProfileAvatar | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState("");
  const [summaryUnavailable, setSummaryUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const roleFields = portal === "student" ? STUDENT : portal === "teacher" ? TEACHER : [];

  useEffect(() => {
    const controller = new AbortController();
    void requestPrivateProfile(accessToken, portal, { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) {
          setProfile(value);
          if (initialEditing && (portal !== "teacher" || value.authorized_instructor)) {
            setEditing(true);
          }
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load your profile.");
      });
    void requestPrivateProfileSummary(accessToken, portal, { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) {
          setSummary(value);
          setSummaryUnavailable(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSummary(null);
          setSummaryUnavailable(true);
        }
      });
    void requestPrivateProfileAvatar(accessToken, { signal: controller.signal })
      .then((value) => { if (!controller.signal.aborted) setAvatar(value); })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAvatar(null);
          setAvatarError("Your profile photo could not be loaded. Refresh to try again.");
        }
      });
    return () => controller.abort();
  }, [accessToken, initialEditing, portal, attempt]);

  useEffect(() => {
    return () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    };
  }, [avatarPreview]);

  useEffect(() => {
    const handleAvatarUpdate = (event: Event) => {
      const { detail } = event as CustomEvent<string | null>;
      setAvatar((current) => current ? { ...current, signed_url: detail } : current);
    };
    window.addEventListener("profile-avatar-updated", handleAvatarUpdate);
    return () => window.removeEventListener("profile-avatar-updated", handleAvatarUpdate);
  }, []);

  function publishAvatarUpdate(signedUrl: string | null) {
    window.dispatchEvent(new CustomEvent("profile-avatar-updated", { detail: signedUrl }));
  }

  async function uploadAvatar(file: File) {
    setAvatarError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setAvatarError("Choose a JPG, PNG, or WebP image.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setAvatarError("Choose an image no larger than 2 MB.");
      return;
    }
    setAvatarPreview(URL.createObjectURL(file));
    setAvatarBusy(true);
    try {
      const result = await uploadPrivateProfileAvatar(accessToken, file);
      setAvatar(result);
      setAvatarPreview(null);
      publishAvatarUpdate(result.signed_url);
      if (result.cleanup_pending) {
        setAvatarError("Photo saved. Previous photo cleanup is pending.");
      }
    } catch (failure: unknown) {
      setAvatarPreview(null);
      setAvatarError(failure instanceof Error ? failure.message : "Could not upload your photo.");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function removeAvatar() {
    if (avatarBusy) return;
    setAvatarError("");
    setAvatarBusy(true);
    try {
      const result = await removePrivateProfileAvatar(accessToken);
      setAvatar(result);
      publishAvatarUpdate(null);
      if (result.cleanup_pending) {
        setAvatarError("Photo removed. Storage cleanup is pending.");
      }
    } catch (failure: unknown) {
      setAvatarError(failure instanceof Error ? failure.message : "Could not remove your photo.");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const read = (fields: Field[]) => Object.fromEntries(fields.map(([key, , type]) => {
      const value = String(form.get(key) ?? "").trim();
      return [key, value ? (type === "number" ? Number(value) : value) : null];
    }));
    const update = { full_name: String(form.get("full_name") ?? ""), common: read(COMMON),
      ...(portal === "admin" ? {} : { [portal]: read(roleFields) }) };
    setSaving(true);
    setError("");
    try {
      setProfile(await requestPrivateProfile(accessToken, portal, { update }));
      if (update.full_name) {
        window.dispatchEvent(new CustomEvent("profile-name-updated", { detail: update.full_name }));
      }
      setEditing(false);
      setDirty(false);
      setNotice("Profile saved.");
    } catch (failure: unknown) {
      setError(failure instanceof Error ? failure.message : "Could not save your profile.");
    } finally {
      setSaving(false);
    }
  }

  function field([key, label, type]: Field, value: string | number | null | undefined) {
    return <label key={key} className="block space-y-1 text-sm">
      <span>{label}</span>
      {editing ? type === "multiline"
        ? <textarea className={inputClass} name={key} defaultValue={value ?? ""} maxLength={1200} rows={4} />
        : <input className={inputClass} name={key} defaultValue={value ?? ""} type={type ?? "text"}
            maxLength={type === "url" ? 2083 : 160} min={type === "number" ? 0 : undefined}
            max={type === "number" ? 80 : undefined} required={key === "full_name"} />
        : <span className="block whitespace-pre-wrap break-words text-slate-600 dark:text-slate-300">{value ?? "Not provided"}</span>}
    </label>;
  }

  const initials = profile?.full_name?.trim().split(/\s+/).slice(0, 2)
    .map((word) => word[0]).join("").toUpperCase() || "TF";
  const visibleAvatar = avatarPreview || avatar?.signed_url;

  return <section className="mx-auto max-w-4xl space-y-5">
    <header className="flex flex-wrap items-center gap-4">
      <div
        aria-label={visibleAvatar ? `${profile?.full_name || "Your"} profile photo` : undefined}
        aria-hidden={!visibleAvatar}
        className="flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 bg-cover bg-center text-lg font-semibold text-white"
        role={visibleAvatar ? "img" : undefined}
        style={visibleAvatar ? { backgroundImage: `url("${visibleAvatar}")` } : undefined}
      >
        {!visibleAvatar && initials}
      </div>
      <div><h1 className="text-2xl font-semibold">{profile?.full_name || "My profile"}</h1>
        <p className="text-sm capitalize">{portal} {profile?.authorized_instructor && portal === "teacher" ? "· Authorized instructor" : ""}</p>
      </div>
    </header>
    <div className="flex flex-wrap items-center gap-3">
      <label className="cursor-pointer rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-600">
        {avatarBusy ? "Saving photo…" : avatar?.avatar_path ? "Replace photo" : "Add photo"}
        <input
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          disabled={avatarBusy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) void uploadAvatar(file);
            event.currentTarget.value = "";
          }}
          type="file"
        />
      </label>
      {avatar?.avatar_path && <button
        className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-600"
        disabled={avatarBusy}
        onClick={() => void removeAvatar()}
        type="button"
      >Remove photo</button>}
      {avatarBusy && <progress aria-label="Uploading profile photo" className="h-2 w-32" />}
      {avatarError && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{avatarError}</p>}
    </div>
    {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!profile && (error ? <button onClick={() => { setError(""); setAttempt(attempt + 1); }}>Try again</button>
      : <p role="status">Loading your profile…</p>)}
    {profile && <form className="space-y-5 rounded-xl border border-slate-200 p-4 dark:border-slate-700"
      onChange={() => setDirty(true)} onSubmit={save}>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Profile completion: {profile.completion_percent}%
        <span className="sr-only">. Optional and does not affect portal access.</span>
      </p>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Account created {new Date(profile.account_created_at).toLocaleDateString()}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {field(["full_name", "Full name"], profile.full_name)}
        <p className="break-all text-sm">Email <span className="block">{profile.email}</span></p>
        {COMMON.map((item) => field(item, profile.common[item[0]]))}
        {roleFields.map((item) => field(item, portal === "student" ? profile.student?.[item[0]] : profile.teacher?.[item[0]]))}
      </div>
      {editing ? <div className="flex gap-3">
        <button className="rounded bg-indigo-600 px-3 py-2 text-white" disabled={saving} type="submit">{saving ? "Saving…" : "Save changes"}</button>
        <button type="button" disabled={saving} onClick={() => {
          if (dirty && !window.confirm("Discard your unsaved profile changes?")) return;
          setEditing(false);
          setDirty(false);
          setError("");
        }}>Cancel</button>
      </div> : (portal !== "teacher" || profile.authorized_instructor) && <button type="button" className="rounded bg-indigo-600 px-3 py-2 text-white"
        onClick={() => { setNotice(""); setEditing(true); }}>Edit profile</button>}
    </form>}
    {portal === "student" && summary?.student && <section aria-labelledby="student-progress-heading" className="space-y-3">
      <h2 className="text-xl font-semibold" id="student-progress-heading">Verified learning progress</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[
          ["Distinct problems solved", summary.student.distinct_problems_solved],
          ["Accepted submissions", summary.student.accepted_submissions],
          ["Completed lessons", summary.student.completed_lessons],
          ["Learning streak", `${summary.student.learning_streak_days} days`],
          ["Joined classrooms", summary.student.joined_classrooms],
          ["Submission success rate", summary.student.submission_success_rate === null
            ? "No gradeable submissions" : `${summary.student.submission_success_rate}%`],
        ].map(([label, value]) => <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700" key={label}>
          <p className="text-sm text-slate-600 dark:text-slate-300">{label}</p>
          <p className="mt-1 text-xl font-semibold">{value}</p>
        </div>)}
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Recent learning days: {summary.student.recent_activity_days.length
          ? summary.student.recent_activity_days.map((day) => new Date(`${day}T12:00:00`).toLocaleDateString()).join(", ")
          : "No recorded learning activity yet."}
      </p>
    </section>}
    {profile && portal === "student" && profile.learning_preferences && <section
      aria-labelledby="learning-preferences-heading"
      className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700"
    >
      <h2 className="text-xl font-semibold" id="learning-preferences-heading">Learning preferences</h2>
      <dl className="grid gap-3 sm:grid-cols-2">
        {Object.entries(profile.learning_preferences).map(([key, value]) => (
          <div key={key}>
            <dt className="text-sm capitalize text-slate-600 dark:text-slate-300">
              {key.replaceAll("_", " ")}
            </dt>
            <dd>{key === "daily_practice_minutes" ? `${value} minutes` : value}</dd>
          </div>
        ))}
      </dl>
      <Link className="text-sm underline" href="/student/settings">Manage learning preferences</Link>
    </section>}
    {summaryUnavailable && <p className="text-sm text-slate-600 dark:text-slate-300" role="status">
      Verified profile statistics are temporarily unavailable.
    </p>}
    {portal === "teacher" && summary?.teacher && <section aria-labelledby="teacher-portfolio-heading" className="space-y-3">
      <h2 className="text-xl font-semibold" id="teacher-portfolio-heading">Teaching portfolio</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[
          ["Active classrooms", summary.teacher.active_classrooms],
          ["Distinct enrolled students", summary.teacher.distinct_enrolled_students],
          ["Published assignments", summary.teacher.published_assignments],
          ["Reviewed submissions", summary.teacher.reviewed_submissions],
          ["Pending reviews", summary.teacher.pending_reviews],
        ].map(([label, value]) => <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700" key={label}>
          <p className="text-sm text-slate-600 dark:text-slate-300">{label}</p>
          <p className="mt-1 text-xl font-semibold">{value}</p>
        </div>)}
      </div>
    </section>}
    <nav aria-label="Profile resources" className="flex flex-wrap gap-4 text-sm underline">
      {portal === "student" && <>
        <Link href="/student/settings">Learning preferences</Link>
        <Link href="/student/dna">Learning DNA</Link>
        <Link href="/student/history">Learning history</Link>
      </>}
      {portal === "teacher" && <Link href="/teacher/classes">My classrooms</Link>}
      <Link href={`/forgot-password?portal=${portal}`}>Password recovery</Link>
    </nav>
  </section>;
}

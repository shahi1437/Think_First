"use client";

import { useTx } from "@/i18n/phrases";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { DownloadDataButton } from "@/features/profile/download-data-button";
import { DeleteAccountPanel } from "@/features/profile/delete-account-panel";
import { ProfileSkeleton } from "@/components/ui/skeleton";
import {
  getAccessTokenSubject,
  removePrivateProfileAvatar,
  requestPrivateProfile,
  requestPrivateProfileAvatar,
  requestPrivateProfileSummary,
  uploadPrivateProfileAvatar,
  type PrivateProfile,
  type PrivateProfileAvatar,
  type PrivateProfileSummary,
} from "@/lib/api-client";
import {
  type ProfileAvatarUpdateDetail,
  type ProfileNameUpdateDetail,
} from "@/components/profile-avatar";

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

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const MAX_AVATAR_PIXELS = 25_000_000;
const inputClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white";

interface CropSelection {
  image: HTMLImageElement;
  url: string;
  width: number;
  height: number;
}

export function ProfileEditor({
  accessToken,
  portal,
  initialEditing = false,
}: {
  accessToken: string;
  portal: Portal;
  initialEditing?: boolean;
}) {
  const tx = useTx();
  const [profile, setProfile] = useState<PrivateProfile | null>(null);
  const [summary, setSummary] = useState<PrivateProfileSummary | null>(null);
  const [avatar, setAvatar] = useState<PrivateProfileAvatar | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [cropSelection, setCropSelection] = useState<CropSelection | null>(null);
  const [cropX, setCropX] = useState(50);
  const [cropY, setCropY] = useState(50);
  const [cropZoom, setCropZoom] = useState(1);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarUploadPercent, setAvatarUploadPercent] = useState<number | null>(null);
  const [avatarError, setAvatarError] = useState("");
  const [summaryUnavailable, setSummaryUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const cropSourceUrl = useRef<string | null>(null);
  const cropLoadGeneration = useRef(0);
  const avatarReadGeneration = useRef(0);
  const currentAccountId = useRef<string | null>(null);
  const mounted = useRef(true);
  const accountId = getAccessTokenSubject(accessToken);
  const roleFields = portal === "student" ? STUDENT : portal === "teacher" ? TEACHER : [];

  useLayoutEffect(() => {
    currentAccountId.current = accountId;
  }, [accountId]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const avatarGeneration = ++avatarReadGeneration.current;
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
      .then((value) => {
        if (!controller.signal.aborted && avatarGeneration === avatarReadGeneration.current) {
          setAvatar(value);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAvatar(null);
          setAvatarError("Your profile photo could not be loaded. Refresh to try again.");
        }
      });
    return () => {
      controller.abort();
      if (avatarGeneration === avatarReadGeneration.current) avatarReadGeneration.current += 1;
    };
  }, [accessToken, initialEditing, portal, attempt]);

  useEffect(() => {
    return () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    };
  }, [avatarPreview]);

  useEffect(() => () => {
    cropLoadGeneration.current += 1;
    if (cropSourceUrl.current) URL.revokeObjectURL(cropSourceUrl.current);
  }, []);

  useEffect(() => {
    const handleAvatarUpdate = (event: Event) => {
      const { detail } = event as CustomEvent<ProfileAvatarUpdateDetail>;
      if (!accountId || detail.accountId !== accountId) return;
      avatarReadGeneration.current += 1;
      setAvatar(detail.avatar);
    };
    window.addEventListener("profile-avatar-updated", handleAvatarUpdate);
    return () => window.removeEventListener("profile-avatar-updated", handleAvatarUpdate);
  }, [accountId]);

  function publishAvatarUpdate(avatar: PrivateProfileAvatar, source: "editor" | "refresh" = "editor") {
    if (!accountId || currentAccountId.current !== accountId || !mounted.current) return;
    window.dispatchEvent(new CustomEvent<ProfileAvatarUpdateDetail>("profile-avatar-updated", {
      detail: { accountId, avatar, source },
    }));
  }

  function clearCropSelection() {
    cropLoadGeneration.current += 1;
    if (cropSourceUrl.current) URL.revokeObjectURL(cropSourceUrl.current);
    cropSourceUrl.current = null;
    setCropSelection(null);
  }

  function selectAvatar(file: File) {
    setAvatarError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setAvatarError("Choose a JPG, PNG, or WebP image.");
      return;
    }
    if (!file.size || file.size > MAX_AVATAR_BYTES) {
      setAvatarError("Choose an image no larger than 2 MB.");
      return;
    }

    const generation = ++cropLoadGeneration.current;
    const url = URL.createObjectURL(file);
    if (cropSourceUrl.current) URL.revokeObjectURL(cropSourceUrl.current);
    cropSourceUrl.current = url;
    const image = new Image();
    image.onload = () => {
      if (generation !== cropLoadGeneration.current) {
        URL.revokeObjectURL(url);
        return;
      }
      if (!image.naturalWidth || !image.naturalHeight ||
          image.naturalWidth * image.naturalHeight > MAX_AVATAR_PIXELS) {
        clearCropSelection();
        setAvatarError("The selected image is invalid or exceeds safe image limits.");
        return;
      }
      setCropX(50);
      setCropY(50);
      setCropZoom(1);
      setCropSelection({
        image,
        url,
        width: image.naturalWidth,
        height: image.naturalHeight,
      });
    };
    image.onerror = () => {
      if (generation === cropLoadGeneration.current) {
        clearCropSelection();
        setAvatarError("The selected image could not be opened.");
      }
    };
    image.src = url;
  }

  async function uploadAvatar() {
    if (!cropSelection || avatarBusy) return;
    setAvatarError("");
    setAvatarUploadPercent(null);
    setAvatarBusy(true);
    try {
      const cropSize = Math.min(cropSelection.width, cropSelection.height) / cropZoom;
      const sourceX = (cropSelection.width - cropSize) * (cropX / 100);
      const sourceY = (cropSelection.height - cropSize) * (cropY / 100);
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 512;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Your browser could not prepare the profile photo.");
      context.drawImage(
        cropSelection.image,
        sourceX,
        sourceY,
        cropSize,
        cropSize,
        0,
        0,
        canvas.width,
        canvas.height,
      );
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((value) => {
          if (value) resolve(value);
          else reject(new Error("Your browser could not prepare the profile photo."));
        }, "image/webp", 0.9);
      });
      if (!["image/jpeg", "image/png", "image/webp"].includes(blob.type)) {
        throw new Error("Your browser could not prepare the profile photo.");
      }
      const croppedFile = new File([blob], "profile-avatar.webp", { type: blob.type });
      setAvatarPreview(URL.createObjectURL(croppedFile));
      const result = await uploadPrivateProfileAvatar(accessToken, croppedFile, setAvatarUploadPercent);
      if (!mounted.current || currentAccountId.current !== accountId) return;
      setAvatar(result);
      setAvatarPreview(null);
      clearCropSelection();
      publishAvatarUpdate(result);
      if (result.cleanup_pending) {
        setAvatarError("Photo saved. Previous photo cleanup is pending.");
      }
    } catch (failure: unknown) {
      if (!mounted.current || currentAccountId.current !== accountId) return;
      setAvatarPreview(null);
      setAvatarError(failure instanceof Error ? failure.message : "Could not upload your photo.");
    } finally {
      if (mounted.current && currentAccountId.current === accountId) setAvatarBusy(false);
    }
  }

  async function removeAvatar() {
    if (avatarBusy) return;
    setAvatarError("");
    setAvatarBusy(true);
    try {
      const result = await removePrivateProfileAvatar(accessToken);
      if (!mounted.current || currentAccountId.current !== accountId) return;
      setAvatar(result);
      publishAvatarUpdate(result);
      if (result.cleanup_pending) {
        setAvatarError("Photo removed. Storage cleanup is pending.");
      }
    } catch (failure: unknown) {
      if (!mounted.current || currentAccountId.current !== accountId) return;
      setAvatarError(failure instanceof Error ? failure.message : "Could not remove your photo.");
    } finally {
      if (mounted.current && currentAccountId.current === accountId) setAvatarBusy(false);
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
      const updatedProfile = await requestPrivateProfile(accessToken, portal, { update });
      if (!mounted.current || currentAccountId.current !== accountId) return;
      setProfile(updatedProfile);
      if (update.full_name && accountId && currentAccountId.current === accountId && mounted.current) {
        window.dispatchEvent(new CustomEvent<ProfileNameUpdateDetail>("profile-name-updated", {
          detail: { accountId, name: update.full_name },
        }));
      }
      setEditing(false);
      setDirty(false);
      setNotice("Profile saved.");
    } catch (failure: unknown) {
      if (!mounted.current || currentAccountId.current !== accountId) return;
      setError(failure instanceof Error ? failure.message : "Could not save your profile.");
    } finally {
      if (mounted.current && currentAccountId.current === accountId) setSaving(false);
    }
  }

  function field([key, label, type]: Field, value: string | number | null | undefined) {
    const fieldId = `profile-field-${portal}-${key}`;
    return <label key={key} htmlFor={editing ? fieldId : undefined} className="block space-y-1 text-sm">
      <span>{label}</span>
      {editing ? type === "multiline"
        ? <textarea id={fieldId} className={inputClass} name={key} defaultValue={value ?? ""} maxLength={1200} rows={4}
            disabled={saving} />
        : <input id={fieldId} className={inputClass} name={key} defaultValue={value ?? ""} type={type ?? "text"}
            maxLength={key === "full_name" ? 120 : type === "url" ? 2083 : 160}
            min={type === "number" ? 0 : undefined}
            max={type === "number" ? 80 : undefined} required={key === "full_name"} disabled={saving} />
        : <span className="block whitespace-pre-wrap break-words text-slate-600 dark:text-slate-300">{value ?? tx("Not provided")}</span>}
    </label>;
  }

  const initials = profile?.full_name?.trim().split(/\s+/).slice(0, 2)
    .map((word) => word[0]).join("").toUpperCase() || "TF";
  const visibleAvatar = avatarPreview || avatar?.signed_url;
  const cropImageWidth = cropSelection
    ? Math.max(100, (100 * cropSelection.width) / cropSelection.height) * cropZoom
    : 100;
  const cropImageHeight = cropSelection
    ? Math.max(100, (100 * cropSelection.height) / cropSelection.width) * cropZoom
    : 100;

  return <section className="mx-auto max-w-4xl space-y-5">
    <header className="flex flex-wrap items-center gap-4">
      <div
        aria-hidden={!visibleAvatar}
        className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-indigo-600 text-lg font-semibold text-white"
      >
        {visibleAvatar ? (
          // Signed URLs are private and short-lived; load directly with intrinsic dimensions and error fallback.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            alt={`${profile?.full_name || "Your"} profile photo`}
            className="h-full w-full object-cover"
            decoding="async"
            height={56}
            onError={() => {
              if (!avatarPreview) {
                setAvatar((prev) => (prev ? { ...prev, signed_url: null } : null));
              }
            }}
            src={visibleAvatar}
            width={56}
          />
        ) : (
          initials
        )}
      </div>
      <div><h1 className="text-2xl font-semibold">{profile?.full_name || tx("My profile")}</h1>
        <p className="text-sm capitalize">{portal} {profile?.authorized_instructor && portal === "teacher" ? tx("· Authorized instructor") : ""}</p>
      </div>
    </header>
    <div className="flex flex-wrap items-center gap-3">
      <label className="cursor-pointer rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-600">
        {avatarBusy ? tx("Saving photo…") : cropSelection ? tx("Choose another photo") : avatar?.avatar_path ? tx("Replace photo") : tx("Add photo")}
        <input
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          disabled={avatarBusy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) selectAvatar(file);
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
      >{tx("Remove photo")}</button>}
      {avatarBusy && <div aria-live="polite" className="flex items-center gap-2 text-sm" role="status">
        <progress
          aria-label={tx("Uploading profile photo")}
          className="h-2 w-32"
          max={100}
          value={avatarUploadPercent ?? undefined}
        />
        <span>{avatarUploadPercent === null
          ? tx("Preparing photo…")
          : avatarUploadPercent === 100
            ? tx("Upload complete; waiting for server confirmation…")
            : `Uploading photo: ${avatarUploadPercent}%`}</span>
      </div>}
      {avatarError && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{avatarError}</p>}
    </div>
    {cropSelection && <section aria-labelledby="avatar-crop-heading" className="space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <div>
        <h2 className="text-lg font-semibold" id="avatar-crop-heading">{tx("Crop your photo")}</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">{tx("Adjust the square preview. Your image is resized before it is uploaded.")}</p>
      </div>
      <div
        aria-label={tx("Profile photo crop preview")}
        className="h-64 w-64 max-w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
        role="img"
        style={{
          backgroundImage: `url("${cropSelection.url}")`,
          backgroundPosition: `${cropX}% ${cropY}%`,
          backgroundRepeat: "no-repeat",
          backgroundSize: `${cropImageWidth}% ${cropImageHeight}%`,
        }}
      />
      <div className="grid max-w-xl gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span>{tx("Horizontal position")}</span>
          <input aria-label={tx("Horizontal position")} className="block w-full" type="range"
            min={0} max={100} value={cropX} onChange={(event) => setCropX(Number(event.target.value))} />
        </label>
        <label className="space-y-1 text-sm">
          <span>{tx("Vertical position")}</span>
          <input aria-label={tx("Vertical position")} className="block w-full" type="range"
            min={0} max={100} value={cropY} onChange={(event) => setCropY(Number(event.target.value))} />
        </label>
        <label className="space-y-1 text-sm">
          <span>{tx("Zoom")}</span>
          <input aria-label={tx("Zoom")} className="block w-full" type="range"
            min={1} max={3} step={0.1} value={cropZoom}
            onChange={(event) => setCropZoom(Number(event.target.value))} />
        </label>
      </div>
      <div className="flex gap-3">
        <button className="rounded bg-indigo-600 px-3 py-2 text-white" disabled={avatarBusy}
          onClick={() => void uploadAvatar()} type="button">
          {avatarBusy ? tx("Saving photo…") : tx("Save photo")}
        </button>
        <button disabled={avatarBusy} onClick={clearCropSelection} type="button">{tx("Cancel")}</button>
      </div>
    </section>}
    {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!profile && (error ? <button onClick={() => { setError(""); setAttempt(attempt + 1); }}>{tx("Try again")}</button>
      : <ProfileSkeleton label={tx("Loading your profile…")} />)}
    {profile && <form className="space-y-5 rounded-xl border border-slate-200 p-4 dark:border-slate-700"
      onChange={() => setDirty(true)} onSubmit={save}>
      <p className="text-sm text-slate-600 dark:text-slate-300">{tx("Profile completion:")}{" "}{profile.completion_percent}%
        <span className="sr-only">{tx(". Optional and does not affect portal access.")}</span>
      </p>
      <p className="text-sm text-slate-600 dark:text-slate-300">{tx("Account created")}{" "}{new Date(profile.account_created_at).toLocaleDateString()}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {field(["full_name", "Full name"], profile.full_name)}
        <p className="break-all text-sm">{tx("Email")}{" "}<span className="block">{profile.email}</span></p>
        {COMMON.map((item) => field(item, profile.common[item[0]]))}
        {roleFields.map((item) => field(item, portal === "student" ? profile.student?.[item[0]] : profile.teacher?.[item[0]]))}
      </div>
      {editing ? <div className="flex gap-3">
        <button className="rounded bg-indigo-600 px-3 py-2 text-white" disabled={saving} type="submit">{saving ? tx("Saving…") : tx("Save changes")}</button>
        <button type="button" disabled={saving} onClick={() => {
          if (dirty && !window.confirm("Discard your unsaved profile changes?")) return;
          setEditing(false);
          setDirty(false);
          setError("");
        }}>{tx("Cancel")}</button>
      </div> : (portal !== "teacher" || profile.authorized_instructor) && <button type="button" className="rounded bg-indigo-600 px-3 py-2 text-white"
        onClick={() => { setNotice(""); setEditing(true); }}>{tx("Edit profile")}</button>}
    </form>}
    {portal === "student" && summary?.student && <section aria-labelledby="student-progress-heading" className="space-y-3">
      <h2 className="text-xl font-semibold" id="student-progress-heading">{tx("Verified learning progress")}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[
          ["Distinct problems solved", summary.student.distinct_problems_solved],
          ["Accepted submissions", summary.student.accepted_submissions],
          ["Completed lessons", summary.student.completed_lessons],
          ["Days in a row", `${summary.student.learning_streak_days} days`],
          ["Joined classrooms", summary.student.joined_classrooms],
          ["Submission success rate", summary.student.submission_success_rate === null
            ? "No gradeable submissions" : `${summary.student.submission_success_rate}%`],
        ].map(([label, value]) => <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700" key={label}>
          <p className="text-sm text-slate-600 dark:text-slate-300">{label}</p>
          <p className="mt-1 text-xl font-semibold">{value}</p>
        </div>)}
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-300">{tx("Recent learning days:")}{" "}{summary.student.recent_activity_days.length
          ? summary.student.recent_activity_days.map((day) => new Date(`${day}T12:00:00`).toLocaleDateString()).join(", ")
          : tx("No recorded learning activity yet.")}
      </p>
    </section>}
    {profile && portal === "student" && profile.learning_preferences && <section
      aria-labelledby="learning-preferences-heading"
      className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700"
    >
      <h2 className="text-xl font-semibold" id="learning-preferences-heading">{tx("Learning preferences")}</h2>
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
      <Link className="text-sm underline" href="/student/settings">{tx("Manage learning preferences")}</Link>
    </section>}
    {summaryUnavailable && <p className="text-sm text-slate-600 dark:text-slate-300" role="status">{tx("Verified profile statistics are temporarily unavailable.")}</p>}
    {portal === "teacher" && summary?.teacher && <section aria-labelledby="teacher-portfolio-heading" className="space-y-3">
      <h2 className="text-xl font-semibold" id="teacher-portfolio-heading">{tx("Teaching portfolio")}</h2>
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
    {portal !== "admin" && <nav aria-label={tx("Profile resources")} className="flex flex-wrap gap-4 text-sm underline">
      {portal === "student" && <>
        <Link href="/student/settings">{tx("Learning preferences")}</Link>
        <Link href="/student/dna">{tx("My Skills")}</Link>
        <Link href="/student/history">{tx("Learning history")}</Link>
      </>}
      {portal === "teacher" && <Link href="/teacher/classes">{tx("My classrooms")}</Link>}
    </nav>}
    <section id="account-settings" aria-labelledby="account-settings-heading" className="scroll-mt-20 space-y-2">
      <h2 id="account-settings-heading" className="text-xl font-semibold">{tx("Account settings")}</h2>
      <Link className="text-sm underline" href={`/forgot-password?portal=${portal}`}>{tx("Password recovery")}</Link>
      {portal === "student" && <DownloadDataButton accessToken={accessToken} />}
      {portal === "student" && <DeleteAccountPanel accessToken={accessToken} />}
    </section>
  </section>;
}

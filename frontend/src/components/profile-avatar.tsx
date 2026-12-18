"use client";

import { useEffect, useRef, useState } from "react";
import {
  getAccessTokenSubject,
  requestPrivateProfileAvatar,
  type PrivateProfileAvatar,
} from "@/lib/api-client";

export interface ProfileAvatarUpdateDetail {
  accountId: string;
  avatar: PrivateProfileAvatar;
  source: "editor" | "refresh";
}

export interface ProfileNameUpdateDetail {
  accountId: string;
  name: string;
}

interface ProfileAvatarProps {
  accessToken: string;
  name: string;
  email: string;
  className?: string;
}

export function ProfileAvatar({
  accessToken,
  name,
  email,
  className = "",
}: ProfileAvatarProps) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const refreshedAfterError = useRef(false);
  const readGeneration = useRef(0);
  const currentAccountId = useRef<string | null>(null);
  const [displayName, setDisplayName] = useState(name || email);
  const accountId = getAccessTokenSubject(accessToken);
  const initials =
    displayName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => word[0])
      .join("")
      .toUpperCase() || "TF";

  useEffect(() => {
    let active = true;
    const generation = ++readGeneration.current;
    const accountChanged = currentAccountId.current !== accountId;
    currentAccountId.current = accountId;
    if (accountChanged) {
      setSignedUrl(null);
      setDisplayName(name || email);
      refreshedAfterError.current = false;
    }
    void requestPrivateProfileAvatar(accessToken)
      .then((avatar) => {
        if (active && generation === readGeneration.current) setSignedUrl(avatar.signed_url);
      })
      .catch(() => {
        if (active && generation === readGeneration.current) setSignedUrl(null);
      });
    return () => {
      active = false;
      if (readGeneration.current === generation) readGeneration.current += 1;
    };
  }, [accessToken, accountId, email, name]);

  useEffect(() => {
    const handleAvatarUpdate = (event: Event) => {
      const { detail } = event as CustomEvent<ProfileAvatarUpdateDetail>;
      if (!accountId || detail.accountId !== accountId) return;
      readGeneration.current += 1;
      if (detail.source !== "refresh") refreshedAfterError.current = false;
      setSignedUrl(detail.avatar.signed_url);
    };
    const handleNameUpdate = (event: Event) => {
      const { detail } = event as CustomEvent<ProfileNameUpdateDetail>;
      if (accountId === detail.accountId && detail.name.trim()) setDisplayName(detail.name);
    };
    window.addEventListener("profile-avatar-updated", handleAvatarUpdate);
    window.addEventListener("profile-name-updated", handleNameUpdate);
    return () => {
      window.removeEventListener("profile-avatar-updated", handleAvatarUpdate);
      window.removeEventListener("profile-name-updated", handleNameUpdate);
    };
  }, [accountId]);

  async function refreshExpiredAvatar() {
    if (!accountId || refreshedAfterError.current) {
      setSignedUrl(null);
      return;
    }
    refreshedAfterError.current = true;
    const generation = readGeneration.current;
    try {
      const avatar = await requestPrivateProfileAvatar(accessToken, { forceRefresh: true });
      if (generation !== readGeneration.current || currentAccountId.current !== accountId) return;
      setSignedUrl(avatar.signed_url);
      window.dispatchEvent(new CustomEvent<ProfileAvatarUpdateDetail>("profile-avatar-updated", {
        detail: { accountId, avatar, source: "refresh" },
      }));
    } catch {
      if (generation === readGeneration.current && currentAccountId.current === accountId) {
        setSignedUrl(null);
      }
    }
  }

  return (
    <span
      aria-hidden={!signedUrl}
      className={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-indigo-600 text-sm font-semibold text-white ${className}`}
    >
      {signedUrl ? (
        // Signed URLs are private and short-lived; request them directly instead of through Next's image optimizer.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt={`${displayName} profile photo`}
          className="h-full w-full object-cover"
          decoding="async"
          height={36}
          onError={() => void refreshExpiredAvatar()}
          onLoad={() => {
            refreshedAfterError.current = false;
          }}
          src={signedUrl}
          width={36}
        />
      ) : (
        initials
      )}
    </span>
  );
}

export function ProfileDisplayName({ name, accessToken }: { name: string; accessToken?: string }) {
  const accountId = accessToken ? getAccessTokenSubject(accessToken) : null;
  const [updatedName, setUpdatedName] = useState<ProfileNameUpdateDetail | null>(null);
  const displayName = updatedName?.accountId === accountId ? updatedName.name : name;

  useEffect(() => {
    const handleNameUpdate = (event: Event) => {
      const { detail } = event as CustomEvent<ProfileNameUpdateDetail>;
      if (accountId && detail.accountId === accountId && detail.name.trim()) {
        setUpdatedName(detail);
      }
    };
    window.addEventListener("profile-name-updated", handleNameUpdate);
    return () => window.removeEventListener("profile-name-updated", handleNameUpdate);
  }, [accountId]);

  return <>{displayName}</>;
}

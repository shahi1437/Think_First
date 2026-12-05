"use client";

import { useEffect, useRef, useState } from "react";
import { requestPrivateProfileAvatar } from "@/lib/api-client";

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
  const [displayName, setDisplayName] = useState(name || email);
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
    void requestPrivateProfileAvatar(accessToken)
      .then(({ signed_url }) => {
        if (active) setSignedUrl(signed_url);
      })
      .catch(() => {
        if (active) setSignedUrl(null);
      });
    return () => {
      active = false;
    };
  }, [accessToken]);

  useEffect(() => {
    const handleAvatarUpdate = (event: Event) => {
      const { detail } = event as CustomEvent<string | null>;
      refreshedAfterError.current = false;
      setSignedUrl(detail);
    };
    const handleNameUpdate = (event: Event) => {
      const { detail } = event as CustomEvent<string>;
      if (detail.trim()) setDisplayName(detail);
    };
    window.addEventListener("profile-avatar-updated", handleAvatarUpdate);
    window.addEventListener("profile-name-updated", handleNameUpdate);
    return () => {
      window.removeEventListener("profile-avatar-updated", handleAvatarUpdate);
      window.removeEventListener("profile-name-updated", handleNameUpdate);
    };
  }, []);

  async function refreshExpiredAvatar() {
    if (refreshedAfterError.current) {
      setSignedUrl(null);
      return;
    }
    refreshedAfterError.current = true;
    try {
      const { signed_url } = await requestPrivateProfileAvatar(accessToken);
      setSignedUrl(signed_url);
      window.dispatchEvent(new CustomEvent("profile-avatar-updated", { detail: signed_url }));
    } catch {
      setSignedUrl(null);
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
          onError={() => void refreshExpiredAvatar()}
          onLoad={() => {
            refreshedAfterError.current = false;
          }}
          src={signedUrl}
        />
      ) : (
        initials
      )}
    </span>
  );
}

export function ProfileDisplayName({ name }: { name: string }) {
  const [displayName, setDisplayName] = useState(name);

  useEffect(() => {
    const handleNameUpdate = (event: Event) => {
      const { detail } = event as CustomEvent<string>;
      if (detail.trim()) setDisplayName(detail);
    };
    window.addEventListener("profile-name-updated", handleNameUpdate);
    return () => window.removeEventListener("profile-name-updated", handleNameUpdate);
  }, []);

  return <>{displayName}</>;
}

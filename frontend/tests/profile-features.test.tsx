import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProfileCompletionCard } from "@/features/profile/profile-completion-card";
import { ProfileAvatar, ProfileDisplayName } from "@/components/profile-avatar";
import { requestPrivateProfile, requestPrivateProfileAvatar } from "@/lib/api-client";

vi.mock("@/lib/api-client", () => ({
  getAccessTokenSubject: (token: string) =>
    token === "eyJhbGciOiJub25lIn0.eyJzdWIiOiJ1c2VyLTEyMyJ9.signature" ? "user-123" : null,
  requestPrivateProfile: vi.fn(),
  requestPrivateProfileAvatar: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

const requestProfile = vi.mocked(requestPrivateProfile);
const requestAvatar = vi.mocked(requestPrivateProfileAvatar);
const accessToken = "eyJhbGciOiJub25lIn0.eyJzdWIiOiJ1c2VyLTEyMyJ9.signature";
const localStorageValues = new Map<string, string>();
const localStorageMock = {
  clear: () => localStorageValues.clear(),
  getItem: (key: string) => localStorageValues.get(key) ?? null,
  setItem: (key: string, value: string) => localStorageValues.set(key, value),
  removeItem: (key: string) => localStorageValues.delete(key),
};

beforeEach(() => {
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: localStorageMock,
  });
  localStorageMock.clear();
  requestProfile.mockReset();
  requestAvatar.mockReset();
});

describe("role-based profile UI", () => {
  it("shows a non-blocking profile completion card and persists dismissal per account", async () => {
    requestProfile.mockResolvedValue({
      completion_percent: 60,
    } as Awaited<ReturnType<typeof requestPrivateProfile>>);
    const props = {
      accessToken,
      userId: "user-123",
      portal: "student" as const,
    };
    const view = render(<ProfileCompletionCard {...props} />);

    expect(await screen.findByText(/60% complete/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Review profile" }).getAttribute("href"))
      .toBe("/student/profile");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss profile completion reminder" }));
    await waitFor(() => expect(screen.queryByText(/60% complete/)).toBeNull());

    view.unmount();
    render(<ProfileCompletionCard {...props} />);
    expect(screen.queryByText(/60% complete/)).toBeNull();
    expect(requestProfile).toHaveBeenCalledTimes(1);
  });

  it("updates the header avatar after a profile photo is saved", async () => {
    requestAvatar.mockResolvedValue({ avatar_path: null, signed_url: null });
    render(<ProfileAvatar accessToken={accessToken} name="Ada Lovelace" email="ada@example.test" />);
    expect(await screen.findByText("AL")).toBeTruthy();

    requestAvatar.mockResolvedValueOnce({
      avatar_path: "user-123/1234567890abcdef1234567890abcdef.webp",
      signed_url: "https://storage.example.test/signed/refreshed",
    });
    fireEvent(
      window,
      new CustomEvent("profile-avatar-updated", {
        detail: {
          accountId: "user-123",
          avatar: {
            avatar_path: "user-123/1234567890abcdef1234567890abcdef.webp",
            signed_url: "https://storage.example.test/signed/avatar",
          },
          source: "editor",
        },
      }),
    );

    expect(screen.getByRole("img", { name: "Ada Lovelace profile photo" })).toBeTruthy();
    fireEvent.error(screen.getByRole("img", { name: "Ada Lovelace profile photo" }));
    await waitFor(() => {
      expect(screen.getByRole("img", { name: "Ada Lovelace profile photo" }).getAttribute("src"))
        .toBe("https://storage.example.test/signed/refreshed");
    });
  });

  it("ignores stale and cross-account avatar events", async () => {
    let resolveInitial: ((value: Awaited<ReturnType<typeof requestPrivateProfileAvatar>>) => void) | undefined;
    requestAvatar.mockImplementationOnce(() => new Promise((resolve) => {
      resolveInitial = resolve;
    }));
    render(<ProfileAvatar accessToken={accessToken} name="Ada Lovelace" email="ada@example.test" />);

    fireEvent(
      window,
      new CustomEvent("profile-avatar-updated", {
        detail: {
          accountId: "user-2",
          avatar: { avatar_path: null, signed_url: "https://storage.example.test/other-account" },
          source: "editor",
        },
      }),
    );
    expect(screen.queryByRole("img", { name: "Ada Lovelace profile photo" })).toBeNull();

    fireEvent(
      window,
      new CustomEvent("profile-avatar-updated", {
        detail: {
          accountId: "user-123",
          avatar: {
            avatar_path: "user-123/new.webp",
            signed_url: "https://storage.example.test/new",
          },
          source: "editor",
        },
      }),
    );
    expect(screen.getByRole("img", { name: "Ada Lovelace profile photo" }).getAttribute("src"))
      .toBe("https://storage.example.test/new");

    resolveInitial?.({
      avatar_path: "user-123/old.webp",
      signed_url: "https://storage.example.test/old",
    });
    await waitFor(() => {
      expect(screen.getByRole("img", { name: "Ada Lovelace profile photo" }).getAttribute("src"))
        .toBe("https://storage.example.test/new");
    });
  });

  it("does not restart avatar refreshes because of a refresh's own update event", async () => {
    requestAvatar.mockResolvedValueOnce({
      avatar_path: "user-123/old.webp",
      signed_url: "https://storage.example.test/old",
    });
    render(<ProfileAvatar accessToken={accessToken} name="Ada Lovelace" email="ada@example.test" />);
    const oldImage = await screen.findByRole("img", { name: "Ada Lovelace profile photo" });
    requestAvatar.mockResolvedValueOnce({
      avatar_path: "user-123/avatar.webp",
      signed_url: "https://storage.example.test/refreshed",
    });
    fireEvent.error(oldImage);
    const refreshedImage = await screen.findByRole("img", { name: "Ada Lovelace profile photo" });
    await waitFor(() => expect(refreshedImage.getAttribute("src"))
      .toBe("https://storage.example.test/refreshed"));

    fireEvent.error(refreshedImage);
    await waitFor(() => expect(screen.queryByRole("img", { name: "Ada Lovelace profile photo" })).toBeNull());
    expect(requestAvatar).toHaveBeenCalledTimes(2);
  });

  it("synchronizes the profile name in the shared header", () => {
    render(<ProfileDisplayName name="Ada Lovelace" accessToken={accessToken} />);
    expect(screen.getByText("Ada Lovelace")).toBeTruthy();

    fireEvent(
      window,
      new CustomEvent("profile-name-updated", {
        detail: { accountId: "user-123", name: "Ada Byron" },
      }),
    );

    expect(screen.getByText("Ada Byron")).toBeTruthy();
  });
});

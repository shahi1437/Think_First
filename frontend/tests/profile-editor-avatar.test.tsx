import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProfileEditor } from "@/features/profile/profile-editor";
import {
  requestPrivateProfile,
  requestPrivateProfileAvatar,
  requestPrivateProfileSummary,
} from "@/lib/api-client";
import type { PrivateProfile } from "@/lib/api-client";

vi.mock("@/lib/api-client", () => ({
  getAccessTokenSubject: (token: string) => token === "test-token" ? "user-1" : null,
  removePrivateProfileAvatar: vi.fn(),
  requestPrivateProfile: vi.fn(),
  requestPrivateProfileAvatar: vi.fn(),
  requestPrivateProfileSummary: vi.fn(),
  uploadPrivateProfileAvatar: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

const profile: PrivateProfile = {
  full_name: "Ada Lovelace",
  email: "ada@example.test",
  portal: "student",
  authorized_instructor: false,
  account_created_at: "2026-01-01T00:00:00Z",
  completion_percent: 20,
  learning_preferences: null,
  common: { institution: null, department: null, biography: null },
  student: {
    academic_id: null,
    semester: null,
    github: null,
    linkedin: null,
    portfolio: null,
  },
  teacher: null,
};

let imageDimensions = { width: 800, height: 600 };

class MockImage {
  naturalWidth = imageDimensions.width;
  naturalHeight = imageDimensions.height;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;

  set src(_value: string) {
    this.onload?.();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  imageDimensions = { width: 800, height: 600 };
  vi.stubGlobal("Image", MockImage);
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:avatar-source"),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn(),
  });
  vi.mocked(requestPrivateProfile).mockResolvedValue(profile);
  vi.mocked(requestPrivateProfileSummary).mockResolvedValue({
    portal: "student",
    completion_percent: 20,
    student: null,
  });
  vi.mocked(requestPrivateProfileAvatar).mockResolvedValue({
    avatar_path: null,
    signed_url: null,
  });
});

describe("profile account settings", () => {
  it.each(["student", "teacher", "admin"] as const)(
    "links to password recovery for the %s portal",
    async (portal) => {
      vi.mocked(requestPrivateProfile).mockResolvedValue({ ...profile, portal });
      render(<ProfileEditor accessToken="test-token" portal={portal} />);

      const settings = await screen.findByRole("region", { name: "Account settings" });
      expect(settings).toHaveAttribute("id", "account-settings");
      expect(screen.getByRole("link", { name: "Password recovery" }))
        .toHaveAttribute("href", `/forgot-password?portal=${portal}`);
    },
  );
});

describe("profile photo crop controls", () => {
  it("opens an adjustable crop preview for a valid image", async () => {
    render(<ProfileEditor accessToken="test-token" portal="student" />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });

    fireEvent.change(screen.getByLabelText("Add photo"), {
      target: { files: [new File(["photo"], "avatar.png", { type: "image/png" })] },
    });

    expect(await screen.findByRole("heading", { name: "Crop your photo" })).toBeTruthy();
    const preview = screen.getByRole("img", { name: "Profile photo crop preview" });
    const initialSize = preview.getAttribute("style");

    fireEvent.change(screen.getByRole("slider", { name: "Zoom" }), {
      target: { value: "2" },
    });

    await waitFor(() => expect(preview.getAttribute("style")).not.toBe(initialSize));
    expect(screen.getByRole("slider", { name: "Horizontal position" })).toBeTruthy();
    expect(screen.getByRole("slider", { name: "Vertical position" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save photo" })).toBeTruthy();
  }, 15_000);

  it("rejects images exceeding the server-side decoded pixel limit", async () => {
    imageDimensions = { width: 5000, height: 5001 };
    render(<ProfileEditor accessToken="test-token" portal="student" />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });

    fireEvent.change(screen.getByLabelText("Add photo"), {
      target: { files: [new File(["photo"], "oversized.png", { type: "image/png" })] },
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /exceeds safe image limits/i,
    );
    expect(screen.queryByRole("heading", { name: "Crop your photo" })).toBeNull();
  });

  it("disables profile fields while a save is pending", async () => {
    let resolveSave: ((value: PrivateProfile) => void) | undefined;
    vi.mocked(requestPrivateProfile)
      .mockResolvedValueOnce(profile)
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveSave = resolve;
      }));
    render(<ProfileEditor accessToken="test-token" portal="student" />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    const nameField = screen.getByLabelText("Full name");
    expect(nameField).toHaveAttribute("maxLength", "120");
    expect(screen.getByLabelText("Institution")).toHaveAttribute("maxLength", "160");
    fireEvent.change(nameField, { target: { value: "Grace Hopper" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(nameField).toBeDisabled());
    resolveSave?.({ ...profile, full_name: "Grace Hopper" });
    expect(await screen.findByRole("status")).toHaveTextContent("Profile saved.");
  });

  it("does not let an older profile avatar read replace a saved photo", async () => {
    let resolveAvatar: ((value: { avatar_path: string | null; signed_url: string | null }) => void) | undefined;
    vi.mocked(requestPrivateProfileAvatar).mockImplementationOnce(() => new Promise((resolve) => {
      resolveAvatar = resolve;
    }));
    render(<ProfileEditor accessToken="test-token" portal="student" />);
    await screen.findByRole("heading", { name: "Ada Lovelace" });

    fireEvent(
      window,
      new CustomEvent("profile-avatar-updated", {
        detail: {
          accountId: "user-1",
          avatar: {
            avatar_path: "user-1/new.webp",
            signed_url: "https://storage.example.test/new",
          },
          source: "editor",
        },
      }),
    );
    expect(await screen.findByText("Replace photo")).toBeTruthy();

    resolveAvatar?.({ avatar_path: null, signed_url: null });
    await waitFor(() => expect(screen.getByText("Replace photo")).toBeTruthy());
  });
});

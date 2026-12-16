import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminLayout from "@/app/admin/layout";
import type { AppNavLink } from "@/components/nav-links";

const { getSession, fetchCurrentUser, redirect } = vi.hoisted(() => ({
  getSession: vi.fn(),
  fetchCurrentUser: vi.fn(),
  redirect: vi.fn((href: string): never => {
    throw new Error(`Redirect to ${href}`);
  }),
}));

vi.mock("next/navigation", () => ({
  redirect,
  usePathname: () => "/admin/operations",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { getSession } }),
}));

vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-client")>()),
  fetchCurrentUser,
}));

vi.mock("@/components/app-shell", async () => {
  const { NavLinks } = await import("@/components/nav-links");
  return {
    AppShell({ children, navLinks }: { children: ReactNode; navLinks: AppNavLink[] }) {
      return (
        <>
          <NavLinks activeRole="admin" layout="sidebar" navLinks={navLinks} />
          {children}
        </>
      );
    },
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  getSession.mockResolvedValue({
    data: { session: { access_token: "signed-in-test-token" } },
  });
});

describe("Admin console navigation", () => {
  it("exposes the consoles on desktop and mobile, with an exact active link", async () => {
    fetchCurrentUser.mockResolvedValue({ roles: ["admin"] });
    render(await AdminLayout({ children: <p>Admin content</p> }));

    expect(screen.getByRole("link", { name: "Security & Sessions" })).toHaveAttribute(
      "href",
      "/admin/security",
    );
    expect(screen.getByRole("link", { name: "System Operations" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Overview" })).not.toHaveAttribute(
      "aria-current",
    );

    fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
    const mobile = within(screen.getByRole("navigation", { name: "Mobile navigation" }));
    expect(mobile.getByRole("link", { name: "Security & Sessions" })).toHaveAttribute(
      "href",
      "/admin/security",
    );
    expect(mobile.getByRole("link", { name: "System Operations" })).toHaveAttribute(
      "href",
      "/admin/operations",
    );
  });

  it.each(["student", "teacher"])("redirects a signed-in %s away from the console", async (role) => {
    fetchCurrentUser.mockResolvedValue({ roles: [role] });
    await expect(AdminLayout({ children: null })).rejects.toThrow(
      `Redirect to /${role}?error=forbidden`,
    );
  });

  it("redirects signed-out visitors without loading an identity", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    await expect(AdminLayout({ children: null })).rejects.toThrow(
      "Redirect to /login/admin?next=%2Fadmin",
    );
    expect(fetchCurrentUser).not.toHaveBeenCalled();
  });
});

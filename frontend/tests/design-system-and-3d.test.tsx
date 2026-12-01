import { fireEvent, render, screen } from "@testing-library/react";
import { GraduationCap } from "lucide-react";
import { beforeEach, describe, expect, it } from "vitest";
import NotFound from "@/app/not-found";
import { AuthPortalShell } from "@/components/auth-portal-shell";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { HeroWorkspace3D } from "@/components/three-d/hero-workspace-3d";

describe("Design System, Theme Switching & Lightweight 3D Showcases", () => {
  const storageMap = new Map<string, string>();

  beforeEach(() => {
    storageMap.clear();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storageMap.set(key, String(value));
        },
        removeItem: (key: string) => {
          storageMap.delete(key);
        },
        clear: () => {
          storageMap.clear();
        },
      },
    });
    document.documentElement.classList.remove("dark");
  });

  it("toggles between light and dark themes and persists the preference", () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );

    const toggle = screen.getByRole("button", { name: /Switch to dark theme/i });
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    fireEvent.click(toggle);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("tf-theme")).toBe("dark");

    const lightToggle = screen.getByRole("button", {
      name: /Switch to light theme/i,
    });
    fireEvent.click(lightToggle);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(window.localStorage.getItem("tf-theme")).toBe("light");
  });

  it("renders all 5 programming languages in HeroWorkspace3D and switches Socratic hint visibility", () => {
    render(<HeroWorkspace3D />);

    expect(screen.getByRole("tab", { name: "Python" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText(/sum_range\.py/i)).toBeInTheDocument();

    const cppTab = screen.getByRole("tab", { name: "C++" });
    fireEvent.click(cppTab);
    expect(cppTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/sum_range\.cpp/i)).toBeInTheDocument();

    const javaTab = screen.getByRole("tab", { name: "Java" });
    fireEvent.click(javaTab);
    expect(screen.getByText(/Main\.java/i)).toBeInTheDocument();

    const hideBtn = screen.getByRole("button", { name: /Hide hint/i });
    expect(hideBtn).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(hideBtn);
    expect(screen.getByRole("button", { name: /Show hint/i })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.getByText(/Socratic AI Mentor/i)).toBeInTheDocument();
  });

  it("supports WAI-ARIA keyboard tab navigation and linked tabpanel in HeroWorkspace3D", () => {
    render(<HeroWorkspace3D />);

    const pyTab = screen.getByRole("tab", { name: "Python" });
    const jsTab = screen.getByRole("tab", { name: "JS" });
    const javaTab = screen.getByRole("tab", { name: "Java" });
    const panel = screen.getByRole("tabpanel");

    expect(pyTab).toHaveAttribute("tabindex", "0");
    expect(jsTab).toHaveAttribute("tabindex", "-1");
    expect(pyTab).toHaveAttribute("aria-controls", panel.id);
    expect(panel).toHaveAttribute("aria-labelledby", pyTab.id);

    pyTab.focus();
    fireEvent.keyDown(pyTab, { key: "ArrowRight" });
    expect(jsTab).toHaveAttribute("aria-selected", "true");
    expect(jsTab).toHaveAttribute("tabindex", "0");
    expect(document.activeElement).toBe(jsTab);
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", jsTab.id);

    fireEvent.keyDown(jsTab, { key: "End" });
    expect(javaTab).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(javaTab);

    fireEvent.keyDown(javaTab, { key: "Home" });
    expect(pyTab).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(pyTab);

    fireEvent.keyDown(pyTab, { key: "ArrowLeft" });
    expect(javaTab).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(javaTab);
  });

  it("renders AuthPortalShell with a single non-duplicated primary heading and footer links", () => {
    render(
      <AuthPortalShell
        badge="Student Portal"
        title="Sign in to Think_First"
        subtitle="Access adaptive coding lessons and verified skill progression."
        icon={GraduationCap}
        accent="indigo"
        footerLinks={[
          { href: "/register", label: "Create student account" },
          { href: "/", label: "Return home" },
        ]}
      >
        <div>Form Body</div>
      </AuthPortalShell>,
    );

    expect(screen.getAllByRole("heading", { name: "Sign in to Think_First" })).toHaveLength(
      1,
    );
    expect(screen.getByText("Form Body")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Create student account" }),
    ).toHaveAttribute("href", "/register");
  });

  it("renders a helpful branded 404 page with navigation links", () => {
    render(<NotFound />);

    expect(
      screen.getByRole("heading", { name: /Page not found/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to Home/i })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.getByRole("link", { name: /Portal Login/i })).toHaveAttribute(
      "href",
      "/login",
    );
  });
});

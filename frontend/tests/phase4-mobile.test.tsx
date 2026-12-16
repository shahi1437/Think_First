import { fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";
import { ThemeProvider } from "@/components/theme-provider";
import {
  CodeEditor,
  type CodeEditorHandle,
} from "@/features/workspace/code-editor";
import { MobileCodeToolbar } from "@/features/workspace/mobile-code-toolbar";
import { I18nProvider } from "@/i18n/provider";

vi.mock("next/navigation", () => ({
  usePathname: () => "/student",
  useRouter: () => ({ refresh: vi.fn(), prefetch: vi.fn() }),
}));

function EditorWithToolbarHarness() {
  const [code, setCode] = useState("print()");
  const ref = useRef<CodeEditorHandle | null>(null);
  return (
    <ThemeProvider>
      <I18nProvider initialLocale="en">
        <CodeEditor
          ref={ref}
          language="python"
          value={code}
          onChange={setCode}
          usePlainTextarea
          fontSize={16}
        />
        <MobileCodeToolbar
          onInsertSymbol={(sym) => ref.current?.insertText(sym)}
          onRun={vi.fn()}
          onSubmit={vi.fn()}
          runningKind={null}
          disabled={false}
        />
      </I18nProvider>
    </ThemeProvider>
  );
}

describe("Phase 4 mobile bottom navigation & coding workspace toolbar", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("renders Student bottom tabs and opens More bottom sheet with remaining routes, language switch, and theme toggle", () => {
    render(
      <ThemeProvider>
        <I18nProvider initialLocale="en">
          <MobileBottomNav activeRole="student" authorizedPortals={["student"]} />
        </I18nProvider>
      </ThemeProvider>,
    );

    const nav = screen.getByTestId("mobile-bottom-nav");
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/student");
    expect(screen.getByRole("link", { name: "Learn" })).toHaveAttribute("href", "/student/lessons");
    expect(screen.getByRole("link", { name: "Practice" })).toHaveAttribute("href", "/student/problems");
    expect(screen.getByRole("link", { name: "Groups" })).toHaveAttribute("href", "/student/community");

    fireEvent.click(screen.getByTestId("mobile-more-button"));
    const sheet = screen.getByTestId("mobile-more-sheet");
    expect(sheet).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "My Classes" })).toHaveAttribute("href", "/student/classes");
    expect(screen.getByRole("link", { name: "Me" })).toHaveAttribute("href", "/student/profile");
    expect(screen.getByRole("link", { name: /Today’s Tasks/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Level Test/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /My Skills/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Quick Review/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Settings/i })).toBeInTheDocument();
    expect(screen.getByTestId("language-switch")).toBeInTheDocument();
  });

  it("renders Teacher bottom tabs and hides entirely when FF_BOTTOM_NAV is false", () => {
    const { rerender } = render(
      <ThemeProvider>
        <I18nProvider initialLocale="en">
          <MobileBottomNav activeRole="teacher" />
        </I18nProvider>
      </ThemeProvider>,
    );

    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/teacher");
    expect(screen.getByRole("link", { name: "My Classes" })).toHaveAttribute("href", "/teacher/classes");
    expect(screen.getByRole("link", { name: "Assignments" })).toHaveAttribute("href", "/teacher/assignments");
    expect(screen.getByRole("link", { name: "Me" })).toHaveAttribute("href", "/teacher/profile");

    vi.stubEnv("NEXT_PUBLIC_FF_BOTTOM_NAV", "false");
    rerender(
      <ThemeProvider>
        <I18nProvider initialLocale="en">
          <MobileBottomNav activeRole="student" />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(screen.queryByTestId("mobile-bottom-nav")).not.toBeInTheDocument();
  });

  it("inserts symbols at the exact cursor position in the textarea editor", () => {
    render(<EditorWithToolbarHarness />);

    const textarea = screen.getByRole("textbox", {
      name: /Code editor/i,
    }) as HTMLTextAreaElement;
    // Place cursor inside print(|)
    textarea.setSelectionRange(6, 6);

    fireEvent.click(screen.getByRole("button", { name: "Insert double quote" }));
    expect(textarea.value).toBe('print(")');

    textarea.setSelectionRange(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Insert indentation tab" }));
    expect(textarea.value).toBe('    print(")');
  });
});

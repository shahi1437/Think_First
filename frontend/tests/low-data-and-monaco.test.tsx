import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DevicePreferencesCard } from "@/components/device-preferences-card";
import { IdleRoutePrefetcher } from "@/components/idle-route-prefetcher";
import { ThemeProvider } from "@/components/theme-provider";
import { CodeEditor } from "@/features/workspace/code-editor";
import { LOW_DATA_STORAGE_KEY, LowDataProvider } from "@/lib/low-data";
import {
  clearSwrSnapshots,
  readSwrSnapshot,
  writeSwrSnapshot,
} from "@/lib/swr-cache";

const mockPrefetch = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ prefetch: mockPrefetch }),
}));

vi.mock("@monaco-editor/react", () => ({
  loader: { config: vi.fn() },
  default: () => <div data-testid="monaco-never-mounts" />,
}));

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("Phase 1 Low-data mode, idle prefetch, SWR cache, and Monaco fallback", () => {
  beforeEach(() => {
    Object.defineProperty(window, "localStorage", {
      value: createMemoryStorage(),
      configurable: true,
    });
    Object.defineProperty(window, "sessionStorage", {
      value: createMemoryStorage(),
      configurable: true,
    });
    document.documentElement.removeAttribute("data-low-data");
    mockPrefetch.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("toggles Low-data mode, persists to localStorage, and sets data-low-data attribute", () => {
    render(
      <LowDataProvider>
        <DevicePreferencesCard />
      </LowDataProvider>,
    );

    const toggle = screen.getByRole("switch", { name: /Toggle Low-data mode/i });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(document.documentElement.getAttribute("data-low-data")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(window.localStorage.getItem(LOW_DATA_STORAGE_KEY)).toBe("true");
    expect(document.documentElement.getAttribute("data-low-data")).toBe("true");
  });

  it("prefetches student routes on idle when Low-data mode is off, and skips when Low-data is on", async () => {
    vi.useFakeTimers();

    const { unmount } = render(
      <LowDataProvider>
        <IdleRoutePrefetcher routes={["/student/lessons", "/student/problems"]} />
      </LowDataProvider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mockPrefetch).toHaveBeenCalledWith("/student/lessons");
    expect(mockPrefetch).toHaveBeenCalledWith("/student/problems");
    unmount();

    mockPrefetch.mockClear();
    window.localStorage.setItem(LOW_DATA_STORAGE_KEY, "true");
    render(
      <LowDataProvider>
        <IdleRoutePrefetcher routes={["/student/lessons", "/student/problems"]} />
      </LowDataProvider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(mockPrefetch).not.toHaveBeenCalled();
  });

  it("stores account-scoped SWR snapshots in sessionStorage and clears them on logout", () => {
    writeSwrSnapshot("user-1", "problems", [{ id: "p1" }]);
    expect(readSwrSnapshot("user-1", "problems")).toEqual([{ id: "p1" }]);
    expect(readSwrSnapshot("user-2", "problems")).toBeUndefined();

    clearSwrSnapshots();
    expect(readSwrSnapshot("user-1", "problems")).toBeUndefined();
  });

  it("falls back to plain textarea with bilingual notice if Monaco does not mount within 8 seconds", async () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(
      <ThemeProvider>
        <CodeEditor language="python" value="print(1)" onChange={onChange} />
      </ThemeProvider>,
    );

    expect(screen.queryByTestId("monaco-fallback-notice")).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(8_100);
    });

    expect(screen.getByTestId("monaco-fallback-notice")).toBeInTheDocument();
    expect(screen.getByText(/Switched to fast lightweight editor/i)).toBeInTheDocument();
    expect(screen.getByText(/দ্রুত হালকা এডিটর চালু করা হয়েছে/)).toBeInTheDocument();
    const textarea = screen.getByRole("textbox", { name: /Code editor/i });
    fireEvent.change(textarea, { target: { value: "print(2)" } });
    expect(onChange).toHaveBeenCalledWith("print(2)");
  });
});

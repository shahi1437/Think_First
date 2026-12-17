import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserPythonRunner } from "@/features/workspace/browser-python-runner";
import { I18nProvider } from "@/i18n/provider";
import {
  resetBrowserPythonWorker,
  runPythonInBrowser,
} from "@/lib/pyodide/runner";

class FakeWorker {
  listeners: Record<string, ((ev: unknown) => void)[]> = {};
  terminated = false;
  mode: "ok" | "hang";

  constructor(mode: "ok" | "hang") {
    this.mode = mode;
  }

  addEventListener(type: string, cb: (ev: unknown) => void) {
    this.listeners[type] = this.listeners[type] || [];
    this.listeners[type].push(cb);
  }

  removeEventListener(type: string, cb: (ev: unknown) => void) {
    this.listeners[type] = (this.listeners[type] || []).filter(
      (fn) => fn !== cb,
    );
  }

  postMessage(msg: { id: number; code: string }) {
    if (this.mode === "hang") return;
    setTimeout(() => {
      for (const cb of this.listeners.message || []) {
        cb({
          data: {
            id: msg.id,
            ok: true,
            timedOut: false,
            stdout: "Hello from Pyodide\n",
            stderr: "",
            durationMs: 12,
          },
        });
      }
    }, 5);
  }

  terminate() {
    this.terminated = true;
  }
}

describe("Stage 6.1: Pyodide in-browser Python Web Worker", () => {
  afterEach(() => {
    resetBrowserPythonWorker();
    vi.restoreAllMocks();
  });

  it("runs Python practice code in a worker and marks result practiceOnly=true", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const fake = new FakeWorker("ok");

    render(
      <I18nProvider initialLocale="bn">
        <BrowserPythonRunner
          code="print('Hello')"
          languageSlug="python"
          workerFactory={() => fake as unknown as Worker}
        />
      </I18nProvider>,
    );

    expect(
      screen.getByText("অফিশিয়াল জমা (Submit) সবসময় সার্ভারে যাচাই হয়"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "ব্রাউজারে চালান (অনুশীলন)" }),
    );

    await waitFor(() => {
      expect(screen.getByText("Hello from Pyodide")).toBeInTheDocument();
    });
  });

  it("terminates the Web Worker when execution exceeds timeoutMs", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const hangingWorker = new FakeWorker("hang");

    const res = await runPythonInBrowser(
      { code: "while True: pass", timeoutMs: 250 },
      () => hangingWorker as unknown as Worker,
    );

    expect(res.ok).toBe(false);
    expect(res.timedOut).toBe(true);
    expect(res.practiceOnly).toBe(true);
    expect(hangingWorker.terminated).toBe(true);
  });
});

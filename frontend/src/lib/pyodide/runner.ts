"use client";

export interface BrowserPythonRunRequest {
  code: string;
  stdin?: string;
  timeoutMs?: number;
  pyodideIndexUrl?: string;
}

export interface BrowserPythonRunResult {
  ok: boolean;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  durationMs: number;
  practiceOnly: true;
}

export type WorkerFactory = () => Worker;

const DEFAULT_TIMEOUT_MS = 4_000;
const MAX_TIMEOUT_MS = 10_000;

let sharedWorker: Worker | null = null;
let runSeq = 0;

function defaultWorkerFactory(): Worker {
  return new Worker("/workers/pyodide-worker.js");
}

export function resetBrowserPythonWorker(): void {
  if (sharedWorker) {
    sharedWorker.terminate();
    sharedWorker = null;
  }
}

/**
 * Execute Python in an isolated Web Worker via Pyodide for practice & offline "Run".
 * Hard-terminates the worker if execution exceeds `timeoutMs`.
 * NEVER used for official graded submissions (those always use the server runner).
 */
export function runPythonInBrowser(
  request: BrowserPythonRunRequest,
  workerFactory: WorkerFactory = defaultWorkerFactory,
): Promise<BrowserPythonRunResult> {
  if (typeof window === "undefined" || typeof Worker === "undefined") {
    return Promise.resolve({
      ok: false,
      timedOut: false,
      stdout: "",
      stderr: "Browser Web Worker is not available in this environment.",
      durationMs: 0,
      practiceOnly: true,
    });
  }

  const timeoutMs = Math.min(
    Math.max(request.timeoutMs ?? DEFAULT_TIMEOUT_MS, 250),
    MAX_TIMEOUT_MS,
  );
  const id = ++runSeq;
  const startedAt = Date.now();

  if (!sharedWorker) {
    sharedWorker = workerFactory();
  }
  const worker = sharedWorker;

  return new Promise<BrowserPythonRunResult>((resolve) => {
    let settled = false;

    const finish = (res: Omit<BrowserPythonRunResult, "practiceOnly">) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      resolve({ ...res, practiceOnly: true });
    };

    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        id?: number;
        ok?: boolean;
        timedOut?: boolean;
        stdout?: string;
        stderr?: string;
        durationMs?: number;
      };
      if (data?.id !== id) return;
      finish({
        ok: Boolean(data.ok),
        timedOut: Boolean(data.timedOut),
        stdout: String(data.stdout ?? ""),
        stderr: String(data.stderr ?? ""),
        durationMs: Number(data.durationMs ?? Date.now() - startedAt),
      });
    };

    const onError = (err: ErrorEvent) => {
      resetBrowserPythonWorker();
      finish({
        ok: false,
        timedOut: false,
        stdout: "",
        stderr: err.message || "Python worker failed to initialize.",
        durationMs: Date.now() - startedAt,
      });
    };

    const timer = setTimeout(() => {
      resetBrowserPythonWorker();
      finish({
        ok: false,
        timedOut: true,
        stdout: "",
        stderr: `Execution timed out after ${timeoutMs} ms.`,
        durationMs: Date.now() - startedAt,
      });
    }, timeoutMs);

    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.postMessage({
      id,
      code: request.code,
      stdin: request.stdin ?? "",
      pyodideIndexUrl: request.pyodideIndexUrl,
    });
  });
}

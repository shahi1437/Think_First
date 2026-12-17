/* eslint-disable no-restricted-globals */
/**
 * Think First — Isolated Pyodide Web Worker for Python Practice Runs & Offline Practice.
 *
 * Security & Integrity:
 * - Runs strictly inside a Web Worker (never main thread, never FastAPI).
 * - Used ONLY for "Run" / offline practice. Official "Submit" grading ALWAYS
 *   runs on the server execution router.
 * - Parent controller enforces a hard timeout and calls worker.terminate().
 */

const DEFAULT_PYODIDE_INDEX = "https://cdn.jsdelivr.net/pyodide/v0.27.5/full/";
let pyodideReadyPromise = null;

async function ensurePyodide(indexUrl) {
  if (!pyodideReadyPromise) {
    const base = (indexUrl || DEFAULT_PYODIDE_INDEX).replace(/\/+$/, "") + "/";
    importScripts(base + "pyodide.js");
    pyodideReadyPromise = self.loadPyodide({ indexURL: base });
  }
  return pyodideReadyPromise;
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  const { id, code, stdin = "", pyodideIndexUrl } = msg;
  const startedAt = Date.now();

  try {
    const pyodide = await ensurePyodide(pyodideIndexUrl);
    pyodide.globals.set("__tf_stdin__", String(stdin));
    pyodide.globals.set("__tf_code__", String(code));

    const harness = `
import io, sys, traceback
_out = io.StringIO()
_err = io.StringIO()
_old_in, _old_out, _old_err = sys.stdin, sys.stdout, sys.stderr
sys.stdin = io.StringIO(__tf_stdin__)
sys.stdout = _out
sys.stderr = _err
_ok = True
try:
    exec(compile(__tf_code__, "<practice>", "exec"), {"__name__": "__main__"})
except BaseException:
    _ok = False
    traceback.print_exc(file=_err)
finally:
    sys.stdin, sys.stdout, sys.stderr = _old_in, _old_out, _old_err
(_ok, _out.getvalue(), _err.getvalue())
`;
    const result = await pyodide.runPythonAsync(harness);
    const [ok, stdout, stderr] = result.toJs();
    self.postMessage({
      id,
      ok: Boolean(ok),
      timedOut: false,
      stdout: String(stdout || ""),
      stderr: String(stderr || ""),
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      timedOut: false,
      stdout: "",
      stderr: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - startedAt,
    });
  }
};

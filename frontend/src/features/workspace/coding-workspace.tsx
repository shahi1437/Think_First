"use client";

import { useTx } from "@/i18n/phrases";
import {
  AlertCircle,
  Loader2,
  Play,
  RotateCcw,
  Save,
  Send,
} from "lucide-react";
import { QueryClientContext } from "@tanstack/react-query";
import {
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MentorPanel } from "@/features/mentor/mentor-panel";
import { TransferVerificationPanel } from "@/features/verification/transfer-verification-panel";
import { BrowserPythonRunner } from "@/features/workspace/browser-python-runner";
import {
  CodeEditor,
  type CodeEditorHandle,
} from "@/features/workspace/code-editor";
import {
  ProblemQaPanel,
  type ProblemCommentView,
} from "@/features/workspace/problem-qa-panel";
import { MobileCodeToolbar } from "@/features/workspace/mobile-code-toolbar";
import {
  CustomInputTab,
  ExecutionResultsTab,
} from "@/features/workspace/execution-results-tab";
import { ProblemStatementPane } from "@/features/workspace/problem-statement-pane";
import { WorkspaceHeader } from "@/features/workspace/workspace-header";
import {
  RevisionsHistoryTab,
  SubmissionsHistoryTab,
} from "@/features/workspace/workspace-history-tabs";
import type {
  BottomTab,
  CodingWorkspaceProps,
  ExecutionLifecycleState,
  MobileTab,
} from "@/features/workspace/workspace-types";
import {
  ApiClientError,
  blockSocialUser,
  cancelSubmission,
  createProblemComment,
  createSubmission,
  deleteProblemComment,
  fetchExecutionStatus,
  fetchProblemComments,
  fetchSubmissionDetail,
  fetchTransferChallenge,
  reportProblemComment,
  runCustomInput,
  saveWorkspaceRevision,
} from "@/lib/api-client";
import { computeLineDiff } from "@/lib/code-diff";
import { formatUtcTime } from "@/lib/format-date";
import type {
  MentorSessionDetail,
  TransferChallengeSummary,
} from "@/types/mentor";
import type {
  CustomRunResponse,
  ExecutionAvailability,
  RevisionResponse,
  SubmissionResponse,
  SubmissionSummaryItem,
} from "@/types/problems";

const EXECUTION_POLL_INTERVAL_MS = 1200;
const EXECUTION_MAX_POLL_MS = 75_000;

export function CodingWorkspace({
  accessToken,
  problem,
  initialSubmissions,
  initialRevisions,
  initialTransferChallenge = null,
  initialExecutionStatus = null,
  preferredLanguageSlug,
  initialBottomTab,
  usePlainEditor = false,
  onExecuteCode,
  onPollSubmission,
  onCancelSubmission,
  onSaveRevision,
}: CodingWorkspaceProps) {
  const tx = useTx();
  const queryClient = useContext(QueryClientContext);
  const defaultVariant =
    problem.variants.find((v) => v.language_slug === preferredLanguageSlug) ??
    problem.variants[0];
  const [selectedLang, setSelectedLang] = useState(
    defaultVariant?.language_slug ?? "python",
  );

  const activeVariant = useMemo(
    () =>
      problem.variants.find((v) => v.language_slug === selectedLang) ??
      defaultVariant,
    [problem.variants, selectedLang, defaultVariant],
  );

  const initialStarter =
    problem.mode === "debugging" && activeVariant?.buggy_starter_code
      ? activeVariant.buggy_starter_code
      : (activeVariant?.starter_code ?? "");

  const latestRevisionForLang = useMemo(
    () => initialRevisions.find((r) => r.language_slug === selectedLang),
    [initialRevisions, selectedLang],
  );

  const [code, setCode] = useState<string>(
    latestRevisionForLang?.source_code ?? initialStarter,
  );
  const [predictionText, setPredictionText] = useState<string>(
    latestRevisionForLang?.prediction_text ?? "",
  );
  const [explanationText, setExplanationText] = useState<string>(
    latestRevisionForLang?.explanation_text ?? "",
  );

  const [mobileTab, setMobileTab] = useState<MobileTab>(
    initialBottomTab === "verify"
      ? "verify"
      : initialBottomTab === "mentor"
        ? "mentor"
        : "problem",
  );
  const [bottomTab, setBottomTab] = useState<BottomTab>(
    initialBottomTab ?? "results",
  );
  const [editorFontSize, setEditorFontSize] = useState(14);
  const editorRef = useRef<CodeEditorHandle | null>(null);

  const [submissions, setSubmissions] =
    useState<SubmissionSummaryItem[]>(initialSubmissions);
  const [revisions, setRevisions] =
    useState<RevisionResponse[]>(initialRevisions);
  const [activeSubmission, setActiveSubmission] =
    useState<SubmissionResponse | null>(null);
  const [mentorSession, setMentorSession] =
    useState<MentorSessionDetail | null>(null);
  const [transferChallenge, setTransferChallenge] =
    useState<TransferChallengeSummary | null>(initialTransferChallenge);

  const [runningKind, setRunningKind] = useState<"run" | "submit" | null>(null);
  const [customInputText, setCustomInputText] = useState<string>(
    problem.public_test_cases[0]?.input_data ?? "",
  );
  const [customExpectedText, setCustomExpectedText] = useState<string>(
    problem.public_test_cases[0]?.expected_output ?? "",
  );
  const [customRunning, setCustomRunning] = useState(false);
  const [customRunResult, setCustomRunResult] =
    useState<CustomRunResponse | null>(null);
  const [executionPhase, setExecutionPhase] =
    useState<ExecutionLifecycleState>("idle");
  const [executionStatus, setExecutionStatus] =
    useState<ExecutionAvailability | null>(initialExecutionStatus);
  const [refreshingRunnerStatus, setRefreshingRunnerStatus] = useState(false);
  const [cancellingExecution, setCancellingExecution] = useState(false);
  const [loadingSubId, setLoadingSubId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [autosaveState, setAutosaveState] = useState<
    "idle" | "dirty" | "saving" | "saved" | "error"
  >("idle");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    latestRevisionForLang?.created_at ?? null,
  );
  const [compareRevisionId, setCompareRevisionId] = useState<string | null>(
    null,
  );
  const [qaComments, setQaComments] = useState<ProblemCommentView[]>([]);
  const [qaLoaded, setQaLoaded] = useState(false);

  useEffect(() => {
    if (bottomTab !== "qa" || qaLoaded) return;
    let cancelled = false;
    fetchProblemComments(accessToken, problem.problem_id)
      .then((res) => {
        if (!cancelled) {
          setQaComments(res.items);
          setQaLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) setQaLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [bottomTab, qaLoaded, accessToken, problem.problem_id]);

  const deferredCode = useDeferredValue(code);

  const codeDiffPreview = useMemo(() => {
    if (!compareRevisionId) return null;
    if (compareRevisionId === "__starter__") {
      return {
        label: "Starter Code",
        diff: computeLineDiff(initialStarter, deferredCode),
      };
    }
    const rev = revisions.find((r) => r.id === compareRevisionId);
    if (!rev) return null;
    return {
      label: `${rev.revision_type} (${formatUtcTime(rev.created_at)})`,
      diff: computeLineDiff(rev.source_code, deferredCode),
    };
  }, [compareRevisionId, initialStarter, deferredCode, revisions]);

  const lastSavedCodeRef = useRef<string>(code);
  const draftsByLangRef = useRef<Record<string, string>>({
    [selectedLang]: code,
  });
  const activePollRunRef = useRef<number>(0);
  const inspectReqIdRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const isDebugging = problem.mode === "debugging";

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      activePollRunRef.current += 1;
    };
  }, []);

  const refreshExecutionAvailability = useCallback(async () => {
    if (onExecuteCode) return;
    setRefreshingRunnerStatus(true);
    try {
      const next = await fetchExecutionStatus(accessToken);
      if (isMountedRef.current) {
        setExecutionStatus(next);
      }
    } catch {
      // Keep previous availability state on transient probe error
    } finally {
      if (isMountedRef.current) {
        setRefreshingRunnerStatus(false);
      }
    }
  }, [accessToken, onExecuteCode]);

  const persistRevision = useCallback(
    async (kind: "autosave" | "manual") => {
      if (!code.trim()) return;
      setAutosaveState("saving");
      try {
        const payload = {
          problem_version_id: problem.version_id,
          language_slug: selectedLang,
          source_code: code,
          prediction_text: predictionText.trim() || undefined,
          explanation_text: explanationText.trim() || undefined,
          revision_type: kind,
        };
        const saved = onSaveRevision
          ? await onSaveRevision(payload)
          : await saveWorkspaceRevision(accessToken, payload);
        lastSavedCodeRef.current = code;
        setRevisions((prev) => [saved, ...prev.slice(0, 19)]);
        setLastSavedAt(saved.created_at);
        setAutosaveState("saved");
      } catch {
        setAutosaveState("error");
      }
    },
    [
      accessToken,
      code,
      explanationText,
      onSaveRevision,
      predictionText,
      problem.version_id,
      selectedLang,
    ],
  );

  // Debounced autosave when code changes (never overwrites local edits)
  useEffect(() => {
    if (code === lastSavedCodeRef.current) return;
    setAutosaveState("dirty");
    const handle = window.setTimeout(() => {
      void persistRevision("autosave");
    }, 3500);
    return () => window.clearTimeout(handle);
  }, [code, persistRevision]);

  function handleLanguageSwitch(nextSlug: string) {
    draftsByLangRef.current[selectedLang] = code;
    setSelectedLang(nextSlug);
    const variant = problem.variants.find((v) => v.language_slug === nextSlug);
    const existingRev = revisions.find((r) => r.language_slug === nextSlug);
    const starter =
      problem.mode === "debugging" && variant?.buggy_starter_code
        ? variant.buggy_starter_code
        : (variant?.starter_code ?? "");
    const nextCode =
      draftsByLangRef.current[nextSlug] ?? existingRev?.source_code ?? starter;
    setCode(nextCode);
    lastSavedCodeRef.current = existingRev?.source_code ?? starter;
    setAutosaveState(nextCode === lastSavedCodeRef.current ? "idle" : "dirty");
  }

  function handleResetStarter() {
    setCode(initialStarter);
    setAutosaveState("dirty");
  }

  function upsertSubmissionSummary(item: SubmissionResponse) {
    const summary: SubmissionSummaryItem = {
      id: item.id,
      problem_id: item.problem_id,
      problem_version_id: item.problem_version_id,
      language_slug: item.language_slug,
      submission_kind: item.submission_kind,
      status: item.status,
      verdict: item.verdict,
      passed_tests: item.passed_tests,
      total_tests: item.total_tests,
      runtime_ms: item.runtime_ms,
      memory_kb: item.memory_kb,
      execution_provider: item.execution_provider ?? "judge0",
      created_at: item.created_at,
    };
    setSubmissions((prev) => [summary, ...prev.filter((s) => s.id !== item.id)]);
  }

  function derivePhaseFromSubmission(
    sub: SubmissionResponse,
  ): ExecutionLifecycleState {
    if (sub.status === "queued") return "queued";
    if (sub.status === "running") return "running";
    if (sub.status === "completed") {
      return sub.verdict === "time_limit_exceeded" ? "timed_out" : "completed";
    }
    const engineErr =
      typeof sub.execution_evidence?.engine_error === "string"
        ? sub.execution_evidence.engine_error
        : "";
    if (
      sub.verdict === "time_limit_exceeded" ||
      engineErr.includes("timeout")
    ) {
      return "timed_out";
    }
    if (
      engineErr.includes("unavailable") ||
      engineErr.includes("disconnected") ||
      engineErr.includes("stopped")
    ) {
      return "unavailable";
    }
    return "failed";
  }

  async function pollSubmissionUntilDone(
    initial: SubmissionResponse,
    runToken: number,
  ): Promise<SubmissionResponse> {
    let latest = initial;
    const deadline = Date.now() + EXECUTION_MAX_POLL_MS;
    while (
      (latest.status === "queued" || latest.status === "running") &&
      Date.now() < deadline
    ) {
      if (!isMountedRef.current || activePollRunRef.current !== runToken) {
        return latest;
      }
      await new Promise((resolve) =>
        window.setTimeout(resolve, EXECUTION_POLL_INTERVAL_MS),
      );
      if (!isMountedRef.current || activePollRunRef.current !== runToken) {
        return latest;
      }
      latest = onPollSubmission
        ? await onPollSubmission(latest.id)
        : await fetchSubmissionDetail(accessToken, latest.id);
      if (!isMountedRef.current || activePollRunRef.current !== runToken) {
        return latest;
      }
      setActiveSubmission(latest);
      upsertSubmissionSummary(latest);
      setExecutionPhase(derivePhaseFromSubmission(latest));
    }
    return latest;
  }

  async function handleCancelActiveExecution() {
    if (!activeSubmission || activeSubmission.status !== "queued") return;
    setCancellingExecution(true);
    try {
      const updated = onCancelSubmission
        ? await onCancelSubmission(activeSubmission.id)
        : await cancelSubmission(accessToken, activeSubmission.id);
      activePollRunRef.current += 1;
      setActiveSubmission(updated);
      upsertSubmissionSummary(updated);
      setExecutionPhase(derivePhaseFromSubmission(updated));
      setRunningKind(null);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not cancel execution.",
      );
    } finally {
      setCancellingExecution(false);
    }
  }

  async function handleRunCustomInput() {
    setErrorMessage(null);
    setCustomRunning(true);
    try {
      const res = await runCustomInput(accessToken, {
        problem_id: problem.problem_id,
        language_slug: selectedLang,
        source_code: code,
        custom_input: customInputText,
        expected_output:
          customExpectedText.trim().length > 0 ? customExpectedText : undefined,
      });
      if (isMountedRef.current) {
        setCustomRunResult(res);
      }
    } catch (err) {
      if (isMountedRef.current) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Could not execute custom input.",
        );
      }
    } finally {
      if (isMountedRef.current) {
        setCustomRunning(false);
      }
    }
  }

  async function handleExecute(kind: "run" | "submit") {
    if (runningKind !== null) return;
    const runToken = activePollRunRef.current + 1;
    activePollRunRef.current = runToken;
    setErrorMessage(null);
    setRunningKind(kind);
    setExecutionPhase("queued");
    setBottomTab("results");
    setMobileTab("results");

    try {
      const payload = {
        problem_id: problem.problem_id,
        language_slug: selectedLang,
        submission_kind: kind,
        source_code: code,
        prediction_text: predictionText.trim() || undefined,
        explanation_text: explanationText.trim() || undefined,
      };
      let result = onExecuteCode
        ? await onExecuteCode(payload)
        : await createSubmission(accessToken, payload);

      if (!isMountedRef.current || activePollRunRef.current !== runToken) {
        return;
      }

      setActiveSubmission(result);
      upsertSubmissionSummary(result);
      lastSavedCodeRef.current = code;
      setAutosaveState("saved");
      setLastSavedAt(result.created_at);
      setExecutionPhase(derivePhaseFromSubmission(result));

      // Poll cleanly when backend enqueues work for the local outbound Judge0 runner
      if (result.status === "queued" || result.status === "running") {
        result = await pollSubmissionUntilDone(result, runToken);
        if (!isMountedRef.current || activePollRunRef.current !== runToken) {
          return;
        }
        if (result.status === "queued" || result.status === "running") {
          setExecutionPhase("timed_out");
          setErrorMessage(
            executionStatus?.pc_independent
              ? "Timed out waiting for cloud code execution to finish. Please retry or click 'Recheck' to verify runner status."
              : "The code runner is taking too long. Your code is saved. Click 'Recheck' below in a moment.",
          );
          void refreshExecutionAvailability();
          return;
        }
      }

      if (result.status === "failed") {
        const userMsg =
          typeof result.execution_evidence?.user_message === "string"
            ? result.execution_evidence.user_message
            : "Code execution failed before completing all tests.";
        setErrorMessage(userMsg);
        void refreshExecutionAvailability();
      } else if (
        result.submission_kind === "submit" &&
        result.verdict === "accepted"
      ) {
        void queryClient?.invalidateQueries({ queryKey: ["problems"] });
        // Refresh linked independent transfer challenge unlock state after Submit Code passes
        fetchTransferChallenge(accessToken, problem.problem_id)
          .then((nextChallenge) => {
            if (isMountedRef.current) setTransferChallenge(nextChallenge);
          })
          .catch(() => undefined);
      }
    } catch (err) {
      if (!isMountedRef.current || activePollRunRef.current !== runToken) {
        return;
      }
      const isUnavailable =
        err instanceof ApiClientError &&
        (err.status === 503 || err.code === "EXECUTION_SERVICE_UNAVAILABLE");
      const isTimedOut =
        err instanceof ApiClientError &&
        (err.status === 504 || err.code === "EXECUTION_TIMEOUT");
      if (isUnavailable) {
        setExecutionPhase("unavailable");
        void refreshExecutionAvailability();
      } else if (isTimedOut) {
        setExecutionPhase("timed_out");
      } else {
        setExecutionPhase("failed");
      }
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Execution request failed. Please try again.",
      );
      setBottomTab("results");
      setMobileTab("results");
    } finally {
      if (isMountedRef.current && activePollRunRef.current === runToken) {
        setRunningKind(null);
      }
    }
  }

  async function handleInspectSubmission(submissionId: string) {
    const reqId = ++inspectReqIdRef.current;
    setLoadingSubId(submissionId);
    setErrorMessage(null);
    try {
      const detail = await fetchSubmissionDetail(accessToken, submissionId);
      if (isMountedRef.current && inspectReqIdRef.current === reqId) {
        setActiveSubmission(detail);
        setBottomTab("results");
        setMobileTab("results");
      }
    } catch (err) {
      if (isMountedRef.current && inspectReqIdRef.current === reqId) {
        setErrorMessage(
          err instanceof Error ? err.message : "Could not load submission.",
        );
      }
    } finally {
      if (isMountedRef.current && inspectReqIdRef.current === reqId) {
        setLoadingSubId(null);
      }
    }
  }

  function handleRestoreRevision(rev: RevisionResponse) {
    draftsByLangRef.current[selectedLang] = code;
    if (
      rev.language_slug &&
      rev.language_slug !== selectedLang &&
      problem.variants.some((v) => v.language_slug === rev.language_slug)
    ) {
      setSelectedLang(rev.language_slug);
    }
    draftsByLangRef.current[rev.language_slug || selectedLang] = rev.source_code;
    setCode(rev.source_code);
    if (rev.prediction_text) setPredictionText(rev.prediction_text);
    if (rev.explanation_text) setExplanationText(rev.explanation_text);
    lastSavedCodeRef.current = rev.source_code;
    setAutosaveState("saved");
    setMobileTab("editor");
  }

  // Real evidence-driven debugging workflow steps
  const hasRun = submissions.some((s) => s.submission_kind === "run") ||
    activeSubmission !== null;
  const hasModifiedStarter = code.trim() !== initialStarter.trim();
  const hasAcceptedSubmit =
    activeSubmission?.submission_kind === "submit" &&
    activeSubmission.verdict === "accepted" ||
    submissions.some(
      (s) => s.submission_kind === "submit" && s.verdict === "accepted",
    );

  const debuggingSteps = [
    { label: "Understand", done: true },
    { label: "Predict", done: predictionText.trim().length >= 5 },
    { label: "Run", done: hasRun },
    { label: "Investigate", done: hasRun },
    { label: "Explain", done: explanationText.trim().length >= 10 },
    { label: "Fix", done: hasModifiedStarter },
    { label: "Verify", done: hasAcceptedSubmit },
  ];

  const isCloudExecutionActive = activeSubmission?.execution_provider
    ? activeSubmission.execution_provider === "onlinecompiler"
    : Boolean(executionStatus?.pc_independent && problem.memory_limit_kb === 524288);

  return (
    <div className="tf-animate-enter space-y-4 overflow-x-hidden">
      <WorkspaceHeader
        problem={problem}
        isDebugging={isDebugging}
        executionStatus={executionStatus}
        refreshingRunnerStatus={refreshingRunnerStatus}
        onRefreshRunnerStatus={() => {
          void refreshExecutionAvailability();
        }}
        hasAcceptedSubmit={hasAcceptedSubmit}
        transferChallenge={transferChallenge}
        debuggingSteps={debuggingSteps}
        mobileTab={mobileTab}
        onSelectMobileTab={(tab, syncBottom) => {
          setMobileTab(tab);
          if (syncBottom) setBottomTab(syncBottom);
        }}
        onOpenTransferVerify={() => {
          setBottomTab("verify");
          setMobileTab("verify");
        }}
      />

      <div className="grid gap-4 lg:grid-cols-12">
        <ProblemStatementPane
          problem={problem}
          isDebugging={isDebugging}
          debuggingPrompt={activeVariant?.debugging_prompt}
          mobileTab={mobileTab}
          predictionText={predictionText}
          explanationText={explanationText}
          onChangePrediction={setPredictionText}
          onChangeExplanation={setExplanationText}
        />

        <div className="min-w-0 space-y-4 lg:col-span-7">
          <section
            aria-label={tx("Code editor workspace")}
            className={`overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 ${mobileTab === "editor" ? "block" : "hidden lg:block"}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-900 px-4 py-2.5 text-white">
              <div className="flex items-center gap-2">
                <label htmlFor="workspace-lang-select" className="sr-only">{tx("Programming language")}</label>
                <select
                  id="workspace-lang-select"
                  value={selectedLang}
                  onChange={(e) => handleLanguageSwitch(e.target.value)}
                  className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-white focus:border-teal-400 focus:outline-none"
                >
                  {problem.variants.map((v) => (
                    <option key={v.language_slug} value={v.language_slug}>
                      {v.display_name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={handleResetStarter}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
                  title={tx("Reset editor to starter code")}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tx("Reset")}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    void persistRevision("manual");
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tx("Save")}</span>
                </button>

                <div
                  role="group"
                  aria-label={tx("Editor font size")}
                  className="inline-flex items-center rounded-md border border-slate-700 bg-slate-800 text-[11px]"
                >
                  <button
                    type="button"
                    aria-label={tx("Decrease font size")}
                    onClick={() =>
                      setEditorFontSize((s) => Math.max(12, s - 2))
                    }
                    className="px-2 py-1 text-slate-300 hover:text-white"
                  >
                    A-
                  </button>
                  <span
                    data-testid="editor-font-size"
                    className="border-x border-slate-700 px-1.5 py-1 font-mono text-slate-200 tabular-nums"
                  >
                    {editorFontSize}
                  </span>
                  <button
                    type="button"
                    aria-label={tx("Increase font size")}
                    onClick={() =>
                      setEditorFontSize((s) => Math.min(22, s + 2))
                    }
                    className="px-2 py-1 text-slate-300 hover:text-white"
                  >
                    A+
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span aria-live="polite" className="text-[11px] text-slate-400">
                  {autosaveState === "saving"
                    ? tx("Saving...")
                    : autosaveState === "dirty"
                      ? tx("Unsaved edits")
                      : autosaveState === "error"
                        ? tx("Autosave failed")
                        : lastSavedAt
                          ? tx("Saved")
                          : tx("Ready")}
                </span>

                <button
                  type="button"
                  disabled={runningKind !== null || !code.trim()}
                  onClick={() => {
                    void handleExecute("run");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700/40 bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {runningKind === "run" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {runningKind === "run"
                      ? executionPhase === "queued"
                        ? tx("Queued...")
                        : tx("Running...")
                      : tx("Run Code")}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={runningKind !== null || !code.trim()}
                  onClick={() => {
                    void handleExecute("submit");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {runningKind === "submit" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {runningKind === "submit"
                      ? executionPhase === "queued"
                        ? tx("Queued...")
                        : tx("Running...")
                      : tx("Submit Code")}
                  </span>
                </button>
              </div>
            </div>

            <CodeEditor
              ref={editorRef}
              language={activeVariant?.monaco_language ?? "python"}
              value={code}
              onChange={setCode}
              usePlainTextarea={usePlainEditor}
              fontSize={editorFontSize}
            />

            <MobileCodeToolbar
              onInsertSymbol={(sym) => editorRef.current?.insertText(sym)}
              onRun={() => {
                void handleExecute("run");
              }}
              onSubmit={() => {
                void handleExecute("submit");
              }}
              runningKind={runningKind}
              disabled={runningKind !== null || !code.trim()}
            />

            {selectedLang === "python" ? (
              <div className="border-t border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <BrowserPythonRunner
                  code={code}
                  stdin={customInputText}
                  languageSlug={selectedLang}
                />
              </div>
            ) : null}
          </section>

          <section
            aria-label={tx("Execution results, AI Helper, and verification")}
            className={`rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 ${
              mobileTab === "results" ||
              mobileTab === "mentor" ||
              mobileTab === "verify"
                ? "block"
                : "hidden lg:block"
            }`}
          >
            <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 px-3 pt-2 dark:border-slate-800 sm:px-4">
              {(
                [
                  ["results", tx("Execution Results")],
                  ["custom", tx("Custom Input")],
                  ["mentor", tx("AI Helper")],
                  [
                    "verify",
                    transferChallenge?.unlocked
                      ? tx("Solo Challenge (Unlocked)")
                      : tx("Solo Challenge"),
                  ],
                  ["qa", tx("Q&A")],
                  ["submissions", `${tx("Submissions")} (${submissions.length})`],
                  ["revisions", `${tx("Revisions")} (${revisions.length})`],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setBottomTab(tabKey)}
                  className={`border-b-2 px-3 py-2 text-xs font-semibold transition ${
                    bottomTab === tabKey
                      ? "border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300"
                      : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="p-4">
              {errorMessage ? (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  <span>{errorMessage}</span>
                </div>
              ) : null}

              {bottomTab === "results" ? (
                <ExecutionResultsTab
                  runningKind={runningKind}
                  executionPhase={executionPhase}
                  isCloudExecutionActive={isCloudExecutionActive}
                  activeSubmission={activeSubmission}
                  cancellingExecution={cancellingExecution}
                  executionStatus={executionStatus}
                  refreshingRunnerStatus={refreshingRunnerStatus}
                  errorMessage={errorMessage}
                  transferChallenge={transferChallenge}
                  onCancelExecution={() => {
                    void handleCancelActiveExecution();
                  }}
                  onRefreshRunnerStatus={() => {
                    void refreshExecutionAvailability();
                  }}
                  onInspectSubmission={(id) => {
                    void handleInspectSubmission(id);
                  }}
                  onOpenMentor={() => {
                    setBottomTab("mentor");
                    setMobileTab("mentor");
                  }}
                  onOpenTransfer={() => {
                    setBottomTab("verify");
                    setMobileTab("verify");
                  }}
                />
              ) : bottomTab === "custom" ? (
                <CustomInputTab
                  customInputText={customInputText}
                  customExpectedText={customExpectedText}
                  customRunning={customRunning}
                  codeEmpty={!code.trim()}
                  customRunResult={customRunResult}
                  onChangeCustomInput={setCustomInputText}
                  onChangeCustomExpected={setCustomExpectedText}
                  onRunCustomInput={() => {
                    void handleRunCustomInput();
                  }}
                />
              ) : bottomTab === "mentor" ? (
                <MentorPanel
                  accessToken={accessToken}
                  problemId={problem.problem_id}
                  latestSubmissionId={
                    activeSubmission?.id ?? submissions[0]?.id ?? null
                  }
                  latestVerdict={
                    activeSubmission?.verdict ?? submissions[0]?.verdict ?? null
                  }
                  session={mentorSession}
                  onSessionChange={setMentorSession}
                />
              ) : bottomTab === "verify" ? (
                <TransferVerificationPanel
                  accessToken={accessToken}
                  challenge={transferChallenge}
                  activeLanguageSlug={selectedLang}
                  latestAcceptedSubmissionId={
                    submissions.find(
                      (s) =>
                        s.submission_kind === "submit" &&
                        s.verdict === "accepted",
                    )?.id ?? null
                  }
                  usePlainEditor={usePlainEditor}
                  onRefreshChallenge={async () => {
                    try {
                      const refreshed = await fetchTransferChallenge(
                        accessToken,
                        problem.problem_id,
                      );
                      setTransferChallenge(refreshed);
                    } catch {
                      // ignore transient refresh failure
                    }
                  }}
                />
              ) : bottomTab === "qa" ? (
                !qaLoaded ? (
                  <div className="flex items-center gap-2 py-6 text-xs text-slate-500 dark:text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{tx("Loading...")}</span>
                  </div>
                ) : (
                  <ProblemQaPanel
                    comments={qaComments}
                    onPost={async (body, isSpoiler) => {
                      const created = await createProblemComment(
                        accessToken,
                        problem.problem_id,
                        { body, is_spoiler: isSpoiler },
                      );
                      setQaComments((prev) => [created, ...prev]);
                    }}
                    onReport={async (commentId, reason) => {
                      await reportProblemComment(
                        accessToken,
                        problem.problem_id,
                        commentId,
                        reason,
                      );
                    }}
                    onBlockUser={async (userId) => {
                      await blockSocialUser(accessToken, userId);
                      setQaComments((prev) =>
                        prev.filter((c) => c.author_user_id !== userId),
                      );
                    }}
                    onDelete={async (commentId) => {
                      await deleteProblemComment(
                        accessToken,
                        problem.problem_id,
                        commentId,
                      );
                      setQaComments((prev) =>
                        prev.filter((c) => c.id !== commentId),
                      );
                    }}
                  />
                )
              ) : bottomTab === "submissions" ? (
                <SubmissionsHistoryTab
                  submissions={submissions}
                  loadingSubId={loadingSubId}
                  onInspectSubmission={(id) => {
                    void handleInspectSubmission(id);
                  }}
                  onCompareStarter={() => {
                    setCompareRevisionId("__starter__");
                    setBottomTab("revisions");
                  }}
                />
              ) : (
                <RevisionsHistoryTab
                  revisions={revisions}
                  codeDiffPreview={codeDiffPreview}
                  onSelectCompareRevision={setCompareRevisionId}
                  onRestoreRevision={handleRestoreRevision}
                />
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

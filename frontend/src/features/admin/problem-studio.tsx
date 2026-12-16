"use client";

import {
  AlertCircle,
  CheckCircle2,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  GovernanceActionBar,
  ReviewAuditTrail,
} from "@/features/admin/problem-studio/governance-panels";
import { ProblemCatalogSidebar } from "@/features/admin/problem-studio/problem-catalog-sidebar";
import { TestCasesEditor } from "@/features/admin/problem-studio/test-cases-editor";
import {
  createDefaultPythonVariant,
  defaultTestCases,
  SUPPORTED_LANGUAGE_SLUGS,
  type EditableTestCase,
  type EditableVariant,
} from "@/features/admin/problem-studio/types";
import { getLanguageDisplayName } from "@/lib/languages";
import {
  approveAdminProblem,
  archiveAdminProblem,
  createAdminProblem,
  fetchAdminProblemDetail,
  fetchAdminProblems,
  fetchAdminProblemVersions,
  publishAdminProblem,
  rejectAdminProblem,
  submitAdminProblemForReview,
  syncAdminLanguages,
  updateAdminProblem,
  validateAdminProblem,
} from "@/lib/api-client";
import type {
  AdminProblemDetail,
  AdminProblemListItem,
  AdminProblemVersionsResponse,
  AdminValidationReport,
  Difficulty,
  ProblemMode,
} from "@/types/problems";

interface AdminProblemStudioProps {
  accessToken: string;
  initialProblems: AdminProblemListItem[];
  initialSelectedProblemId?: string;
}

export function AdminProblemStudio({
  accessToken,
  initialProblems,
  initialSelectedProblemId,
}: AdminProblemStudioProps) {
  const [problems, setProblems] =
    useState<AdminProblemListItem[]>(initialProblems);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [difficultyFilter, setDifficultyFilter] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] =
    useState<AdminProblemDetail | null>(null);
  const [versionsData, setVersionsData] =
    useState<AdminProblemVersionsResponse | null>(null);
  const [showVersions, setShowVersions] = useState(false);

  // Reject feedback dialog state
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectNotes, setRejectNotes] = useState("");

  // Authoring form state (multi-language variant safe)
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [statementMd, setStatementMd] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("beginner");
  const [trackSlug, setTrackSlug] = useState<string>("");
  const [mode, setMode] = useState<ProblemMode>("coding");
  const [topicsCsv, setTopicsCsv] = useState("loops, conditionals");
  const [skillsCsv, setSkillsCsv] = useState("loops");
  const [prerequisitesCsv, setPrerequisitesCsv] = useState("variables");
  const [timeLimitMs, setTimeLimitMs] = useState("2000");
  const [memoryLimitKb, setMemoryLimitKb] = useState("524288");
  const [activeVariantLang, setActiveVariantLang] = useState<string>("python");
  const [variantsByLang, setVariantsByLang] = useState<
    Record<string, EditableVariant>
  >({
    python: createDefaultPythonVariant(),
  });
  const [testCases, setTestCases] =
    useState<EditableTestCase[]>(defaultTestCases);

  const [busyAction, setBusyAction] = useState<string | null>(
    initialSelectedProblemId ? "load" : null,
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [validationReport, setValidationReport] =
    useState<AdminValidationReport | null>(null);
  const selectReqIdRef = useRef(0);

  const activeVariant: EditableVariant = variantsByLang[activeVariantLang] ?? {
    language_slug: activeVariantLang,
    starter_code: "",
    reference_solution: "",
    buggy_starter_code: "",
    debugging_prompt: "",
    expected_bug_summary: "",
    expected_failure_category: "",
  };

  function updateActiveVariantField(
    field: keyof Omit<EditableVariant, "language_slug">,
    value: string,
  ) {
    setVariantsByLang((prev) => {
      const current = prev[activeVariantLang] ?? {
        language_slug: activeVariantLang,
        starter_code: "",
        reference_solution: "",
        buggy_starter_code: "",
        debugging_prompt: "",
        expected_bug_summary: "",
        expected_failure_category: "",
      };
      return {
        ...prev,
        [activeVariantLang]: {
          ...current,
          [field]: value,
        },
      };
    });
  }

  const starterCode = activeVariant.starter_code;
  const buggyStarterCode = activeVariant.buggy_starter_code;
  const debuggingPrompt = activeVariant.debugging_prompt;
  const referenceSolution = activeVariant.reference_solution;
  const expectedFailureCategory = activeVariant.expected_failure_category;

  const filteredProblems = problems.filter((item) => {
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    if (difficultyFilter !== "all" && item.difficulty !== difficultyFilter)
      return false;
    return true;
  });

  async function refreshList() {
    const res = await fetchAdminProblems(accessToken, { limit: 100 });
    setProblems(res.items);
  }

  function startNewDraft() {
    selectReqIdRef.current += 1;
    setBusyAction((curr) => (curr === "load" ? null : curr));
    setSelectedId(null);
    setSelectedDetail(null);
    setVersionsData(null);
    setShowVersions(false);
    setShowRejectBox(false);
    setValidationReport(null);
    setFeedback(null);
    setErrorMsg(null);
    setSlug("");
    setTitle("");
    setStatementMd("");
    setDifficulty("beginner");
    setTrackSlug("");
    setMode("coding");
    setTopicsCsv("loops, conditionals");
    setSkillsCsv("loops");
    setPrerequisitesCsv("variables");
    setTimeLimitMs("2000");
    setMemoryLimitKb("524288");
    setActiveVariantLang("python");
    setVariantsByLang({ python: createDefaultPythonVariant() });
    setTestCases(defaultTestCases);
  }

  const applyDetailToForm = useCallback((detail: AdminProblemDetail) => {
    setSelectedId(detail.problem_id);
    setSelectedDetail(detail);
    setSlug(detail.slug);
    setTitle(detail.title);
    setStatementMd(detail.statement_md);
    setDifficulty(detail.difficulty);
    setTrackSlug(detail.track_slug ?? "");
    setMode(detail.mode);
    setTopicsCsv(detail.topics.join(", "));
    setSkillsCsv(detail.skills.join(", "));
    setPrerequisitesCsv(detail.prerequisites.join(", "));
    setTimeLimitMs(String(detail.time_limit_ms));
    setMemoryLimitKb(String(detail.memory_limit_kb));
    if (detail.variants.length > 0) {
      const nextMap: Record<string, EditableVariant> = {};
      for (const v of detail.variants) {
        nextMap[v.language_slug] = {
          language_slug: v.language_slug,
          starter_code: v.starter_code,
          reference_solution: v.reference_solution,
          buggy_starter_code: v.buggy_starter_code ?? "",
          debugging_prompt: v.debugging_prompt ?? "",
          expected_bug_summary: v.expected_bug_summary ?? "",
          expected_failure_category: v.expected_failure_category ?? "",
        };
      }
      setVariantsByLang(nextMap);
      setActiveVariantLang(
        nextMap.python ? "python" : detail.variants[0].language_slug,
      );
    } else {
      setVariantsByLang({ python: createDefaultPythonVariant() });
      setActiveVariantLang("python");
    }
    setTestCases(
      detail.test_cases.map((tc) => ({
        ordinal: tc.ordinal,
        name: tc.name,
        input_data: tc.input_data,
        expected_output: tc.expected_output,
        is_hidden: tc.is_hidden,
      })),
    );
  }, []);

  const selectProblem = useCallback(
    async (problemId: string) => {
      const reqId = ++selectReqIdRef.current;
      setBusyAction("load");
      setErrorMsg(null);
      setFeedback(null);
      setValidationReport(null);
      setVersionsData(null);
      setShowRejectBox(false);
      try {
        const detail = await fetchAdminProblemDetail(accessToken, problemId);
        if (selectReqIdRef.current === reqId) {
          applyDetailToForm(detail);
        }
      } catch (err) {
        if (selectReqIdRef.current === reqId) {
          setErrorMsg(
            err instanceof Error ? err.message : "Failed to load problem.",
          );
        }
      } finally {
        if (selectReqIdRef.current === reqId) {
          setBusyAction(null);
        }
      }
    },
    [accessToken, applyDetailToForm],
  );

  useEffect(() => {
    if (!initialSelectedProblemId) return;
    let cancelled = false;
    const reqId = ++selectReqIdRef.current;
    void Promise.resolve()
      .then(() => {
        if (!cancelled && selectReqIdRef.current === reqId) {
          setBusyAction("load");
        }
        return fetchAdminProblemDetail(accessToken, initialSelectedProblemId);
      })
      .then((detail) => {
        if (!cancelled && selectReqIdRef.current === reqId) {
          applyDetailToForm(detail);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled && selectReqIdRef.current === reqId) {
          setErrorMsg(
            err instanceof Error ? err.message : "Failed to load problem.",
          );
        }
      })
      .finally(() => {
        if (!cancelled && selectReqIdRef.current === reqId) {
          setBusyAction((curr) => (curr === "load" ? null : curr));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, initialSelectedProblemId, applyDetailToForm]);

  function buildPayload(includeSlug: boolean) {
    const splitCsv = (val: string) =>
      val
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    const topics = splitCsv(topicsCsv);
    const skills = splitCsv(skillsCsv);
    const prerequisites = splitCsv(prerequisitesCsv);

    const variantEntries = Object.values(variantsByLang).filter(
      (v) =>
        v.language_slug === activeVariantLang ||
        v.starter_code.trim().length > 0 ||
        v.reference_solution.trim().length > 0,
    );
    const variantsPayload = (
      variantEntries.length > 0 ? variantEntries : [activeVariant]
    ).map((v) => {
      const item: Record<string, unknown> = {
        language_slug: v.language_slug,
        starter_code: v.starter_code,
        reference_solution: v.reference_solution,
      };
      if (mode === "debugging") {
        item.buggy_starter_code = v.buggy_starter_code || v.starter_code;
        item.debugging_prompt = v.debugging_prompt || null;
        item.expected_bug_summary = v.expected_bug_summary || null;
        item.expected_failure_category = v.expected_failure_category || null;
      }
      return item;
    });

    const base: Record<string, unknown> = {
      title: title.trim(),
      statement_md: statementMd.trim(),
      difficulty,
      track_slug: trackSlug || null,
      mode,
      topics,
      skills: skills.length > 0 ? skills : topics,
      prerequisites,
      learning_objectives: selectedDetail?.learning_objectives ?? [],
      examples: testCases
        .filter((tc) => !tc.is_hidden)
        .slice(0, 2)
        .map((tc) => ({
          input: tc.input_data,
          output: tc.expected_output,
          explanation: tc.name,
        })),
      time_limit_ms: Math.min(10000, Math.max(500, Number(timeLimitMs) || 2000)),
      memory_limit_kb: Math.min(
        524288,
        Math.max(16384, Number(memoryLimitKb) || 524288),
      ),
      variants: variantsPayload,
      test_cases: testCases.map((tc, idx) => ({
        ordinal: idx + 1,
        name: tc.name.trim() || `Test #${idx + 1}`,
        input_data: tc.input_data,
        expected_output: tc.expected_output,
        is_hidden: tc.is_hidden,
        weight: 1,
      })),
    };
    if (includeSlug) {
      base.slug = slug.trim().toLowerCase();
    }
    return base;
  }

  async function handleSaveDraft() {
    setBusyAction("save");
    setErrorMsg(null);
    setFeedback(null);
    try {
      const saved = selectedId
        ? await updateAdminProblem(accessToken, selectedId, buildPayload(false))
        : await createAdminProblem(accessToken, buildPayload(true));
      applyDetailToForm(saved);
      setFeedback(
        `Saved version v${saved.version_number} (${saved.status}). Run Judge0 validation before publishing.`,
      );
      await refreshList();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to save problem draft.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleValidate() {
    if (!selectedId) return;
    setBusyAction("validate");
    setErrorMsg(null);
    setFeedback(null);
    try {
      const report = await validateAdminProblem(accessToken, selectedId);
      setValidationReport(report);
      const reloaded = await fetchAdminProblemDetail(accessToken, selectedId);
      applyDetailToForm(reloaded);
      await refreshList();
      setFeedback(
        report.passed
          ? "Automated Judge0 validation PASSED. Submit for review or publish."
          : "Automated Judge0 validation FAILED. Inspect errors below.",
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Judge0 validation failed.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSubmitForReview() {
    if (!selectedId) return;
    setBusyAction("submit-review");
    setErrorMsg(null);
    try {
      const updated = await submitAdminProblemForReview(
        accessToken,
        selectedId,
        "Submitted from Admin Create Problems for curriculum review.",
      );
      applyDetailToForm(updated);
      await refreshList();
      setFeedback("Problem moved to In-Review queue.");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Submit for review failed.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApprove() {
    if (!selectedId) return;
    setBusyAction("approve");
    setErrorMsg(null);
    try {
      const updated = await approveAdminProblem(
        accessToken,
        selectedId,
        "Approved in Admin Create Problems.",
      );
      applyDetailToForm(updated);
      await refreshList();
      setFeedback("Problem approved by reviewer.");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Approval action failed.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReject() {
    if (!selectedId || rejectNotes.trim().length < 5) {
      setErrorMsg("Enter at least 5 characters of reviewer feedback.");
      return;
    }
    setBusyAction("reject");
    setErrorMsg(null);
    try {
      const updated = await rejectAdminProblem(
        accessToken,
        selectedId,
        rejectNotes.trim(),
      );
      applyDetailToForm(updated);
      setShowRejectBox(false);
      setRejectNotes("");
      await refreshList();
      setFeedback("Problem returned to draft with reviewer feedback.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Rejection failed.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePublish() {
    if (!selectedId) return;
    setBusyAction("publish");
    setErrorMsg(null);
    try {
      const updated = await publishAdminProblem(
        accessToken,
        selectedId,
        "Published to student Practice page.",
      );
      applyDetailToForm(updated);
      await refreshList();
      setFeedback(
        `Version v${updated.version_number} published live to the student Practice page.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Publish action failed.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleArchive() {
    if (!selectedId || !selectedDetail) return;
    const assigned = selectedDetail.assigned_courses_count;
    const confirmed = window.confirm(
      assigned > 0
        ? `Archive '${selectedDetail.slug}'? Historical versions will remain intact for ${assigned} assigned course(s), while removing it from new discovery.`
        : `Archive '${selectedDetail.slug}' from the student Practice page?`,
    );
    if (!confirmed) return;

    setBusyAction("archive");
    setErrorMsg(null);
    try {
      const res = await archiveAdminProblem(
        accessToken,
        selectedId,
        "Archived in Admin Create Problems.",
      );
      const reloaded = await fetchAdminProblemDetail(accessToken, selectedId);
      applyDetailToForm(reloaded);
      await refreshList();
      setFeedback(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Archive failed.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleVersions() {
    if (!selectedId) return;
    if (showVersions) {
      setShowVersions(false);
      return;
    }
    setBusyAction("versions");
    try {
      const vData = await fetchAdminProblemVersions(accessToken, selectedId);
      setVersionsData(vData);
      setShowVersions(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not load version history.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSyncLanguages() {
    setBusyAction("sync");
    setErrorMsg(null);
    try {
      const res = await syncAdminLanguages(accessToken);
      setFeedback(
        `Synced ${res.synced_count} language runtimes from live Judge0 registry.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Unable to sync languages from Judge0.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
            Admin Create Problems
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            Author, Validate, Review &amp; Publish Problems
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Lifecycle: Draft → Judge0 Validation → In Review → Approve / Reject
            → Publish → Archive. Published assignments keep pinned versions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void handleSyncLanguages();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${busyAction === "sync" ? "animate-spin" : ""}`}
            />
            <span>Sync Judge0 Languages</span>
          </button>

          <button
            type="button"
            onClick={startNewDraft}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Problem</span>
          </button>
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {feedback ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>{feedback}</span>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <ProblemCatalogSidebar
          problemsCount={problems.length}
          filteredProblems={filteredProblems}
          selectedId={selectedId}
          statusFilter={statusFilter}
          difficultyFilter={difficultyFilter}
          onChangeStatusFilter={setStatusFilter}
          onChangeDifficultyFilter={setDifficultyFilter}
          onSelectProblem={(problemId) => {
            void selectProblem(problemId);
          }}
        />

        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-8">
          <GovernanceActionBar
            selectedId={selectedId}
            selectedDetail={selectedDetail}
            busyAction={busyAction}
            showRejectBox={showRejectBox}
            rejectNotes={rejectNotes}
            showVersions={showVersions}
            versionsData={versionsData}
            validationReport={validationReport}
            onSaveDraft={() => {
              void handleSaveDraft();
            }}
            onValidate={() => {
              void handleValidate();
            }}
            onSubmitForReview={() => {
              void handleSubmitForReview();
            }}
            onApprove={() => {
              void handleApprove();
            }}
            onToggleRejectBox={() => setShowRejectBox((v) => !v)}
            onChangeRejectNotes={setRejectNotes}
            onCancelReject={() => setShowRejectBox(false)}
            onConfirmReject={() => {
              void handleReject();
            }}
            onPublish={() => {
              void handlePublish();
            }}
            onToggleVersions={() => {
              void handleToggleVersions();
            }}
            onCloseVersions={() => setShowVersions(false)}
            onArchive={() => {
              void handleArchive();
            }}
          />

          {/* Authoring Form Fields — disabled while loading initial problem so edits cannot be overwritten (CR4-08) */}
          <fieldset
            disabled={busyAction === "load"}
            className="space-y-4 disabled:opacity-75"
          >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="problem-slug"
                className="block text-xs font-medium text-slate-700"
              >
                Slug (lowercase kebab-case)
              </label>
              <input
                id="problem-slug"
                name="slug"
                type="text"
                autoComplete="off"
                value={slug}
                disabled={Boolean(selectedId)}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="sum-of-even-numbers"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="problem-title"
                className="block text-xs font-medium text-slate-700"
              >
                Title
              </label>
              <input
                id="problem-title"
                name="title"
                type="text"
                autoComplete="off"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Problem title"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="problem-mode"
                className="block text-xs font-medium text-slate-700"
              >
                Mode
              </label>
              <select
                id="problem-mode"
                name="mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as ProblemMode)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="coding">Normal Coding</option>
                <option value="debugging">Debugging Mode</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="problem-difficulty"
                className="block text-xs font-medium text-slate-700"
              >
                Difficulty
              </label>
              <select
                id="problem-difficulty"
                name="difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as Difficulty)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="beginner">Beginner</option>
                <option value="basic">Basic</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="problem-track"
                className="block text-xs font-medium text-slate-700"
              >
                Learner Track Alignment
              </label>
              <select
                id="problem-track"
                name="trackSlug"
                value={trackSlug}
                onChange={(e) => setTrackSlug(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Auto / All Eligible</option>
                <option value="absolute_beginner">Absolute Beginner</option>
                <option value="basic_university">Basic University</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="problem-time-limit"
                  className="block text-xs font-medium text-slate-700"
                >
                  Time Limit (ms)
                </label>
                <input
                  id="problem-time-limit"
                  name="timeLimitMs"
                  type="number"
                  min={500}
                  max={10000}
                  value={timeLimitMs}
                  onChange={(e) => setTimeLimitMs(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="problem-memory-limit"
                  className="block text-xs font-medium text-slate-700"
                >
                  Memory (KB)
                </label>
                <input
                  id="problem-memory-limit"
                  name="memoryLimitKb"
                  type="number"
                  min={16384}
                  max={524288}
                  value={memoryLimitKb}
                  onChange={(e) => setMemoryLimitKb(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="problem-topics"
                className="block text-xs font-medium text-slate-700"
              >
                Topics (comma-separated)
              </label>
              <input
                id="problem-topics"
                name="topicsCsv"
                type="text"
                autoComplete="off"
                value={topicsCsv}
                onChange={(e) => setTopicsCsv(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="problem-skills"
                className="block text-xs font-medium text-slate-700"
              >
                Skill Map Nodes &amp; Prerequisites
              </label>
              <input
                id="problem-skills"
                name="skillsCsv"
                type="text"
                autoComplete="off"
                value={skillsCsv}
                onChange={(e) => setSkillsCsv(e.target.value)}
                placeholder="Skill slugs CSV (e.g. recursion_fundamentals)"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="problem-statement"
                className="block text-xs font-medium text-slate-700"
              >
                Problem Statement (Markdown)
              </label>
              <textarea
                id="problem-statement"
                name="statementMd"
                rows={4}
                value={statementMd}
                onChange={(e) => setStatementMd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {/* Language Variant Switcher (Preserves All Multi-Language Variants) */}
            <div className="sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <span className="text-xs font-semibold text-slate-700">
                  Language Variant Editor ({Object.keys(variantsByLang).length}{" "}
                  configured)
                </span>
                <div
                  role="tablist"
                  aria-label="Problem language variants"
                  className="flex flex-wrap gap-1.5"
                >
                  {Array.from(
                    new Set([
                      ...SUPPORTED_LANGUAGE_SLUGS,
                      ...Object.keys(variantsByLang),
                    ]),
                  ).map((langSlug) => {
                    const hasVariant = Boolean(
                      variantsByLang[langSlug]?.starter_code.trim() ||
                        variantsByLang[langSlug]?.reference_solution.trim(),
                    );
                    const isActive = activeVariantLang === langSlug;
                    return (
                      <button
                        key={langSlug}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setActiveVariantLang(langSlug)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                          isActive
                            ? "bg-indigo-600 text-white"
                            : hasVariant
                              ? "border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100"
                              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {getLanguageDisplayName(langSlug)}
                        {hasVariant ? " ✓" : ""}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="problem-starter-code"
                className="block text-xs font-medium text-slate-700"
              >
                {getLanguageDisplayName(activeVariantLang)} Starter Code
                (visible to students)
              </label>
              <textarea
                id="problem-starter-code"
                name="starterCode"
                rows={4}
                value={starterCode}
                onChange={(e) =>
                  updateActiveVariantField("starter_code", e.target.value)
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs"
              />
            </div>

            {mode === "debugging" ? (
              <>
                <div className="sm:col-span-2">
                  <label
                    htmlFor="problem-buggy-starter"
                    className="block text-xs font-medium text-indigo-800"
                  >
                    Validated Buggy Starter Code (must fail at least 1 test)
                  </label>
                  <textarea
                    id="problem-buggy-starter"
                    name="buggyStarterCode"
                    rows={4}
                    value={buggyStarterCode}
                    onChange={(e) =>
                      updateActiveVariantField(
                        "buggy_starter_code",
                        e.target.value,
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-indigo-200 bg-indigo-50/40 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="problem-debug-prompt"
                    className="block text-xs font-medium text-indigo-800"
                  >
                    Student Debugging Prompt
                  </label>
                  <input
                    id="problem-debug-prompt"
                    name="debuggingPrompt"
                    type="text"
                    autoComplete="off"
                    value={debuggingPrompt}
                    onChange={(e) =>
                      updateActiveVariantField(
                        "debugging_prompt",
                        e.target.value,
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-indigo-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="problem-expected-failure"
                    className="block text-xs font-medium text-indigo-800"
                  >
                    Expected Failure Category
                  </label>
                  <input
                    id="problem-expected-failure"
                    name="expectedFailureCategory"
                    type="text"
                    autoComplete="off"
                    value={expectedFailureCategory}
                    onChange={(e) =>
                      updateActiveVariantField(
                        "expected_failure_category",
                        e.target.value,
                      )
                    }
                    placeholder="e.g. wrong_answer, runtime_error"
                    className="mt-1 w-full rounded-lg border border-indigo-200 px-3 py-2 text-sm"
                  />
                </div>
              </>
            ) : null}

            <div className="sm:col-span-2">
              <label
                htmlFor="problem-ref-solution"
                className="block text-xs font-medium text-rose-800"
              >
                {getLanguageDisplayName(activeVariantLang)} Private Reference
                Solution (Admin-only, never exposed to students)
              </label>
              <textarea
                id="problem-ref-solution"
                name="referenceSolution"
                rows={4}
                value={referenceSolution}
                onChange={(e) =>
                  updateActiveVariantField("reference_solution", e.target.value)
                }
                className="mt-1 w-full rounded-lg border border-rose-200 bg-rose-50/30 px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <TestCasesEditor testCases={testCases} setTestCases={setTestCases} />
          </fieldset>

          <ReviewAuditTrail selectedDetail={selectedDetail} />
        </section>
      </div>
    </div>
  );
}

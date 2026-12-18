import type { computeLineDiff } from "@/lib/code-diff";
import type { TransferChallengeSummary } from "@/types/mentor";
import type {
  ExecutionAvailability,
  RevisionResponse,
  StudentProblemDetail,
  SubmissionResponse,
  SubmissionSummaryItem,
} from "@/types/problems";

export type MobileTab = "problem" | "editor" | "results" | "mentor" | "verify";

export type BottomTab =
  | "results"
  | "custom"
  | "mentor"
  | "verify"
  | "qa"
  | "submissions"
  | "revisions";

export type ExecutionLifecycleState =
  | "idle"
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "timed_out"
  | "unavailable";

export interface DebuggingStepItem {
  label: string;
  done: boolean;
}

export interface CodeDiffPreview {
  label: string;
  diff: ReturnType<typeof computeLineDiff>;
}

export interface CodingWorkspaceProps {
  accessToken: string;
  problem: StudentProblemDetail;
  initialSubmissions: SubmissionSummaryItem[];
  initialRevisions: RevisionResponse[];
  initialTransferChallenge?: TransferChallengeSummary | null;
  initialExecutionStatus?: ExecutionAvailability | null;
  preferredLanguageSlug?: string;
  initialBottomTab?: BottomTab;
  usePlainEditor?: boolean;
  onExecuteCode?: (payload: {
    problem_id: string;
    language_slug: string;
    submission_kind: "run" | "submit";
    source_code: string;
    prediction_text?: string;
    explanation_text?: string;
  }) => Promise<SubmissionResponse>;
  onPollSubmission?: (submissionId: string) => Promise<SubmissionResponse>;
  onCancelSubmission?: (submissionId: string) => Promise<SubmissionResponse>;
  onSaveRevision?: (payload: {
    problem_version_id: string;
    language_slug: string;
    source_code: string;
    prediction_text?: string;
    explanation_text?: string;
    revision_type: "autosave" | "manual";
  }) => Promise<RevisionResponse>;
}

"use client";

import { Suspense, use, useMemo, useState } from "react";
import { LanguageSelector } from "@/components/language-selector";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { useI18n } from "@/i18n/provider";
import { DashboardSectionState } from "@/features/dashboard/dashboard-section-state";
import { DebuggingTimelinePanel } from "@/features/growth/debugging-timeline-panel";
import { VerifiedProgressPanel } from "@/features/growth/verified-progress-panel";
import { DashboardHero } from "@/features/learning/dashboard/dashboard-hero";
import { EngagementFunSection } from "@/features/learning/dashboard/engagement-fun-section";
import { GrowthAndClassroomLinks } from "@/features/learning/dashboard/growth-and-classroom-links";
import { LearningTracksSection } from "@/features/learning/dashboard/learning-tracks-section";
import { RecommendedStepsSection } from "@/features/learning/dashboard/recommended-steps-section";
import { PersonalizedLearningHub } from "@/features/learning/personalized-learning-hub";
import { SkillGraphPanel } from "@/features/learning/skill-graph-panel";
import { selectLearningTrack } from "@/lib/api-client";
import { getLanguageDisplayName } from "@/lib/languages";
import type {
  DebuggingTimelineResponseView,
  VerifiedLearningProgressView,
} from "@/types/growth";
import type {
  LanguageProgressOverview,
  LearningDashboardView,
  StudentTrackStatus,
  TrackSlug,
} from "@/types/learning";

interface LearningDashboardClientProps {
  accessToken: string;
  studentName: string;
  initialDashboard: LearningDashboardView;
  languageOverview?: LanguageProgressOverview;
  initialLanguage?: "en" | "bn";
  verifiedProgress?: VerifiedLearningProgressView | null;
  debuggingTimeline?: DebuggingTimelineResponseView | null;
  verifiedProgressRequest?: Promise<VerifiedLearningProgressView | null>;
  debuggingTimelineRequest?: Promise<DebuggingTimelineResponseView | null>;
  dnaSummary?: {
    verifiedCount: number;
    totalDimensions: number;
    strengths: string[];
  };
  dailyPlanSummary?: {
    completedTasks: number;
    totalTasks: number;
    availableMinutes: number;
    versionNumber: number;
  };
  retentionSummary?: {
    dueCount: number;
    scheduledCount: number;
    retainedSkillsCount: number;
  };
  classroomSummary?: {
    enrolledCount: number;
    pendingAssignmentsCount: number;
    totalAssignmentsCount: number;
    recentClasses: Array<{
      courseId: string;
      code: string;
      title: string;
      status: string;
    }>;
  };
}

function StreamedVerifiedProgress({
  request,
  children,
}: {
  request: Promise<VerifiedLearningProgressView | null>;
  children: (progress: VerifiedLearningProgressView | null) => React.ReactNode;
}) {
  const progress = use(request);
  return (
    <>
      {!progress && <DashboardSectionState label="verified progress" failed />}
      {children(progress)}
    </>
  );
}

function StreamedDebuggingTimeline({
  request,
  language,
}: {
  request: Promise<DebuggingTimelineResponseView | null>;
  language: "en" | "bn";
}) {
  const timeline = use(request);
  return timeline ? (
    <DebuggingTimelinePanel timeline={timeline} language={language} compact />
  ) : (
    <DashboardSectionState label="debugging timeline" failed />
  );
}

export function LearningDashboardClient({
  accessToken,
  studentName,
  initialDashboard,
  languageOverview,
  initialLanguage = "en",
  verifiedProgress = null,
  debuggingTimeline = null,
  verifiedProgressRequest,
  debuggingTimelineRequest,
  dnaSummary,
  dailyPlanSummary,
  retentionSummary,
  classroomSummary,
}: LearningDashboardClientProps) {
  const { locale: globalLocale, setLocale: setGlobalLocale } = useI18n();
  const [localLangOverride, setLocalLangOverride] = useState<"en" | "bn" | null>(
    initialLanguage === "bn" ? "bn" : null,
  );
  const lang = localLangOverride ?? globalLocale;
  const setLang = (next: "en" | "bn") => {
    setLocalLangOverride(next);
    setGlobalLocale(next);
  };
  const [trackStatus, setTrackStatus] = useState<StudentTrackStatus>(
    initialDashboard.track_status,
  );
  const [savingTrack, setSavingTrack] = useState<TrackSlug | null>(null);
  const [trackError, setTrackError] = useState<string | null>(null);

  const isBn = lang === "bn";
  const activeLanguageLabel = getLanguageDisplayName(
    initialDashboard.language_slug,
  );
  const lessonPct =
    initialDashboard.lessons_total > 0
      ? Math.round(
          (initialDashboard.lessons_completed / initialDashboard.lessons_total) *
            100,
        )
      : 0;
  const { observedSkills, verifiedSkills } = useMemo(() => {
    let observed = 0;
    let verified = 0;
    for (const n of initialDashboard.skill_graph.nodes) {
      if (n.state !== "unobserved") observed += 1;
      if (
        n.state === "independent" ||
        n.state === "transferred" ||
        n.state === "retained"
      ) {
        verified += 1;
      }
    }
    return { observedSkills: observed, verifiedSkills: verified };
  }, [initialDashboard.skill_graph.nodes]);

  async function handleSelectTrack(slug: TrackSlug) {
    if (savingTrack !== null || trackStatus.selected_track_slug === slug) return;
    const previousTrackStatus = trackStatus;
    setTrackError(null);
    setSavingTrack(slug);
    setTrackStatus((prev) => ({ ...prev, selected_track_slug: slug }));
    try {
      const updated = await selectLearningTrack(accessToken, slug);
      setTrackStatus(updated);
    } catch (err) {
      setTrackStatus(previousTrackStatus);
      setTrackError(
        err instanceof Error ? err.message : "Could not update track.",
      );
    } finally {
      setSavingTrack(null);
    }
  }

  function renderVerifiedProgress(progress: VerifiedLearningProgressView | null) {
    return (
      <>
        {progress && <VerifiedProgressPanel progress={progress} language={lang} />}
        <PersonalizedLearningHub
          dashboard={initialDashboard}
          verifiedProgress={progress}
          retentionSummary={retentionSummary}
          dailyPlanSummary={dailyPlanSummary}
          language={lang}
        />
      </>
    );
  }

  return (
    <PullToRefresh>
    <div className="space-y-6" lang={lang}>
      <DashboardHero
        studentName={studentName}
        activeLanguageLabel={activeLanguageLabel}
        lang={lang}
        onChangeLang={setLang}
        dashboard={initialDashboard}
        trackStatus={trackStatus}
        lessonPct={lessonPct}
        observedSkills={observedSkills}
        verifiedSkills={verifiedSkills}
      />

      <EngagementFunSection
        accessToken={accessToken}
        lang={lang}
        languageSlug={initialDashboard.language_slug}
      />

      {languageOverview ? (
        <LanguageSelector
          accessToken={accessToken}
          initialOverview={languageOverview}
          explanationLanguage={lang}
        />
      ) : null}

      {verifiedProgressRequest ? (
        <Suspense fallback={<DashboardSectionState label="verified progress" />}>
          <StreamedVerifiedProgress request={verifiedProgressRequest}>
            {renderVerifiedProgress}
          </StreamedVerifiedProgress>
        </Suspense>
      ) : (
        renderVerifiedProgress(verifiedProgress)
      )}

      {debuggingTimelineRequest ? (
        <Suspense fallback={<DashboardSectionState label="debugging timeline" />}>
          <StreamedDebuggingTimeline
            request={debuggingTimelineRequest}
            language={lang}
          />
        </Suspense>
      ) : debuggingTimeline ? (
        <DebuggingTimelinePanel
          timeline={debuggingTimeline}
          language={lang}
          compact
        />
      ) : null}

      <RecommendedStepsSection
        recommendations={initialDashboard.recommendations}
        lessonsTotal={initialDashboard.lessons_total}
        isBn={isBn}
      />

      <LearningTracksSection
        trackStatus={trackStatus}
        savingTrack={savingTrack}
        trackError={trackError}
        isBn={isBn}
        onSelectTrack={(slug) => {
          void handleSelectTrack(slug);
        }}
      />

      <SkillGraphPanel graph={initialDashboard.skill_graph} language={lang} />

      <GrowthAndClassroomLinks
        isBn={isBn}
        activeLanguageLabel={activeLanguageLabel}
        lessonsTotal={initialDashboard.lessons_total}
        dnaSummary={dnaSummary}
        dailyPlanSummary={dailyPlanSummary}
        retentionSummary={retentionSummary}
        classroomSummary={classroomSummary}
      />
    </div>
    </PullToRefresh>
  );
}

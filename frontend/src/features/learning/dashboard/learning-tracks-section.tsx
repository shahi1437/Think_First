"use client";

import { CheckCircle2, Compass, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { StudentTrackStatus, TrackSlug } from "@/types/learning";

interface LearningTracksSectionProps {
  trackStatus: StudentTrackStatus;
  savingTrack: TrackSlug | null;
  trackError: string | null;
  isBn: boolean;
  onSelectTrack: (slug: TrackSlug) => void;
}

export function LearningTracksSection({
  trackStatus,
  savingTrack,
  trackError,
  isBn,
  onSelectTrack,
}: LearningTracksSectionProps) {
  return (
    <section
      aria-label="Four learning tracks"
      className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <h2 className="text-base font-bold text-slate-900">
            {isBn
              ? "চারটি লার্নিং ট্র্যাক (Four Learning Levels)"
              : "Four Learning Paths"}
          </h2>
        </div>
        {trackStatus.recommended_track_slug ? (
          <Badge variant="teal">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            <span>
              Evidence Recommended:{" "}
              {trackStatus.recommended_track_slug.replaceAll("_", " ")}
            </span>
          </Badge>
        ) : (
          <Badge variant="amber">
            <span>Level Test recommended for Verified Placement</span>
          </Badge>
        )}
      </div>

      <p className="text-sm leading-relaxed text-slate-600">
        {trackStatus.recommendation_reason}
      </p>

      {trackError ? (
        <p role="alert" className="text-sm font-medium text-rose-700">
          {trackError}
        </p>
      ) : null}

      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {trackStatus.tracks.map((tr) => {
          const isActive = trackStatus.selected_track_slug === tr.slug;
          const isRecommended = trackStatus.recommended_track_slug === tr.slug;
          return (
            <div
              key={tr.slug}
              className={`tf-card-interactive flex flex-col justify-between rounded-xl border p-4 ${
                isActive
                  ? "border-indigo-500 bg-indigo-50/40 ring-1 ring-indigo-500"
                  : "border-slate-200 bg-white hover:border-indigo-300"
              }`}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h3 className="text-base font-bold text-slate-900">
                    {isBn ? tr.title_bn : tr.title_en}
                  </h3>
                  {isRecommended ? (
                    <Badge variant="teal">Recommended</Badge>
                  ) : null}
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  {isBn ? tr.summary_bn : tr.summary_en}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  {isBn ? tr.target_audience_bn : tr.target_audience_en}
                </p>
              </div>

              <div className="mt-3.5">
                <button
                  type="button"
                  disabled={isActive || savingTrack !== null}
                  onClick={() => onSelectTrack(tr.slug)}
                  className={`tf-btn-press inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition ${
                    isActive
                      ? "bg-indigo-600 text-white"
                      : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                  } disabled:cursor-default`}
                >
                  {savingTrack === tr.slug ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  <span>
                    {isActive
                      ? isBn
                        ? "সক্রিয় ট্র্যাক"
                        : "Learning Path"
                      : isBn
                        ? "এই ট্র্যাক নির্বাচন করো"
                        : "Select Track"}
                  </span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

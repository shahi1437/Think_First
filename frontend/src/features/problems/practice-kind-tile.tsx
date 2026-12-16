interface PracticeKindTileProps {
  kind: "coding" | "debugging";
  selected: boolean;
  onSelect: () => void;
  isBn: boolean;
}

/** Large, picture-first filter: write code, or find the mistake. */
export function PracticeKindTile({
  kind,
  selected,
  onSelect,
  isBn,
}: PracticeKindTileProps) {
  const coding = kind === "coding";
  return (
    <button
      type="button"
      aria-pressed={selected}
      data-testid={`practice-kind-${kind}`}
      onClick={onSelect}
      className={`tf-btn-press flex min-h-[150px] flex-col justify-between gap-2 rounded-3xl border-4 p-3.5 text-left text-[#17153b] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] ${
        coding ? "bg-[#c9c5ff]" : "bg-[#ffb199]"
      } ${selected ? "border-[#17153b] dark:border-white" : "border-transparent"}`}
    >
      {coding ? (
        <svg aria-hidden="true" width="84" height="60" viewBox="0 0 84 60">
          <rect x="2" y="4" width="80" height="54" rx="10" fill="#17153b" />
          <g strokeWidth="5" strokeLinecap="round">
            <path d="M14 20h18" stroke="#b9b3ff" />
            <path d="M40 20h26" stroke="#ffffff" />
            <path d="M24 32h30" stroke="#a6ecd0" />
            <path d="M24 44h14" stroke="#ffd84d" />
          </g>
        </svg>
      ) : (
        <svg aria-hidden="true" width="84" height="60" viewBox="0 0 84 60">
          <path
            d="M14 18l12 8M10 34h14M14 52l12-8M62 22l8-8"
            stroke="#17153b"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <ellipse cx="42" cy="34" rx="21" ry="20" fill="#d6402f" />
          <path d="M42 14v40" stroke="#17153b" strokeWidth="3" />
          <g fill="#17153b">
            <circle cx="33" cy="28" r="4" />
            <circle cx="34" cy="42" r="4" />
            <circle cx="50" cy="42" r="4" />
            <path d="M29 17a14 10 0 0 1 26 0z" />
          </g>
          <circle
            cx="60"
            cy="38"
            r="15"
            fill="#ffffff"
            fillOpacity=".45"
            stroke="#17153b"
            strokeWidth="4"
          />
          <path d="M71 49l9 8" stroke="#17153b" strokeWidth="6" strokeLinecap="round" />
        </svg>
      )}
      <span>
        <span className="block text-lg font-bold leading-snug">
          {coding
            ? isBn
              ? "কোড লেখো"
              : "Write code"
            : isBn
              ? "ভুল ধরো"
              : "Find the bug"}
        </span>
        <span className="block text-sm">
          {coding
            ? isBn
              ? "নিজে বানাও"
              : "Build it yourself"
            : isBn
              ? "গোয়েন্দা হও"
              : "Be the detective"}
        </span>
      </span>
    </button>
  );
}

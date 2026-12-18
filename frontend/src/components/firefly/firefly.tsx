export type FireflyMood = "idle" | "cheer" | "think" | "oops";

/** Original Think First mascot. The belly glows; the eyes follow the mood. */
export function Firefly({
  mood = "idle",
  size = 72,
  className = "",
  title,
}: {
  mood?: FireflyMood;
  size?: number;
  className?: string;
  /** Accessible name. Leave out when the drawing is only decoration. */
  title?: string;
}) {
  const lookUp = mood === "think";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={`tf-firefly-bob shrink-0 ${className}`.trim()}
    >
      <circle className="tf-glow" cx="60" cy="88" r="31" fill="#ffd84d" opacity=".28" />
      <ellipse cx="28" cy="70" rx="24" ry="13" fill="#dcdcff" transform="rotate(24 28 70)" />
      <ellipse cx="92" cy="70" rx="24" ry="13" fill="#dcdcff" transform="rotate(-24 92 70)" />
      <ellipse cx="60" cy="84" rx="20" ry="24" fill="#ffd84d" />
      <ellipse cx="60" cy="90" rx="11" ry="13" fill="#fff6c9" />
      <path
        d="M49 24C46 12 39 8 33 10M71 24c3-12 10-16 16-14"
        stroke="#8f87ff"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle cx="32" cy="10" r="5" fill="#ffd84d" />
      <circle cx="88" cy="10" r="5" fill="#ffd84d" />
      <circle cx="60" cy="46" r="28" fill="#8f87ff" />
      <circle cx="39" cy="56" r="4.5" fill="#ffb199" />
      <circle cx="81" cy="56" r="4.5" fill="#ffb199" />
      {mood === "cheer" ? (
        <>
          <path
            d="M42 47q8-9 16 0M62 47q8-9 16 0"
            stroke="#17153b"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path d="M52 57q8 9 16 0z" fill="#17153b" />
        </>
      ) : (
        <>
          <circle cx="50" cy="45" r="9" fill="#fff" />
          <circle cx="70" cy="45" r="9" fill="#fff" />
          <circle cx={lookUp ? 53 : 50} cy={lookUp ? 42 : 46} r="4.5" fill="#17153b" />
          <circle cx={lookUp ? 73 : 70} cy={lookUp ? 42 : 46} r="4.5" fill="#17153b" />
          {mood === "oops" ? (
            <circle cx="60" cy="62" r="3.5" stroke="#17153b" strokeWidth="3" />
          ) : (
            <path
              d="M54 60q6 5 12 0"
              stroke="#17153b"
              strokeWidth="3"
              strokeLinecap="round"
            />
          )}
        </>
      )}
    </svg>
  );
}

/** A string of lanterns: one light for each finished step. */
export function LanternString({
  lit,
  total,
  label,
}: {
  lit: number;
  total: number;
  label: string;
}) {
  const count = Math.max(1, Math.min(total, 10));
  const width = 360;
  return (
    <svg
      viewBox={`0 0 ${width} 78`}
      className="h-auto w-full max-w-md"
      role="img"
      aria-label={label}
    >
      <path
        d={`M0 8Q${width / 2} 52 ${width} 8`}
        fill="none"
        stroke="#8c86c9"
        strokeWidth="2"
      />
      {Array.from({ length: count }, (_, i) => {
        const t = (i + 0.5) / count;
        const x = width * t;
        const y = 8 + 88 * t * (1 - t);
        const on = i < lit;
        return (
          <g key={i}>
            <path d={`M${x} ${y}v9`} stroke="#8c86c9" strokeWidth="2" />
            {on ? (
              <circle className="tf-glow" cx={x} cy={y + 18} r="20" fill="#ffd84d" opacity=".22" />
            ) : null}
            <circle
              cx={x}
              cy={y + 18}
              r="9"
              fill={on ? "#ffd84d" : "#25224f"}
              stroke={on ? "#ffd84d" : "#8c86c9"}
              strokeWidth="2"
            />
          </g>
        );
      })}
    </svg>
  );
}

/** A jar that fills with fireflies. `lit` is real progress, never a guess. */
export function FireflyJar({
  lit,
  capacity = 30,
  label,
  size = 96,
}: {
  lit: number;
  capacity?: number;
  label: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size * 1.22}
      viewBox="0 0 110 134"
      role="img"
      aria-label={label}
      className="shrink-0"
    >
      <rect x="25" y="4" width="60" height="14" rx="5" fill="#ffd84d" />
      <path
        d="M28 20h54c0 10 18 12 18 28v62a18 18 0 0 1-18 18H28a18 18 0 0 1-18-18V48c0-16 18-18 18-28z"
        fill="#ffffff"
        fillOpacity=".13"
        stroke="#ffffff"
        strokeWidth="3.5"
      />
      {Array.from({ length: capacity }, (_, i) => {
        const row = Math.floor(i / 5);
        return (
          <circle
            key={i}
            cx={25 + (i % 5) * 15 + (row % 2 ? 4 : -3)}
            cy={112 - row * 14}
            r="4.8"
            fill={i < lit ? "#ffd84d" : "#ffffff"}
            opacity={i < lit ? 1 : 0.2}
          />
        );
      })}
    </svg>
  );
}

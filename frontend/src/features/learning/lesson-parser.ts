/**
 * Deterministic Markdown heading splitter for the Phase 5 Lesson Player.
 * Preserves fenced code blocks intact (never splits on `#` comments inside code).
 * Returns `useStepPlayer: false` if fewer than 2 sections exist so the classic
 * single-page viewer renders unchanged.
 */

export interface LessonMarkdownStep {
  id: string;
  heading: string;
  bodyMd: string;
  estimatedMinutes: number;
}

export interface ParsedLessonSteps {
  useStepPlayer: boolean;
  steps: LessonMarkdownStep[];
}

export function normalizeOutputForComparison(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line, idx, arr) => {
      if (line.length > 0) return true;
      return idx > 0 && idx < arr.length - 1;
    })
    .join("\n")
    .trim();
}

export function parseLessonSteps(
  markdown: string | null | undefined,
  totalEstimatedMinutes = 10,
): ParsedLessonSteps {
  if (!markdown || typeof markdown !== "string") {
    return { useStepPlayer: false, steps: [] };
  }

  const normalized = markdown.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return { useStepPlayer: false, steps: [] };
  }

  const lines = normalized.split("\n");
  const sections: Array<{ heading: string; lines: string[] }> = [];
  let inFence = false;
  let fenceChar = "";
  let currentHeading: string | null = null;
  let currentLines: string[] = [];

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(```+|~~~+)/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inFence = false;
        fenceChar = "";
      }
      currentLines.push(line);
      continue;
    }

    if (!inFence) {
      const headingMatch = line.match(/^#{1,3}\s+(.+?)\s*$/);
      if (headingMatch) {
        if (currentHeading !== null || currentLines.some((l) => l.trim())) {
          sections.push({
            heading: currentHeading ?? "Overview",
            lines: currentLines,
          });
        }
        currentHeading = headingMatch[1].trim();
        currentLines = [];
        continue;
      }
    }

    currentLines.push(line);
  }

  if (currentHeading !== null || currentLines.some((l) => l.trim())) {
    sections.push({
      heading: currentHeading ?? "Overview",
      lines: currentLines,
    });
  }

  const nonEmpty = sections.filter(
    (s) => s.heading.trim().length > 0 || s.lines.some((l) => l.trim().length > 0),
  );

  if (nonEmpty.length < 2) {
    return { useStepPlayer: false, steps: [] };
  }

  const perStepMinutes = Math.max(
    1,
    Math.round(Math.max(2, totalEstimatedMinutes) / nonEmpty.length),
  );

  const steps: LessonMarkdownStep[] = nonEmpty.map((sec, idx) => ({
    id: `step-${idx + 1}`,
    heading: sec.heading,
    bodyMd: sec.lines.join("\n").trim(),
    estimatedMinutes: perStepMinutes,
  }));

  return { useStepPlayer: true, steps };
}

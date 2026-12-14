"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { MessageKey } from "@/i18n";
import { useT } from "@/i18n/provider";
import type { Verdict } from "@/types/problems";

const verdictConfig: Record<
  Verdict,
  {
    label: string;
    labelKey: MessageKey;
    variant: "emerald" | "rose" | "amber" | "neutral";
  }
> = {
  accepted: { label: "Accepted", labelKey: "verdicts.accepted", variant: "emerald" },
  wrong_answer: { label: "Wrong Answer", labelKey: "verdicts.wrong_answer", variant: "rose" },
  compilation_error: { label: "Compilation Error", labelKey: "verdicts.compile_error", variant: "amber" },
  runtime_error: { label: "Runtime Error", labelKey: "verdicts.runtime_error", variant: "rose" },
  time_limit_exceeded: { label: "Time Limit Exceeded", labelKey: "verdicts.time_limit_exceeded", variant: "amber" },
  memory_limit_exceeded: { label: "Memory Limit Exceeded", labelKey: "verdicts.memory_limit_exceeded", variant: "amber" },
  internal_error: { label: "Engine Error", labelKey: "verdicts.internal_error", variant: "neutral" },
  pending: { label: "Pending", labelKey: "verdicts.pending", variant: "neutral" },
};

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const { isBn, t } = useT();
  const cfg = verdictConfig[verdict];
  const Icon =
    verdict === "accepted"
      ? CheckCircle2
      : verdict === "time_limit_exceeded"
        ? Clock
        : verdict === "memory_limit_exceeded"
          ? Cpu
          : verdict === "wrong_answer" || verdict === "runtime_error"
            ? XCircle
            : AlertTriangle;

  return (
    <Badge variant={cfg.variant}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{isBn ? t(cfg.labelKey) : cfg.label}</span>
    </Badge>
  );
}

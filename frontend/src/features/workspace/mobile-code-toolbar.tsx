"use client";

import { useTx } from "@/i18n/phrases";
import { Loader2, Play, Send } from "lucide-react";
import { useT } from "@/i18n/provider";

const CODE_SYMBOLS: ReadonlyArray<{ label: string; value: string; ariaLabel: string }> = [
  { label: "Tab", value: "    ", ariaLabel: "Insert indentation tab" },
  { label: "{", value: "{", ariaLabel: "Insert opening brace" },
  { label: "}", value: "}", ariaLabel: "Insert closing brace" },
  { label: "(", value: "(", ariaLabel: "Insert opening parenthesis" },
  { label: ")", value: ")", ariaLabel: "Insert closing parenthesis" },
  { label: "[", value: "[", ariaLabel: "Insert opening bracket" },
  { label: "]", value: "]", ariaLabel: "Insert closing bracket" },
  { label: ";", value: ";", ariaLabel: "Insert semicolon" },
  { label: ":", value: ":", ariaLabel: "Insert colon" },
  { label: "=", value: "=", ariaLabel: "Insert equals sign" },
  { label: '"', value: '"', ariaLabel: "Insert double quote" },
  { label: "'", value: "'", ariaLabel: "Insert single quote" },
  { label: "<", value: "<", ariaLabel: "Insert less than" },
  { label: ">", value: ">", ariaLabel: "Insert greater than" },
];

interface MobileCodeToolbarProps {
  onInsertSymbol: (text: string) => void;
  onRun: () => void;
  onSubmit: () => void;
  runningKind: "run" | "submit" | null;
  disabled: boolean;
}

export function MobileCodeToolbar({
  onInsertSymbol,
  onRun,
  onSubmit,
  runningKind,
  disabled,
}: MobileCodeToolbarProps) {
  const tx = useTx();
  const { t } = useT();

  return (
    <div
      data-testid="mobile-code-toolbar"
      className="border-t border-slate-200 bg-slate-950 text-white lg:hidden"
    >
      {/* Horizontally scrollable symbol bar */}
      <div
        role="toolbar"
        aria-label={tx("Code symbols")}
        className="flex items-center gap-1.5 overflow-x-auto px-2.5 py-2"
      >
        {CODE_SYMBOLS.map((sym) => (
          <button
            key={sym.label}
            type="button"
            aria-label={sym.ariaLabel}
            onMouseDown={(e) => {
              // Preserve editor selection/focus on tap
              e.preventDefault();
            }}
            onClick={() => onInsertSymbol(sym.value)}
            className="tf-btn-press inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 px-2.5 font-mono text-sm font-semibold text-slate-100 active:bg-indigo-600"
          >
            {sym.label}
          </button>
        ))}
      </div>

      {/* Sticky mobile Run / Submit action bar */}
      <div className="grid grid-cols-2 gap-2 border-t border-slate-800 bg-slate-900/95 px-3 py-2.5">
        <button
          type="button"
          disabled={disabled}
          onClick={onRun}
          aria-label={t("common.run")}
          className="tf-btn-press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white transition hover:bg-teal-600 disabled:opacity-50"
        >
          {runningKind === "run" ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{t("common.run")}</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onSubmit}
          aria-label={t("common.submit")}
          className="tf-btn-press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
        >
          {runningKind === "submit" ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{t("common.submit")}</span>
        </button>
      </div>
    </div>
  );
}

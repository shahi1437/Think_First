"use client";

import { useTx } from "@/i18n/phrases";
import dynamic from "next/dynamic";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTheme } from "@/components/theme-provider";

const MONACO_SELF_HOSTED_VS_PATH = "/monaco/vs";

let monacoLoaderConfigured = false;

async function loadSelfHostedMonacoEditor() {
  const mod = await import("@monaco-editor/react");
  if (!monacoLoaderConfigured && typeof window !== "undefined") {
    mod.loader.config({ paths: { vs: MONACO_SELF_HOSTED_VS_PATH } });
    monacoLoaderConfigured = true;
  }
  return mod;
}

const BASE_MONACO_OPTIONS = {
  minimap: { enabled: false },
  tabSize: 4,
  automaticLayout: true,
  scrollBeyondLastLine: false,
  wordWrap: "on" as const,
  padding: { top: 12, bottom: 12 },
  accessibilitySupport: "on" as const,
};

const MonacoEditor = dynamic(loadSelfHostedMonacoEditor, {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[320px] items-center justify-center bg-slate-50 text-sm text-slate-700 dark:bg-[#1e1e1e] dark:text-slate-200">
      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
      <span>Loading code editor...</span>
    </div>
  ),
});

export interface CodeEditorHandle {
  insertText: (text: string) => void;
  focus: () => void;
}

interface MonacoEditorInstanceLike {
  getSelection: () => unknown;
  executeEdits: (
    source: string,
    edits: Array<{ range: unknown; text: string; forceMoveMarkers?: boolean }>,
  ) => void;
  focus: () => void;
  getDomNode: () => HTMLElement | null;
}

interface CodeEditorProps {
  language: string;
  value: string;
  onChange: (nextValue: string) => void;
  usePlainTextarea?: boolean;
  fontSize?: number;
}

interface FallbackMonacoModel {
  getValue: () => string;
  setValue: (v: string) => void;
}

const fallbackEditorModels = new Set<FallbackMonacoModel>();

export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(
  function CodeEditor(
    { language, value, onChange, usePlainTextarea = false, fontSize = 14 },
    ref,
  ) {
  const tx = useTx();
    const editorId = useId();
    const { theme } = useTheme();
    const isDark = theme === "dark";
    const [monacoMounted, setMonacoMounted] = useState(false);
    const [fallbackToTextarea, setFallbackToTextarea] =
      useState(usePlainTextarea);
    const valueRef = useRef(value);
    const onChangeRef = useRef(onChange);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const monacoInstanceRef = useRef<MonacoEditorInstanceLike | null>(null);

    const monacoOptions = useMemo(
      () => ({
        ...BASE_MONACO_OPTIONS,
        fontSize,
      }),
      [fontSize],
    );

    useEffect(() => {
      valueRef.current = value;
      onChangeRef.current = onChange;
    }, [value, onChange]);

    useImperativeHandle(
      ref,
      () => ({
        insertText(text: string) {
          const monacoEditor = monacoInstanceRef.current;
          if (monacoMounted && monacoEditor) {
            const selection = monacoEditor.getSelection();
            if (selection) {
              monacoEditor.executeEdits("mobile-symbol-bar", [
                { range: selection, text, forceMoveMarkers: true },
              ]);
              monacoEditor.focus();
              return;
            }
          }

          const textarea = textareaRef.current;
          if (textarea) {
            const start = textarea.selectionStart ?? valueRef.current.length;
            const end = textarea.selectionEnd ?? start;
            const next =
              valueRef.current.slice(0, start) +
              text +
              valueRef.current.slice(end);
            onChangeRef.current(next);
            const nextPos = start + text.length;
            requestAnimationFrame(() => {
              textarea.focus();
              textarea.setSelectionRange(nextPos, nextPos);
            });
            return;
          }

          onChangeRef.current(valueRef.current + text);
        },
        focus() {
          if (monacoMounted && monacoInstanceRef.current) {
            monacoInstanceRef.current.focus();
            return;
          }
          textareaRef.current?.focus();
        },
      }),
      [monacoMounted],
    );

    useEffect(() => {
      if (usePlainTextarea || monacoMounted) return;
      const timer = window.setTimeout(() => {
        setFallbackToTextarea(true);
      }, 8000);
      return () => window.clearTimeout(timer);
    }, [usePlainTextarea, monacoMounted]);

    useEffect(() => {
      if (!fallbackToTextarea || monacoMounted) return;
      const win = window as unknown as {
        monaco?: {
          editor?: {
            create?: unknown;
            getModels: () => FallbackMonacoModel[];
          };
        };
      };
      if (typeof win.monaco?.editor?.create === "function") {
        return;
      }
      const model: FallbackMonacoModel = {
        getValue: () => valueRef.current,
        setValue: (nextVal: string) => onChangeRef.current(nextVal),
      };
      fallbackEditorModels.add(model);
      win.monaco = win.monaco ?? {};
      win.monaco.editor = {
        getModels: () => Array.from(fallbackEditorModels),
      };
      return () => {
        fallbackEditorModels.delete(model);
        if (
          fallbackEditorModels.size === 0 &&
          win.monaco?.editor &&
          typeof win.monaco.editor.create !== "function"
        ) {
          delete win.monaco.editor;
        }
      };
    }, [fallbackToTextarea, monacoMounted]);

    if (usePlainTextarea) {
      return (
        <textarea
          ref={textareaRef}
          id={`code-editor-${editorId}`}
          name="sourceCode"
          aria-label={tx("Code editor")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          style={{ fontSize: `${fontSize}px` }}
          className="h-full min-h-[340px] w-full resize-none bg-white p-4 font-mono leading-relaxed text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 dark:bg-[#0f172a] dark:text-slate-100"
        />
      );
    }

    return (
      <div
        data-editor-theme={isDark ? "vs-dark" : "vs"}
        className="relative h-[320px] w-full overflow-hidden bg-white sm:h-[380px] lg:h-[420px] dark:bg-[#1e1e1e]"
      >
        {fallbackToTextarea && !monacoMounted ? (
          <div className="absolute inset-0 z-10 flex h-full flex-col bg-white dark:bg-[#0f172a]">
            <div
              role="status"
              aria-live="polite"
              data-testid="monaco-fallback-notice"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 bg-amber-50 px-3 py-1.5 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/50 dark:text-amber-100"
            >
              <span className="flex items-center gap-1.5">
                <AlertCircle
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>{tx("Switched to fast lightweight editor.")}{" "}
                  <span className="font-bengali">
                    দ্রুত হালকা এডিটর চালু করা হয়েছে।
                  </span>
                </span>
              </span>
              <button
                type="button"
                onClick={() => setFallbackToTextarea(false)}
                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-amber-950 hover:bg-white dark:border-amber-500/40 dark:bg-amber-900/40 dark:text-amber-100"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>{tx("Retry rich editor")}</span>
              </button>
            </div>
            <textarea
              ref={textareaRef}
              id={`code-editor-fallback-${editorId}`}
              name="sourceCode"
              aria-label={tx("Code editor")}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              spellCheck={false}
              style={{ fontSize: `${fontSize}px` }}
              className="monaco-editor flex-1 w-full resize-none bg-white p-4 font-mono leading-relaxed text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 dark:bg-[#0f172a] dark:text-slate-100"
            />
          </div>
        ) : (
          <MonacoEditor
            height="100%"
            language={language}
            theme={isDark ? "vs-dark" : "vs"}
            value={value}
            onMount={(editor) => {
              monacoInstanceRef.current =
                editor as unknown as MonacoEditorInstanceLike;
              setMonacoMounted(true);
              const textareas = editor
                .getDomNode()
                ?.querySelectorAll<HTMLTextAreaElement>("textarea");
              textareas?.forEach((textarea, idx) => {
                if (!textarea.id) {
                  textarea.id =
                    idx === 0
                      ? `code-editor-monaco-${editorId}`
                      : `code-editor-monaco-${editorId}-${idx}`;
                }
                if (!textarea.name) {
                  textarea.name = idx === 0 ? "sourceCode" : `sourceCode_${idx}`;
                }
                if (
                  textarea.getAttribute("aria-hidden") !== "true" &&
                  !textarea.getAttribute("aria-label")
                ) {
                  textarea.setAttribute("aria-label", "Editor content");
                }
              });
            }}
            onChange={(next) => onChange(next ?? "")}
            options={monacoOptions}
          />
        )}
      </div>
    );
  },
);

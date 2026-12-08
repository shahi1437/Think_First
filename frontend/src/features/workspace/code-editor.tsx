"use client";

import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTheme } from "@/components/theme-provider";

const MONACO_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 14,
  tabSize: 4,
  automaticLayout: true,
  scrollBeyondLastLine: false,
  wordWrap: "on" as const,
  padding: { top: 12, bottom: 12 },
  accessibilitySupport: "on" as const,
};

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[320px] items-center justify-center bg-slate-50 text-sm text-slate-700 dark:bg-[#1e1e1e] dark:text-slate-200">
      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
      <span>Loading Monaco code editor...</span>
    </div>
  ),
});

interface CodeEditorProps {
  language: string;
  value: string;
  onChange: (nextValue: string) => void;
  usePlainTextarea?: boolean;
}

interface FallbackMonacoModel {
  getValue: () => string;
  setValue: (v: string) => void;
}

const fallbackEditorModels = new Set<FallbackMonacoModel>();

export function CodeEditor({
  language,
  value,
  onChange,
  usePlainTextarea = false,
}: CodeEditorProps) {
  const editorId = useId();
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [monacoMounted, setMonacoMounted] = useState(false);
  const [fallbackToTextarea, setFallbackToTextarea] =
    useState(usePlainTextarea);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    valueRef.current = value;
    onChangeRef.current = onChange;
  }, [value, onChange]);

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
    // Never overwrite a real Monaco runtime if it is already loaded on window.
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
        id={`code-editor-${editorId}`}
        name="sourceCode"
        aria-label="Code editor"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        className="h-full min-h-[340px] w-full resize-none bg-white p-4 font-mono text-sm leading-relaxed text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 dark:bg-[#0f172a] dark:text-slate-100"
      />
    );
  }

  return (
    <div
      data-editor-theme={isDark ? "vs-dark" : "vs"}
      className="relative h-[320px] w-full overflow-hidden bg-white sm:h-[380px] lg:h-[420px] dark:bg-[#1e1e1e]"
    >
      {fallbackToTextarea && !monacoMounted ? (
        <textarea
          id={`code-editor-fallback-${editorId}`}
          name="sourceCode"
          aria-label="Code editor"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          className="monaco-editor absolute inset-0 z-10 h-full min-h-[340px] w-full resize-none bg-white p-4 font-mono text-sm leading-relaxed text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 dark:bg-[#0f172a] dark:text-slate-100"
        />
      ) : (
        <MonacoEditor
          height="100%"
          language={language}
          theme={isDark ? "vs-dark" : "vs"}
          value={value}
          onMount={(editor) => {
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
          options={MONACO_OPTIONS}
        />
      )}
    </div>
  );
}

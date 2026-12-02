"use client";

import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[320px] items-center justify-center bg-[#1e1e1e] text-sm text-slate-300">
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
        className="h-full min-h-[340px] w-full resize-none bg-[#0f172a] p-4 font-mono text-sm leading-relaxed text-slate-100 focus:outline-none"
      />
    );
  }

  return (
    <div className="relative h-[320px] w-full overflow-hidden bg-[#1e1e1e] sm:h-[380px] lg:h-[420px]">
      {fallbackToTextarea && !monacoMounted ? (
        <textarea
          id={`code-editor-fallback-${editorId}`}
          name="sourceCode"
          aria-label="Code editor"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          className="monaco-editor absolute inset-0 z-10 h-full min-h-[340px] w-full resize-none bg-[#0f172a] p-4 font-mono text-sm leading-relaxed text-slate-100 focus:outline-none"
        />
      ) : (
        <MonacoEditor
          height="100%"
          language={language}
          theme="vs-dark"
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
          options={{
            minimap: { enabled: false },
            fontSize: 14,
            tabSize: 4,
            automaticLayout: true,
            scrollBeyondLastLine: false,
            wordWrap: "on",
            padding: { top: 12, bottom: 12 },
            accessibilitySupport: "on",
          }}
        />
      )}
    </div>
  );
}

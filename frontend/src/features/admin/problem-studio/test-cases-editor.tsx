"use client";

import { useTx } from "@/i18n/staff-phrases";
import { Plus, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import type { EditableTestCase } from "@/features/admin/problem-studio/types";

interface TestCasesEditorProps {
  testCases: EditableTestCase[];
  setTestCases: Dispatch<SetStateAction<EditableTestCase[]>>;
}

export function TestCasesEditor({
  testCases,
  setTestCases,
}: TestCasesEditorProps) {
  const tx = useTx();
  return (
    <div className="space-y-3 border-t border-slate-100 pt-4">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">{tx("Public & Hidden Test Cases (")}{testCases.length})
        </h3>
        <button
          type="button"
          onClick={() =>
            setTestCases((prev) => [
              ...prev,
              {
                ordinal: prev.length + 1,
                name: `Test #${prev.length + 1}`,
                input_data: "",
                expected_output: "",
                is_hidden: true,
              },
            ])
          }
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <Plus className="h-3 w-3" />
          <span>{tx("Add Test Case")}</span>
        </button>
      </div>

      <div className="space-y-3">
        {testCases.map((tc, index) => (
          <div
            key={index}
            className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={`problem-test-name-${index}`}
                className="sr-only"
              >{tx("Test case")}{" "}{index + 1}{" "}{tx("name")}</label>
              <input
                id={`problem-test-name-${index}`}
                name={`testCaseName_${index}`}
                aria-label={`Test case ${index + 1} name`}
                type="text"
                autoComplete="off"
                value={tc.name}
                onChange={(e) =>
                  setTestCases((prev) =>
                    prev.map((item, i) =>
                      i === index ? { ...item, name: e.target.value } : item,
                    ),
                  )
                }
                className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800"
              />
              <div className="flex items-center gap-3">
                <label
                  htmlFor={`problem-test-hidden-${index}`}
                  className="inline-flex items-center gap-1.5 text-slate-700"
                >
                  <input
                    id={`problem-test-hidden-${index}`}
                    name={`testCaseHidden_${index}`}
                    type="checkbox"
                    checked={tc.is_hidden}
                    onChange={(e) =>
                      setTestCases((prev) =>
                        prev.map((item, i) =>
                          i === index
                            ? { ...item, is_hidden: e.target.checked }
                            : item,
                        ),
                      )
                    }
                  />
                  <span>{tx("Hidden test")}</span>
                </label>
                {testCases.length > 2 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setTestCases((prev) =>
                        prev.filter((_, i) => i !== index),
                      )
                    }
                    aria-label={`Remove ${tc.name}`}
                    className="text-rose-600 hover:text-rose-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={`problem-test-stdin-${index}`}
                  className="block text-[11px] text-slate-500"
                >
                  stdin
                </label>
                <textarea
                  id={`problem-test-stdin-${index}`}
                  name={`testCaseStdin_${index}`}
                  rows={2}
                  value={tc.input_data}
                  onChange={(e) =>
                    setTestCases((prev) =>
                      prev.map((item, i) =>
                        i === index
                          ? { ...item, input_data: e.target.value }
                          : item,
                      ),
                    )
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white p-2 font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor={`problem-test-stdout-${index}`}
                  className="block text-[11px] text-slate-500"
                >
                  expected stdout
                </label>
                <textarea
                  id={`problem-test-stdout-${index}`}
                  name={`testCaseExpectedStdout_${index}`}
                  rows={2}
                  value={tc.expected_output}
                  onChange={(e) =>
                    setTestCases((prev) =>
                      prev.map((item, i) =>
                        i === index
                          ? { ...item, expected_output: e.target.value }
                          : item,
                      ),
                    )
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white p-2 font-mono"
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

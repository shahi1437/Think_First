import type { ProblemStatus } from "@/types/problems";

export interface EditableTestCase {
  ordinal: number;
  name: string;
  input_data: string;
  expected_output: string;
  is_hidden: boolean;
}

export interface EditableVariant {
  language_slug: string;
  starter_code: string;
  reference_solution: string;
  buggy_starter_code: string;
  debugging_prompt: string;
  expected_bug_summary: string;
  expected_failure_category: string;
}

export const SUPPORTED_LANGUAGE_SLUGS = [
  "python",
  "javascript",
  "c",
  "cpp",
  "java",
] as const;

export function createDefaultPythonVariant(): EditableVariant {
  return {
    language_slug: "python",
    starter_code: "n = int(input())\n# Write your solution\n",
    reference_solution: "n = int(input())\nprint(n * 2)\n",
    buggy_starter_code: "",
    debugging_prompt: "",
    expected_bug_summary: "",
    expected_failure_category: "",
  };
}

export const statusVariant: Record<
  ProblemStatus,
  "neutral" | "amber" | "indigo" | "teal" | "emerald"
> = {
  draft: "neutral",
  validated: "teal",
  in_review: "amber",
  approved: "indigo",
  published: "emerald",
  archived: "neutral",
};

export const defaultTestCases: EditableTestCase[] = [
  {
    ordinal: 1,
    name: "Sample public test",
    input_data: "5",
    expected_output: "10",
    is_hidden: false,
  },
  {
    ordinal: 2,
    name: "Hidden edge case",
    input_data: "-3",
    expected_output: "-6",
    is_hidden: true,
  },
];

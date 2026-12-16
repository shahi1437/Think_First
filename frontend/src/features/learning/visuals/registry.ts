import type { VisualSpec } from "@/features/learning/visuals/types";

/**
 * Authored teaching visual specs keyed by real repository `skill_slug`s.
 * Every visual is static declarative teaching data (zero code execution).
 * Unmapped skill slugs return `null` and fall back cleanly to text-only lessons.
 */

export const VISUAL_SPECS_BY_KIND: Record<VisualSpec["kind"], VisualSpec> = {
  variable_boxes: {
    kind: "variable_boxes",
    titleEn: "Memory Boxes: Assignment & Reassignment",
    titleBn: "মেমরি বক্স: ভেরিয়েবলে মান রাখা ও পরিবর্তন",
    steps: [
      {
        codeLine: "score = 10",
        boxes: [{ name: "score", value: "10", type: "int", changed: true }],
        captionEn: "Creates a labeled box named score and stores 10 inside it.",
        captionBn: "score নামে একটি বক্স তৈরি হয়ে তার ভেতর 10 জমা হলো।",
      },
      {
        codeLine: "bonus = 5",
        boxes: [
          { name: "score", value: "10", type: "int" },
          { name: "bonus", value: "5", type: "int", changed: true },
        ],
        captionEn: "A second box named bonus stores 5 independently.",
        captionBn: "bonus নামে আরেকটি বক্সে 5 রাখা হলো।",
      },
      {
        codeLine: "score = score + bonus",
        boxes: [
          { name: "score", value: "15", type: "int", changed: true },
          { name: "bonus", value: "5", type: "int" },
        ],
        captionEn: "Reassignment reads 10 + 5 and replaces score's old value with 15.",
        captionBn: "আগের 10 আর 5 যোগ করে score বক্সে নতুন মান 15 বসানো হলো।",
      },
    ],
  },

  loop_stepper: {
    kind: "loop_stepper",
    titleEn: "Loop Stepper: Watch Variables Change Each Iteration",
    titleBn: "লুপ স্টেপার: প্রতিটি ধাপে ভেরিয়েবল কীভাবে বদলায়",
    codeLines: [
      "total = 0",
      "for i in range(1, 4):",
      "    total = total + i",
      "print(total)",
    ],
    steps: [
      {
        activeLine: 0,
        iteration: 0,
        vars: [{ name: "total", value: "0" }],
        captionEn: "Initialize total to 0 before the loop begins.",
        captionBn: "লুপ শুরু হওয়ার আগে total-এর মান 0 রাখা হলো।",
      },
      {
        activeLine: 2,
        iteration: 1,
        vars: [
          { name: "i", value: "1" },
          { name: "total", value: "1" },
        ],
        captionEn: "Iteration 1: i = 1, so total becomes 0 + 1 = 1.",
        captionBn: "ধাপ ১: i = 1, তাই total হলো 0 + 1 = 1।",
      },
      {
        activeLine: 2,
        iteration: 2,
        vars: [
          { name: "i", value: "2" },
          { name: "total", value: "3" },
        ],
        captionEn: "Iteration 2: i = 2, so total becomes 1 + 2 = 3.",
        captionBn: "ধাপ ২: i = 2, তাই total হলো 1 + 2 = 3।",
      },
      {
        activeLine: 2,
        iteration: 3,
        vars: [
          { name: "i", value: "3" },
          { name: "total", value: "6" },
        ],
        captionEn: "Iteration 3: i = 3, so total becomes 3 + 3 = 6. range(1, 4) stops before 4.",
        captionBn: "ধাপ ৩: i = 3, তাই total হলো 3 + 3 = 6। range(1, 4) ৪-এর আগেই থেমে যায়।",
      },
      {
        activeLine: 3,
        iteration: 3,
        vars: [
          { name: "i", value: "3" },
          { name: "total", value: "6" },
        ],
        output: "6",
        captionEn: "Loop finishes and prints final total: 6.",
        captionBn: "লুপ শেষ হয়ে চূড়ান্ত ফলাফল 6 প্রিন্ট হলো।",
      },
    ],
  },

  condition_flow: {
    kind: "condition_flow",
    titleEn: "Condition Flow: Only One Branch Runs",
    titleBn: "কন্ডিশন ফ্লো: শর্ত অনুযায়ী একটি পথ বেছে নেওয়া",
    steps: [
      {
        condition: "score >= 40",
        inputValue: "score = 72",
        branchTaken: "checking",
        resultText: "Evaluating 72 >= 40 ...",
        captionEn: "Check the condition first using the current value of score.",
        captionBn: "প্রথমে score-এর মান বসিয়ে শর্তটি যাচাই করা হচ্ছে।",
      },
      {
        condition: "score >= 40",
        inputValue: "score = 72",
        branchTaken: "true",
        resultText: 'True -> runs if-branch ("Pass")',
        captionEn: "72 >= 40 is True, so the if-branch runs and else is skipped.",
        captionBn: "72 >= 40 সত্য, তাই if অংশ চলবে এবং else বাদ যাবে।",
      },
      {
        condition: "score >= 40",
        inputValue: "score = 28",
        branchTaken: "false",
        resultText: 'False -> runs else-branch ("Try Again")',
        captionEn: "With score = 28, 28 >= 40 is False, so execution takes the else-branch.",
        captionBn: "score = 28 হলে শর্ত মিথ্যা, তাই প্রোগ্রাম else পথে যাবে।",
      },
    ],
  },

  function_machine: {
    kind: "function_machine",
    titleEn: "Function Machine: Input -> Process -> Output",
    titleBn: "ফাংশন মেশিন: ইনপুট -> প্রক্রিয়া -> আউটপুট",
    steps: [
      {
        stage: "input",
        fnName: "double(n)",
        inputLabel: "n = 7",
        bodyText: "return n * 2",
        outputLabel: "?",
        captionEn: "Argument 7 enters the function parameter n.",
        captionBn: "ইনপুট 7 ফাংশনের প্যারামিটার n-এ প্রবেশ করল।",
      },
      {
        stage: "process",
        fnName: "double(n)",
        inputLabel: "n = 7",
        bodyText: "7 * 2 = 14",
        outputLabel: "...",
        captionEn: "The function body computes n * 2 cleanly inside its own scope.",
        captionBn: "ফাংশনের ভেতরে 7 * 2 হিসাব হয়ে 14 তৈরি হচ্ছে।",
      },
      {
        stage: "output",
        fnName: "double(n)",
        inputLabel: "n = 7",
        bodyText: "return 14",
        outputLabel: "14",
        captionEn: "return sends 14 back to the caller so it can be stored or printed.",
        captionBn: "return ফলাফল 14 ফেরত পাঠাল, যা প্রিন্ট বা সংরক্ষণ করা যাবে।",
      },
    ],
  },

  list_index_strip: {
    kind: "list_index_strip",
    titleEn: "List Index Strip: Zero-Based Indexing & Boundaries",
    titleBn: "লিস্ট ইনডেক্স স্ট্রিপ: ০ থেকে গণনা ও শেষ সীমা",
    steps: [
      {
        items: ["10", "20", "30", "40"],
        activeIndex: 0,
        expression: "nums[0] -> 10",
        captionEn: "Indexing starts at 0, so nums[0] points to the first cell (10).",
        captionBn: "ইনডেক্স ০ থেকে শুরু হয়, তাই nums[0] হলো প্রথম ঘর (10)।",
      },
      {
        items: ["10", "20", "30", "40"],
        activeIndex: 3,
        expression: "nums[len(nums) - 1] -> nums[3] -> 40",
        captionEn: "For 4 items, the last valid index is len(nums) - 1 = 3.",
        captionBn: "৪টি উপাদানের শেষ বৈধ ইনডেক্স হলো ৪ - ১ = ৩।",
      },
      {
        items: ["10", "20", "30", "40"],
        activeIndex: 4,
        isOutOfBounds: true,
        expression: "nums[4] -> IndexError!",
        captionEn: "Index 4 is one step past the end (classic off-by-one boundary bug!).",
        captionBn: "ইনডেক্স ৪ তালিকার বাইরে — এটিই পরিচিত off-by-one বাগ!",
      },
    ],
  },

  call_stack: {
    kind: "call_stack",
    titleEn: "Call Stack: Push on Call, Pop on Return",
    titleBn: "কল স্ট্যাক: কল হলে পুশ, রিটার্ন হলে পপ",
    steps: [
      {
        frames: [{ fn: "fact(3)", state: "active" }],
        captionEn: "fact(3) starts and waits for fact(2).",
        captionBn: "fact(3) শুরু হয়ে fact(2)-এর ফলাফলের জন্য অপেক্ষা করছে।",
      },
      {
        frames: [
          { fn: "fact(2)", state: "active" },
          { fn: "fact(3)", state: "waiting" },
        ],
        captionEn: "fact(2) is pushed onto the stack and calls fact(1).",
        captionBn: "স্ট্যাকের ওপরে fact(2) যুক্ত হলো এবং fact(1) কল করল।",
      },
      {
        frames: [
          { fn: "fact(1)", state: "returning", ret: "1" },
          { fn: "fact(2)", state: "waiting" },
          { fn: "fact(3)", state: "waiting" },
        ],
        captionEn: "Base case reached! fact(1) returns 1 and pops off the stack.",
        captionBn: "বেস কেস মিলে গেছে! fact(1) মান 1 রিটার্ন করে স্ট্যাক থেকে নেমে যাবে।",
      },
      {
        frames: [{ fn: "fact(3)", state: "returning", ret: "6" }],
        captionEn: "Each frame multiplies and pops until fact(3) returns 6.",
        captionBn: "প্রতিটি ফ্রেম গুণ করে রিটার্ন করলে শেষে fact(3) থেকে 6 পাওয়া যায়।",
      },
    ],
  },

  string_slicer: {
    kind: "string_slicer",
    titleEn: "String Slicer: Start Included, End Excluded",
    titleBn: "স্ট্রিং স্লাইসার: শুরু অন্তর্ভুক্ত, শেষ বাদ",
    steps: [
      {
        text: "PYTHON",
        start: 0,
        end: 3,
        expression: 'word[0:3] -> "PYT"',
        captionEn: "Indices 0, 1, 2 are included; stop index 3 is excluded.",
        captionBn: "ইনডেক্স 0, 1, 2 নেওয়া হয়; শেষ ইনডেক্স 3 বাদ পড়ে।",
      },
      {
        text: "PYTHON",
        start: 2,
        end: 6,
        expression: 'word[2:6] -> "THON"',
        captionEn: "Slicing from 2 to 6 grabs T, H, O, N cleanly.",
        captionBn: "2 থেকে 6 স্লাইস করলে T, H, O, N পাওয়া যায়।",
      },
    ],
  },

  data_type_cards: {
    kind: "data_type_cards",
    titleEn: "Core Data Types & Input Conversion",
    titleBn: "মূল ডেটা টাইপ ও ইনপুট রূপান্তর",
    steps: [
      {
        cards: [
          { label: "String (text)", example: '"42"', kind: "str", highlighted: true },
          { label: "Integer (whole)", example: "42", kind: "int" },
          { label: "Float (decimal)", example: "3.14", kind: "float" },
          { label: "Boolean (logic)", example: "True / False", kind: "bool" },
        ],
        captionEn: 'Text from input() always arrives as a string like "42".',
        captionBn: 'input() থেকে আসা ডেটা সবসময় স্ট্রিং হিসেবে আসে, যেমন "42"।',
      },
      {
        cards: [
          { label: "String (text)", example: '"42"', kind: "str" },
          { label: "Integer (whole)", example: "int('42') -> 42", kind: "int", highlighted: true },
          { label: "Float (decimal)", example: "3.14", kind: "float" },
          { label: "Boolean (logic)", example: "True / False", kind: "bool" },
        ],
        captionEn: "Convert with int() or Number() before doing math!",
        captionBn: "যোগ-বিয়োগ করার আগে int() বা Number() দিয়ে সংখ্যায় রূপান্তর করুন।",
      },
    ],
  },

  error_anatomy: {
    kind: "error_anatomy",
    titleEn: "Error Anatomy: Read an Error Message Line by Line",
    titleBn: "ত্রুটি বিশ্লেষণ: এরর মেসেজ লাইন ধরে পড়ার নিয়ম",
    steps: [
      {
        lines: [
          { text: 'File "main.py", line 4, in <module>', role: "file", active: true },
          { text: "    print(items[5])", role: "code" },
          { text: "IndexError: list index out of range", role: "error" },
        ],
        captionEn: "Step 1: Look at the line number (line 4) to find where the crash happened.",
        captionBn: "ধাপ ১: লাইন নম্বর (line 4) দেখে বুঝুন ঠিক কোন লাইনে সমস্যা হয়েছে।",
      },
      {
        lines: [
          { text: 'File "main.py", line 4, in <module>', role: "file" },
          { text: "    print(items[5])", role: "code", active: true },
          { text: "IndexError: list index out of range", role: "error" },
        ],
        captionEn: "Step 2: Inspect the exact expression on that line: items[5].",
        captionBn: "ধাপ ২: ওই লাইনের কোডটি দেখুন — এখানে items[5] অ্যাক্সেস করা হয়েছে।",
      },
      {
        lines: [
          { text: 'File "main.py", line 4, in <module>', role: "file" },
          { text: "    print(items[5])", role: "code" },
          { text: "IndexError: list index out of range", role: "error", active: true },
        ],
        captionEn: "Step 3: Read the error type & reason — index 5 is larger than the list length!",
        captionBn: "ধাপ ৩: এররের ধরন ও কারণ পড়ুন — ইনডেক্স ৫ তালিকার দৈর্ঘ্যের চেয়ে বড়!",
      },
    ],
  },
};

/**
 * Registry mapping real repository `skill_slug` values to visual explainers.
 * Unmapped skills cleanly return null so lessons without visuals render text only.
 */
const SKILL_SLUG_TO_VISUAL: Record<string, VisualSpec["kind"]> = {
  programming_basics: "data_type_cards",
  input_output: "data_type_cards",
  variables: "variable_boxes",
  conditions: "condition_flow",
  loops: "loop_stepper",
  lists: "list_index_strip",
  indexing: "list_index_strip",
  functions: "function_machine",
  debugging_basics: "error_anatomy",
  recursion: "call_stack",
  strings: "string_slicer",
};

export function getVisualForSkillSlug(
  skillSlug: string | null | undefined,
): VisualSpec | null {
  if (!skillSlug) return null;
  const kind = SKILL_SLUG_TO_VISUAL[skillSlug.trim().toLowerCase()];
  return kind ? VISUAL_SPECS_BY_KIND[kind] : null;
}

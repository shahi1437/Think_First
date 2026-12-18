export type VisualKind =
  | "variable_boxes"
  | "loop_stepper"
  | "condition_flow"
  | "function_machine"
  | "list_index_strip"
  | "call_stack"
  | "string_slicer"
  | "data_type_cards"
  | "error_anatomy";

export interface VisualStepBase {
  captionEn: string;
  captionBn: string;
}

export interface VariableBoxStep extends VisualStepBase {
  codeLine: string;
  boxes: Array<{ name: string; value: string; type: string; changed?: boolean }>;
}

export interface LoopStepperStep extends VisualStepBase {
  activeLine: number;
  iteration: number;
  vars: Array<{ name: string; value: string }>;
  output?: string;
}

export interface ConditionFlowStep extends VisualStepBase {
  condition: string;
  inputValue: string;
  branchTaken: "checking" | "true" | "false";
  resultText: string;
}

export interface FunctionMachineStep extends VisualStepBase {
  stage: "input" | "process" | "output";
  fnName: string;
  inputLabel: string;
  bodyText: string;
  outputLabel: string;
}

export interface ListIndexStep extends VisualStepBase {
  items: string[];
  activeIndex: number;
  isOutOfBounds?: boolean;
  expression: string;
}

export interface CallStackStep extends VisualStepBase {
  frames: Array<{ fn: string; state: "active" | "waiting" | "returning"; ret?: string }>;
}

export interface StringSlicerStep extends VisualStepBase {
  text: string;
  start: number;
  end: number;
  expression: string;
}

export interface DataTypeCardStep extends VisualStepBase {
  cards: Array<{ label: string; example: string; kind: string; highlighted?: boolean }>;
}

export interface ErrorAnatomyStep extends VisualStepBase {
  lines: Array<{ text: string; role: "file" | "code" | "error"; active?: boolean }>;
}

export type VisualSpec =
  | {
      kind: "variable_boxes";
      titleEn: string;
      titleBn: string;
      steps: VariableBoxStep[];
    }
  | {
      kind: "loop_stepper";
      titleEn: string;
      titleBn: string;
      codeLines: string[];
      steps: LoopStepperStep[];
    }
  | {
      kind: "condition_flow";
      titleEn: string;
      titleBn: string;
      steps: ConditionFlowStep[];
    }
  | {
      kind: "function_machine";
      titleEn: string;
      titleBn: string;
      steps: FunctionMachineStep[];
    }
  | {
      kind: "list_index_strip";
      titleEn: string;
      titleBn: string;
      steps: ListIndexStep[];
    }
  | {
      kind: "call_stack";
      titleEn: string;
      titleBn: string;
      steps: CallStackStep[];
    }
  | {
      kind: "string_slicer";
      titleEn: string;
      titleBn: string;
      steps: StringSlicerStep[];
    }
  | {
      kind: "data_type_cards";
      titleEn: string;
      titleBn: string;
      steps: DataTypeCardStep[];
    }
  | {
      kind: "error_anatomy";
      titleEn: string;
      titleBn: string;
      steps: ErrorAnatomyStep[];
    };

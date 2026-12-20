export type PlannerRisk = "read_only" | "reversible" | "sensitive" | "irreversible";
export interface ClarificationQuestion {
  id: string;
  question: string;
  reason: string;
  required: boolean;
}
export interface ProposedStep {
  id: string;
  title: string;
  description: string;
  risk: PlannerRisk;
  requiresApproval: boolean;
}
export interface PlannerDraft {
  summary: string;
  objective: string;
  assumptions: string[];
  questions: ClarificationQuestion[];
  steps: ProposedStep[];
  readyForApproval: boolean;
}
export interface PlannerInput {
  goal: string;
  context?: Record<string, unknown>;
}
export interface PlannerProvider {
  readonly providerId: string;
  draft(input: PlannerInput): Promise<unknown>;
  draftWithMetadata?(input: PlannerInput): Promise<{ output: unknown; providerId: string }>;
}
export class PlannerOutputError extends Error {
  constructor(message: string) { super(message); this.name = "PlannerOutputError"; }
}

const MAX_TEXT = 2000;
const ROOT_KEYS = ["summary", "objective", "assumptions", "questions", "steps", "readyForApproval"];
const QUESTION_KEYS = ["id", "question", "reason", "required"];
const STEP_KEYS = ["id", "title", "description", "risk", "requiresApproval"];
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/;

function record(value: unknown, field: string, allowedKeys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new PlannerOutputError(`Invalid planner object: ${field}`);
  }
  const result = value as Record<string, unknown>;
  for (const key of Object.keys(result)) {
    if (!allowedKeys.includes(key)) throw new PlannerOutputError(`Unknown planner field: ${field}.${key}`);
  }
  return result;
}
function text(value: unknown, field: string, max = MAX_TEXT): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) {
    throw new PlannerOutputError(`Invalid planner field: ${field}`);
  }
  return value.trim();
}
function identifier(value: unknown, field: string): string {
  const id = text(value, field, 80);
  if (!ID_PATTERN.test(id)) throw new PlannerOutputError(`Invalid planner identifier: ${field}`);
  return id;
}
function stringArray(value: unknown, field: string, maxItems = 12): string[] {
  if (!Array.isArray(value) || value.length > maxItems) throw new PlannerOutputError(`Invalid planner field: ${field}`);
  return value.map((item, index) => text(item, `${field}[${index}]`, 500));
}
function assertUniqueIds(ids: string[], field: string): void {
  if (new Set(ids).size !== ids.length) throw new PlannerOutputError(`Duplicate planner identifiers: ${field}`);
}

/** Accepts only small, JSON-safe context objects before they reach an external model. */
export function validatePlannerContext(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new PlannerOutputError("Planner context must be an object.");
  }
  const visit = (item: unknown, depth: number): unknown => {
    if (depth > 4) throw new PlannerOutputError("Planner context nesting is too deep.");
    if (item === null || typeof item === "boolean") return item;
    if (typeof item === "string") {
      if (item.length > 3000) throw new PlannerOutputError("Planner context string is too long.");
      return item;
    }
    if (typeof item === "number") {
      if (!Number.isFinite(item)) throw new PlannerOutputError("Planner context contains an invalid number.");
      return item;
    }
    if (Array.isArray(item)) {
      if (item.length > 20) throw new PlannerOutputError("Planner context array is too large.");
      return item.map(entry => visit(entry, depth + 1));
    }
    if (typeof item === "object") {
      const prototype = Object.getPrototypeOf(item);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new PlannerOutputError("Planner context contains an unsupported object.");
      }
      const entries = Object.entries(item as Record<string, unknown>);
      if (entries.length > 30) throw new PlannerOutputError("Planner context object has too many fields.");
      const clean: Record<string, unknown> = {};
      for (const [key, entry] of entries) {
        if (key === "__proto__" || key === "prototype" || key === "constructor") {
          throw new PlannerOutputError("Planner context contains a forbidden key.");
        }
        clean[key] = visit(entry, depth + 1);
      }
      return clean;
    }
    throw new PlannerOutputError("Planner context contains a non-JSON value.");
  };
  const clean = visit(value, 0) as Record<string, unknown>;
  if (new TextEncoder().encode(JSON.stringify(clean)).byteLength > 8192) {
    throw new PlannerOutputError("Planner context exceeds the 8 KB limit.");
  }
  return clean;
}

export function validatePlannerDraft(value: unknown): PlannerDraft {
  const raw = record(value, "draft", ROOT_KEYS);
  if (!Array.isArray(raw.questions) || raw.questions.length > 4) {
    throw new PlannerOutputError("Planner may ask at most four clarification questions.");
  }
  if (!Array.isArray(raw.steps) || raw.steps.length < 1 || raw.steps.length > 20) {
    throw new PlannerOutputError("Planner must return between one and twenty steps.");
  }
  const questions = raw.questions.map((item, index): ClarificationQuestion => {
    const field = `questions[${index}]`;
    const q = record(item, field, QUESTION_KEYS);
    if (typeof q.required !== "boolean") throw new PlannerOutputError("Question required flag must be boolean.");
    return {
      id: identifier(q.id, `${field}.id`),
      question: text(q.question, `${field}.question`, 500),
      reason: text(q.reason, `${field}.reason`, 500),
      required: q.required,
    };
  });
  const steps = raw.steps.map((item, index): ProposedStep => {
    const field = `steps[${index}]`;
    const s = record(item, field, STEP_KEYS);
    const risks: PlannerRisk[] = ["read_only", "reversible", "sensitive", "irreversible"];
    if (!risks.includes(s.risk as PlannerRisk) || typeof s.requiresApproval !== "boolean") {
      throw new PlannerOutputError("Invalid step risk or approval flag.");
    }
    if (s.risk === "read_only" && s.requiresApproval) {
      throw new PlannerOutputError("Read-only steps must not request execution approval.");
    }
    if (s.risk !== "read_only" && !s.requiresApproval) {
      throw new PlannerOutputError("Every state-changing step requires explicit approval.");
    }
    return {
      id: identifier(s.id, `${field}.id`),
      title: text(s.title, `${field}.title`, 160),
      description: text(s.description, `${field}.description`, 1000),
      risk: s.risk as PlannerRisk,
      requiresApproval: s.requiresApproval,
    };
  });
  assertUniqueIds(questions.map(q => q.id), "questions");
  assertUniqueIds(steps.map(s => s.id), "steps");
  if (typeof raw.readyForApproval !== "boolean") throw new PlannerOutputError("readyForApproval must be boolean.");
  if (raw.readyForApproval && questions.some(q => q.required)) {
    throw new PlannerOutputError("A plan with required unanswered questions cannot be approval-ready.");
  }
  return {
    summary: text(raw.summary, "summary", 1000),
    objective: text(raw.objective, "objective", 1000),
    assumptions: stringArray(raw.assumptions, "assumptions"),
    questions,
    steps,
    readyForApproval: raw.readyForApproval,
  };
}

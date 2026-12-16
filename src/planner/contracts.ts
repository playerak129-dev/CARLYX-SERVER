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
}
export class PlannerOutputError extends Error {
  constructor(message: string) { super(message); this.name = "PlannerOutputError"; }
}
const MAX_TEXT = 2000;
function text(value: unknown, field: string, max = MAX_TEXT): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) {
    throw new PlannerOutputError(`Invalid planner field: ${field}`);
  }
  return value.trim();
}
function stringArray(value: unknown, field: string, maxItems = 12): string[] {
  if (!Array.isArray(value) || value.length > maxItems) throw new PlannerOutputError(`Invalid planner field: ${field}`);
  return value.map((item, index) => text(item, `${field}[${index}]`, 500));
}
export function validatePlannerDraft(value: unknown): PlannerDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new PlannerOutputError("Planner output must be an object.");
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.questions) || raw.questions.length > 4) throw new PlannerOutputError("Planner may ask at most four clarification questions.");
  if (!Array.isArray(raw.steps) || raw.steps.length < 1 || raw.steps.length > 20) throw new PlannerOutputError("Planner must return between one and twenty steps.");
  const questions = raw.questions.map((item, index): ClarificationQuestion => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new PlannerOutputError("Invalid clarification question.");
    const q = item as Record<string, unknown>;
    if (typeof q.required !== "boolean") throw new PlannerOutputError("Question required flag must be boolean.");
    return { id: text(q.id, `questions[${index}].id`, 80), question: text(q.question, `questions[${index}].question`, 500), reason: text(q.reason, `questions[${index}].reason`, 500), required: q.required };
  });
  const steps = raw.steps.map((item, index): ProposedStep => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new PlannerOutputError("Invalid proposed step.");
    const s = item as Record<string, unknown>;
    const risks: PlannerRisk[] = ["read_only", "reversible", "sensitive", "irreversible"];
    if (!risks.includes(s.risk as PlannerRisk) || typeof s.requiresApproval !== "boolean") throw new PlannerOutputError("Invalid step risk or approval flag.");
    if ((s.risk === "sensitive" || s.risk === "irreversible") && !s.requiresApproval) throw new PlannerOutputError("Sensitive and irreversible steps always require approval.");
    return { id: text(s.id, `steps[${index}].id`, 80), title: text(s.title, `steps[${index}].title`, 160), description: text(s.description, `steps[${index}].description`, 1000), risk: s.risk as PlannerRisk, requiresApproval: s.requiresApproval };
  });
  if (typeof raw.readyForApproval !== "boolean") throw new PlannerOutputError("readyForApproval must be boolean.");
  if (raw.readyForApproval && questions.some(q => q.required)) throw new PlannerOutputError("A plan with required unanswered questions cannot be approval-ready.");
  return {
    summary: text(raw.summary, "summary", 1000),
    objective: text(raw.objective, "objective", 1000),
    assumptions: stringArray(raw.assumptions, "assumptions"),
    questions,
    steps,
    readyForApproval: raw.readyForApproval,
  };
}

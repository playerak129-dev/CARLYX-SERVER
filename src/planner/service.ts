import { validatePlannerContext, validatePlannerDraft, type PlannerDraft, type PlannerInput, type PlannerProvider } from "./contracts.js";
export class PlannerService {
  constructor(private readonly provider: PlannerProvider) {}
  async createDraft(input: PlannerInput): Promise<{ provider: string; draft: PlannerDraft }> {
    if (typeof input.goal !== "string" || input.goal.trim().length < 3 || input.goal.length > 10_000) {
      throw new Error("Goal must contain between 3 and 10000 characters.");
    }
    const context = validatePlannerContext(input.context);
    const raw = await this.provider.draft({ goal: input.goal.trim(), context });
    return { provider: this.provider.providerId, draft: validatePlannerDraft(raw) };
  }
}

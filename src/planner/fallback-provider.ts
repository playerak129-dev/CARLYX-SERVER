import type { PlannerInput, PlannerProvider } from "./contracts.js";

/** Tries configured providers in order. A provider failure never starts task execution. */
export class FallbackPlannerProvider implements PlannerProvider {
  readonly providerId: string;
  constructor(private readonly providers: PlannerProvider[]) {
    if (providers.length === 0) throw new Error("At least one planner provider is required.");
    this.providerId = providers.map(provider => provider.providerId).join(" -> ");
  }
  async draft(input: PlannerInput): Promise<unknown> {
    const failures: string[] = [];
    for (const provider of this.providers) {
      try {
        return await provider.draft(input);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown provider failure";
        failures.push(`${provider.providerId}: ${message}`);
      }
    }
    throw new Error(`All planner providers failed. ${failures.join(" | ")}`);
  }
}

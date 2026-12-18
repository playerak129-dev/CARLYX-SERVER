import type { PlannerInput, PlannerProvider } from "./contracts.js";

/** Tries configured providers in order. A provider failure never starts task execution. */
export class FallbackPlannerProvider implements PlannerProvider {
  private lastSuccessfulProviderId: string | null = null;
  get providerId(): string { return this.lastSuccessfulProviderId ?? "fallback-chain"; }
  constructor(private readonly providers: PlannerProvider[]) {
    if (providers.length === 0) throw new Error("At least one planner provider is required.");
  }
  async draft(input: PlannerInput): Promise<unknown> {
    const failures: string[] = [];
    for (const provider of this.providers) {
      try {
        const result = await provider.draft(input);
        this.lastSuccessfulProviderId = provider.providerId;
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown provider failure";
        failures.push(`${provider.providerId}: ${message}`);
      }
    }
    throw new Error(`All planner providers failed. ${failures.join(" | ")}`);
  }
}

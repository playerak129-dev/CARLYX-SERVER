import type { PlannerInput, PlannerProvider } from "./contracts.js";

/** Tries providers in order and validates each result before accepting it. */
export class FallbackPlannerProvider implements PlannerProvider {
  private lastSuccessfulProviderId: string | null = null;
  get providerId(): string { return this.lastSuccessfulProviderId ?? "fallback-chain"; }

  constructor(
    private readonly providers: PlannerProvider[],
    private readonly validate: (value: unknown) => unknown = value => value,
  ) {
    if (providers.length === 0) throw new Error("At least one planner provider is required.");
  }

  async draft(input: PlannerInput): Promise<unknown> {
    const failures: string[] = [];
    for (const provider of this.providers) {
      try {
        const raw = await provider.draft(input);
        const validated = this.validate(raw);
        this.lastSuccessfulProviderId = provider.providerId;
        return validated;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown provider failure";
        failures.push(`${provider.providerId}: ${message.slice(0, 240)}`);
      }
    }
    throw new Error(`All planner providers failed validation or request. ${failures.join(" | ")}`);
  }
}

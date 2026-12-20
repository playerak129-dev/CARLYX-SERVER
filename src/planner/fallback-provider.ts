import type { PlannerInput, PlannerProvider } from "./contracts.js";

/** Tries providers in order and returns attribution per request (no shared mutable provider state). */
export class FallbackPlannerProvider implements PlannerProvider {
  readonly providerId = "fallback-chain";

  constructor(
    private readonly providers: PlannerProvider[],
    private readonly validate: (value: unknown) => unknown = value => value,
  ) {
    if (providers.length === 0) throw new Error("At least one planner provider is required.");
  }

  async draft(input: PlannerInput): Promise<unknown> {
    const result = await this.draftWithMetadata(input);
    return result.output;
  }

  async draftWithMetadata(input: PlannerInput): Promise<{ output: unknown; providerId: string }> {
    const failures: string[] = [];
    for (const provider of this.providers) {
      try {
        const raw = await provider.draft(input);
        const validated = this.validate(raw);
        return { output: validated, providerId: provider.providerId };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown provider failure";
        failures.push(`${provider.providerId}: ${message.slice(0, 240)}`);
      }
    }
    throw new Error(`All planner providers failed validation or request. ${failures.join(" | ")}`);
  }
}

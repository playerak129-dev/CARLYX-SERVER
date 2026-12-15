import type { EnvironmentAdapter } from "./types.js";

export class AdapterRegistry {
  private readonly adapters = new Map<string, EnvironmentAdapter>();

  register(adapter: EnvironmentAdapter): void {
    if (this.adapters.has(adapter.providerId)) {
      throw new Error(`Adapter already registered: ${adapter.providerId}`);
    }
    this.adapters.set(adapter.providerId, adapter);
  }

  get(providerId: string): EnvironmentAdapter | undefined {
    return this.adapters.get(providerId);
  }

  list(): EnvironmentAdapter[] {
    return [...this.adapters.values()];
  }
}

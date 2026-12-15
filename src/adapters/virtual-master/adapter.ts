import type { AdapterStatus, ApprovedAction, EnvironmentAdapter } from "../types.js";

/**
 * Initial Virtual Master integration boundary.
 *
 * No public, verified control API or authenticated agent channel has been
 * configured yet. This adapter intentionally fails closed instead of
 * guessing undocumented intents, ADB access, or provider endpoints.
 */
export class VirtualMasterAdapter implements EnvironmentAdapter {
  readonly providerId = "virtual-master";
  readonly kind = "android_virtual" as const;

  async status(): Promise<AdapterStatus> {
    return {
      availability: "needs_agent",
      message: "Virtual Master is selected, but its control channel has not yet been verified or paired with a CARLYX Android agent.",
      checkedAt: new Date().toISOString()
    };
  }

  async execute(_action: ApprovedAction): Promise<{ accepted: boolean; reason: string }> {
    return {
      accepted: false,
      reason: "Execution is disabled until a verified, authenticated Virtual Master control channel and paired agent are available."
    };
  }
}

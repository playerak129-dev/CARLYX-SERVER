export type EnvironmentKind = "android_virtual" | "android_device" | "android_emulator" | "browser" | "linux" | "windows";

export type AdapterAvailability = "ready" | "needs_agent" | "not_configured" | "unavailable";

export interface EnvironmentDescriptor {
  id: string;
  kind: EnvironmentKind;
  label: string;
  provider: string;
}

export interface AdapterStatus {
  availability: AdapterAvailability;
  message: string;
  checkedAt: string;
}

export interface ApprovedAction {
  actionId: string;
  missionId: string;
  approvalId?: string;
  actionDigest: string;
  idempotencyKey: string;
  /** Opaque in-process capability issued by trusted Core orchestration. */
  authorizationProof: object;
  command: string;
  parameters: Record<string, unknown>;
}

export interface EnvironmentAdapter {
  readonly providerId: string;
  readonly kind: EnvironmentKind;
  status(): Promise<AdapterStatus>;
  execute(action: ApprovedAction): Promise<{ accepted: boolean; reason: string; evidence?: { kind: "url" | "sha256" | "text"; value: string } }>;
}

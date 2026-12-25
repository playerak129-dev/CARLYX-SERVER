/**
 * In-process capability proving that Core evaluated and authorized one exact action.
 *
 * JSON/model output cannot manufacture a valid capability: validity is tied to
 * object identity held in this module's WeakMap. Keep issuance inside trusted
 * Core orchestration; never expose it through an HTTP route or planner contract.
 */
export interface CoreAuthorizationBinding {
  missionId: string;
  actionId: string;
  actionDigest: string;
  idempotencyKey: string;
}

const issued = new WeakMap<object, Readonly<CoreAuthorizationBinding>>();

export function issueCoreAuthorizationProof(
  binding: CoreAuthorizationBinding,
): object {
  const proof = Object.freeze(Object.create(null)) as object;
  issued.set(proof, Object.freeze({ ...binding }));
  return proof;
}

export function isCoreAuthorizationProofValid(
  proof: unknown,
  expected: CoreAuthorizationBinding,
): proof is object {
  if ((typeof proof !== "object" && typeof proof !== "function") || proof === null) {
    return false;
  }
  const binding = issued.get(proof as object);
  return binding !== undefined &&
    binding.missionId === expected.missionId &&
    binding.actionId === expected.actionId &&
    binding.actionDigest === expected.actionDigest &&
    binding.idempotencyKey === expected.idempotencyKey;
}

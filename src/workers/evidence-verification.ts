import { createHash } from "node:crypto";
export interface EvidenceArtifact { digest: string; content: string; }
export type EvidenceVerification =
  | { valid: true; verifiedDigests: string[] }
  | { valid: false; reason: "invalid_expected_set" | "missing_artifact" | "duplicate_artifact" | "unexpected_artifact" | "invalid_content" | "digest_mismatch" | "evidence_too_large" };
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const MAX_ARTIFACTS = 12;
const MAX_ARTIFACT_BYTES = 64 * 1024;
const MAX_TOTAL_BYTES = 256 * 1024;
/** Hashes actual content from a trusted adapter; a claimed digest alone is never trusted. */
export function verifyEvidenceArtifacts(expectedDigests: readonly string[], artifacts: readonly EvidenceArtifact[]): EvidenceVerification {
  if (!Array.isArray(expectedDigests) || !Array.isArray(artifacts) || expectedDigests.length < 1 ||
      expectedDigests.length > MAX_ARTIFACTS || artifacts.length > MAX_ARTIFACTS ||
      expectedDigests.some((v) => typeof v !== "string" || !SHA256.test(v)) ||
      new Set(expectedDigests).size !== expectedDigests.length) return { valid: false, reason: "invalid_expected_set" };
  if (artifacts.length !== expectedDigests.length) return { valid: false, reason: artifacts.length < expectedDigests.length ? "missing_artifact" : "unexpected_artifact" };
  const expected = new Set(expectedDigests); const seen = new Set<string>(); let totalBytes = 0;
  for (const artifact of artifacts) {
    if (!artifact || typeof artifact.digest !== "string" || !SHA256.test(artifact.digest) || typeof artifact.content !== "string")
      return { valid: false, reason: "invalid_content" };
    if (seen.has(artifact.digest)) return { valid: false, reason: "duplicate_artifact" };
    seen.add(artifact.digest);
    if (!expected.has(artifact.digest)) return { valid: false, reason: "unexpected_artifact" };
    const bytes = Buffer.byteLength(artifact.content, "utf8"); totalBytes += bytes;
    if (bytes > MAX_ARTIFACT_BYTES || totalBytes > MAX_TOTAL_BYTES) return { valid: false, reason: "evidence_too_large" };
    const actual = "sha256:" + createHash("sha256").update(artifact.content, "utf8").digest("hex");
    if (actual !== artifact.digest) return { valid: false, reason: "digest_mismatch" };
  }
  return { valid: true, verifiedDigests: [...seen].sort() };
}

import assert from "node:assert/strict";
import test from "node:test";
import { prepareEvidenceBatch } from "./evidence-vault.js";
const ledgerKey = "a".repeat(64);
const actorId = "123e4567-e89b-42d3-a456-426614174000";
const capturedAt = "2026-12-18T12:00:00.000Z";
test("prepares bounded UTF-8 evidence and computes content digest", () => {
  const result = prepareEvidenceBatch(ledgerKey, actorId, [{ content: "preuve vérifiée", capturedAt, sourceUrl: "https://example.com/report" }]);
  assert.equal(result.valid, true);
  if (result.valid) {
    assert.equal(result.artifacts[0]?.byteLength, Buffer.byteLength("preuve vérifiée", "utf8"));
    assert.match(result.artifacts[0]?.digest ?? "", /^sha256:[a-f0-9]{64}$/);
    assert.equal(result.artifacts[0]?.sourceUrl, "https://example.com/report");
  }
});
test("rejects invalid identities, empty batches and duplicate content", () => {
  assert.deepEqual(prepareEvidenceBatch("bad", actorId, [{ content: "x", capturedAt }]), { valid: false, reason: "invalid_identity" });
  assert.deepEqual(prepareEvidenceBatch(ledgerKey, actorId, []), { valid: false, reason: "invalid_batch" });
  assert.deepEqual(prepareEvidenceBatch(ledgerKey, actorId, [{ content: "same", capturedAt }, { content: "same", capturedAt }]), { valid: false, reason: "invalid_batch" });
});
test("enforces per-artifact and total byte caps", () => {
  assert.deepEqual(prepareEvidenceBatch(ledgerKey, actorId, [{ content: "x".repeat(65 * 1024), capturedAt }]), { valid: false, reason: "artifact_too_large" });
  assert.deepEqual(prepareEvidenceBatch(ledgerKey, actorId, Array.from({ length: 5 }, (_, i) => ({ content: String(i) + "x".repeat(60 * 1024), capturedAt }))), { valid: false, reason: "batch_too_large" });
});
test("rejects unsafe source URLs, invalid timestamps and NUL content", () => {
  for (const sourceUrl of ["http://example.com", "https://user:pass@example.com", "https://example.com:444", "javascript:alert(1)"]) {
    assert.deepEqual(prepareEvidenceBatch(ledgerKey, actorId, [{ content: "x", capturedAt, sourceUrl }]), { valid: false, reason: "invalid_source_url" });
  }
  assert.deepEqual(prepareEvidenceBatch(ledgerKey, actorId, [{ content: "x", capturedAt: "bad" }]), { valid: false, reason: "invalid_timestamp" });
  assert.deepEqual(prepareEvidenceBatch(ledgerKey, actorId, [{ content: "x" + String.fromCharCode(0) + "y", capturedAt }]), { valid: false, reason: "invalid_content" });
});

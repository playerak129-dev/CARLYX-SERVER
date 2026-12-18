import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { verifyEvidenceArtifacts } from "./evidence-verification.js";
const artifact = (content: string) => ({ content, digest: "sha256:" + createHash("sha256").update(content).digest("hex") });
test("verifies actual evidence bytes against audited digest", () => { const item = artifact("reviewed worker evidence"); assert.deepEqual(verifyEvidenceArtifacts([item.digest], [item]), { valid: true, verifiedDigests: [item.digest] }); });
test("rejects claimed digest with altered content", () => { const item = artifact("original"); assert.deepEqual(verifyEvidenceArtifacts([item.digest], [{ ...item, content: "tampered" }]), { valid: false, reason: "digest_mismatch" }); });
test("rejects missing, duplicate, unexpected and malformed evidence", () => { const a = artifact("a"); const b = artifact("b"); assert.equal(verifyEvidenceArtifacts([a.digest,b.digest],[a]).valid,false); assert.equal(verifyEvidenceArtifacts([a.digest],[a,a]).valid,false); assert.equal(verifyEvidenceArtifacts([a.digest],[b]).valid,false); assert.equal(verifyEvidenceArtifacts(["sha256:bad"],[a]).valid,false); });
test("rejects oversized evidence", () => { const item = artifact("x".repeat(65 * 1024)); assert.deepEqual(verifyEvidenceArtifacts([item.digest],[item]), { valid:false, reason:"evidence_too_large" }); });

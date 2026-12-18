import { createHmac, timingSafeEqual } from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SIGNATURE = /^[a-f0-9]{64}$/;

export function isOperatorId(value: string | undefined): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function createOperatorSessionToken(
  operatorId: string,
  expiresAt: number,
  secret: string,
): string {
  if (!isOperatorId(operatorId) || !Number.isSafeInteger(expiresAt) ||
      expiresAt < 1 || secret.length < 24) {
    throw new Error("operator_session_configuration_invalid");
  }
  const expiry = String(expiresAt);
  const signature = createHmac("sha256", secret)
    .update(`carlyx-ui:${operatorId}:${expiry}`)
    .digest("hex");
  return `${operatorId}.${expiry}.${signature}`;
}

/**
 * Verifies an operator-bound session token. The operator ID is integrity-protected
 * by the HMAC and must still match the server's configured operator identity.
 */
export function verifyOperatorSessionToken(
  token: string | undefined,
  secret: string | undefined,
  nowSeconds = Math.floor(Date.now() / 1000),
  maxSessionSeconds = 8 * 60 * 60,
): string | null {
  if (!token || !secret || secret.length < 24 ||
      !Number.isSafeInteger(nowSeconds) || !Number.isSafeInteger(maxSessionSeconds) ||
      maxSessionSeconds < 1) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [operatorId, expiresAt, signature] = parts;
  if (!isOperatorId(operatorId) || !expiresAt || !/^[0-9]{10,12}$/.test(expiresAt) ||
      !signature || !SIGNATURE.test(signature)) return null;
  const expiry = Number(expiresAt);
  if (!Number.isSafeInteger(expiry) || String(expiry) !== expiresAt ||
      expiry <= nowSeconds || expiry > nowSeconds + maxSessionSeconds + 60) return null;
  const expected = Buffer.from(createHmac("sha256", secret)
    .update(`carlyx-ui:${operatorId}:${expiresAt}`).digest("hex"), "hex");
  const supplied = Buffer.from(signature, "hex");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied)
    ? operatorId : null;
}

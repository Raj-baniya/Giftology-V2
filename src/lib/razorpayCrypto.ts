const textEncoder = new TextEncoder();

/**
 * Safely converts an INR rupee amount (e.g. 499.99) to integer paise (49999)
 * without IEEE-754 floating-point drift (e.g. 19.99 * 100 = 1998.9999999999998).
 */
export function rupeesToPaise(amountInr: number): number {
  if (!Number.isFinite(amountInr) || amountInr < 0) {
    throw new Error('INR amount must be a finite non-negative number.');
  }
  return Math.round((amountInr + Number.EPSILON) * 100);
}

/**
 * Constant-time string comparison to mitigate timing side-channels.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = textEncoder.encode(a);
  const bBytes = textEncoder.encode(b);
  if (aBytes.length !== bBytes.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += (bytes[i] ?? 0).toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Computes Web Crypto HMAC-SHA256 hex signature (mirrors Edge Function razorpay.ts).
 */
export async function computeHmacSha256Hex(
  payload: string,
  secret: string,
): Promise<string> {
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const macBuffer = await globalThis.crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    textEncoder.encode(payload),
  );
  return toHex(macBuffer);
}

/**
 * Verifies an expected Razorpay HMAC-SHA256 hex signature in constant time.
 */
export async function verifyHmacSha256Hex(
  payload: string,
  secret: string,
  signature: string,
): Promise<boolean> {
  if (!payload || !secret || !signature) {
    return false;
  }
  const normalized = signature.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) {
    return false;
  }
  const computed = await computeHmacSha256Hex(payload, secret);
  return constantTimeEqual(computed, normalized);
}

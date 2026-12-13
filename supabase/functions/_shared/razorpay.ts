const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

export interface RazorpayOrderCreateParams {
  amountPaise: number;
  currency?: string;
  receipt: string;
  notes?: Record<string, string>;
}

export interface RazorpayOrderResponse {
  id: string;
  entity: 'order';
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string | null;
  status: 'created' | 'attempted' | 'paid';
  attempts: number;
  notes: Record<string, string>;
  created_at: number;
}

export interface RazorpayPaymentResponse {
  id: string;
  entity: 'payment';
  amount: number;
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  order_id: string | null;
  method: string | null;
  captured: boolean;
  email?: string;
  contact?: string;
  error_code?: string | null;
  error_description?: string | null;
  created_at: number;
}

const textEncoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Constant-time string comparison to prevent HMAC timing side-channel attacks.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = textEncoder.encode(a);
  const bBytes = textEncoder.encode(b);
  if (aBytes.length !== bBytes.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i]! ^ bBytes[i]!;
  }
  return diff === 0;
}

/**
 * Computes HMAC-SHA256 hex digest using Web Crypto API and verifies it in constant time.
 */
export async function verifyHmacSha256Hex(
  payload: string,
  secret: string,
  signature: string,
): Promise<boolean> {
  if (!payload || !secret || !signature) {
    return false;
  }

  const normalizedSig = signature.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalizedSig)) {
    return false;
  }

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  const macBuffer = await crypto.subtle.sign('HMAC', cryptoKey, textEncoder.encode(payload));
  const computedHex = toHex(macBuffer);

  return constantTimeEqual(computedHex, normalizedSig);
}

function getRazorpayCredentials(): { keyId: string; keySecret: string; authHeader: string } {
  const keyId = Deno.env.get('RAZORPAY_KEY_ID');
  const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET');

  if (!keyId || !keySecret) {
    throw new Error('Missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET in Edge Function secrets.');
  }

  return {
    keyId,
    keySecret,
    authHeader: `Basic ${btoa(`${keyId}:${keySecret}`)}`,
  };
}

/**
 * Creates an authoritative Razorpay Order via server-to-server Basic Auth API call.
 */
export async function createRazorpayApiOrder(
  params: RazorpayOrderCreateParams,
): Promise<RazorpayOrderResponse> {
  if (!Number.isInteger(params.amountPaise) || params.amountPaise < 100) {
    throw new Error('amountPaise must be an integer >= 100 (₹1.00).');
  }

  const { authHeader } = getRazorpayCredentials();
  const response = await fetch(`${RAZORPAY_API_BASE}/orders`, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: params.amountPaise,
      currency: params.currency ?? 'INR',
      receipt: params.receipt,
      notes: params.notes ?? {},
    }),
  });

  const bodyText = await response.text();
  if (!response.ok) {
    throw new Error(`Razorpay order creation failed (${response.status}): ${bodyText}`);
  }

  return JSON.parse(bodyText) as RazorpayOrderResponse;
}

/**
 * Performs an independent out-of-band GET lookup to Razorpay Payments API
 * to verify true payment status, amount, currency, and order linkage.
 */
export async function fetchRazorpayPayment(
  paymentId: string,
): Promise<RazorpayPaymentResponse> {
  const trimmedId = paymentId.trim();
  if (!trimmedId) {
    throw new Error('paymentId is required for Razorpay payment lookup.');
  }

  const { authHeader } = getRazorpayCredentials();
  const response = await fetch(
    `${RAZORPAY_API_BASE}/payments/${encodeURIComponent(trimmedId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: authHeader,
      },
    },
  );

  const bodyText = await response.text();
  if (!response.ok) {
    throw new Error(`Razorpay payment lookup failed (${response.status}): ${bodyText}`);
  }

  return JSON.parse(bodyText) as RazorpayPaymentResponse;
}

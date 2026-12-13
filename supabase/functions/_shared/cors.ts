export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-guest-token, x-razorpay-signature, x-razorpay-event-id, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

/**
 * Returns an immediate preflight response for CORS OPTIONS requests, or null otherwise.
 */
export function handleCors(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }
  return null;
}

/**
 * Serializes a JSON payload with standard CORS headers and Content-Type.
 */
export function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

/**
 * Returns a structured JSON error response with CORS headers.
 */
export function errorResponse(
  message: string,
  status = 400,
  details?: unknown,
): Response {
  const payload: Record<string, unknown> = { error: message };
  if (details !== undefined) {
    payload.details = details;
  }
  return jsonResponse(payload, status);
}

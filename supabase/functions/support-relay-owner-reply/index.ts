import { z } from 'npm:zod@3.24.2';
import { requireAdminStaff } from '../_shared/aiFinops.ts';
import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { relayOwnerSupportReply } from '../_shared/supportTelegramBridge.ts';

const RelayRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  conversation_id: z.string().uuid().optional(),
  mode: z.enum(['polish', 'preview', 'direct', 'send_draft', 'internal_note']),
  rawInstruction: z.string().trim().max(4000).optional(),
  text: z.string().trim().max(4000).optional(),
});

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  const auth = await requireAdminStaff(req, [
    'super_admin',
    'operations',
    'support',
  ]);
  if (!auth.ok) {
    return auth.response;
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return errorResponse('Invalid JSON payload.', 400);
  }

  const parsed = RelayRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return errorResponse(
      'Invalid relay payload.',
      400,
      parsed.error.flatten(),
    );
  }

  const conversationId =
    parsed.data.conversationId ?? parsed.data.conversation_id ?? '';
  if (!conversationId) {
    return errorResponse('conversationId is required.', 400);
  }
  const rawInstruction = (
    parsed.data.rawInstruction ??
    parsed.data.text ??
    ''
  ).trim();

  const result = await relayOwnerSupportReply({
    supabaseAdmin: auth.supabaseAdmin,
    actorId: auth.actorId,
    actorRole: auth.role,
    conversationId,
    mode: parsed.data.mode,
    rawInstruction,
  });

  if (!result.ok) {
    return errorResponse(
      result.error ?? 'Support relay failed.',
      result.statusCode,
    );
  }

  return jsonResponse({
    ok: true,
    mode: result.mode,
    conversation_id: result.conversation_id,
    dispatchedReply: result.dispatchedReply,
    draft: result.draft,
    draft_text: result.draft_text,
    instruction_id: result.instruction_id,
    message_id: result.message_id,
    status: result.status,
    sent_at: result.sent_at,
    ai_provider: result.ai_provider,
    usedLlm: result.usedLlm,
    messageRecord: result.messageRecord,
    conversation: result.conversation,
    offlineNotified: result.offlineNotified,
    whatsappSent: result.whatsappSent,
  });
});

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {
  answerTelegramCallbackQuery,
  consumeNonceCallbackData,
  escapeTelegramHtml,
  sendTelegramMessage,
} from './telegramApi.ts';
import type { AuthorizedTelegramOperator } from './telegramAuth.ts';
import {
  classifyTelegramIncomingPriority,
  type TelegramPriorityInput,
  type TelegramRouteKind,
} from './telegramSecurityRules.ts';

export {
  classifyTelegramIncomingPriority,
  type TelegramPriorityInput,
  type TelegramRouteKind,
};

export interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export interface TelegramChat {
  id: number;
  type: string;
}

export interface TelegramPhotoSize {
  file_id: string;
  file_unique_id: string;
  width: number;
  height: number;
  file_size?: number;
}

export interface TelegramDocument {
  file_id: string;
  file_unique_id: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

export interface TelegramReplyMessageRef {
  message_id: number;
  from?: TelegramUser;
  chat?: TelegramChat;
  text?: string;
  caption?: string;
}

export interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  date?: number;
  text?: string;
  caption?: string;
  media_group_id?: string;
  photo?: TelegramPhotoSize[];
  document?: TelegramDocument;
  reply_to_message?: TelegramReplyMessageRef;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

export interface TelegramRouterOperator extends AuthorizedTelegramOperator {
  telegramUserId: number;
  profileId: string;
  telegramUsername: string | null;
  fullName: string | null;
  chatId?: number;
}

export interface TelegramHandlerContext {
  supabaseAdmin: SupabaseClient;
  operator: TelegramRouterOperator;
  update: TelegramUpdate;
  message?: TelegramMessage;
  callbackQuery?: TelegramCallbackQuery;
  nonceAction?: string;
  noncePayload?: Record<string, unknown>;
  escalationConversationId?: string;
  escalationTicketCode?: string | null;
}

export interface TelegramRouteResult {
  route: TelegramRouteKind;
  handled: boolean;
  nonceValid?: boolean;
  nonceAction?: string | null;
}

const INTAKE_CALLBACK_PREFIX = 'intake_';
const AGENT_CALLBACK_PREFIXES = ['agent_', 'auto_', 'appr_', 'run_'] as const;

function buildRouterOperator(
  operator: AuthorizedTelegramOperator,
  chatId?: number,
): TelegramRouterOperator {
  return {
    ...operator,
    telegramUserId: operator.telegram_user_id,
    profileId: operator.profile_id,
    telegramUsername: operator.telegram_username,
    fullName: operator.full_name,
    ...(chatId !== undefined ? { chatId } : {}),
  };
}

function detectMessageHasMediaOrZip(message: TelegramMessage | undefined): boolean {
  if (!message) {
    return false;
  }
  if (Array.isArray(message.photo) && message.photo.length > 0) {
    return true;
  }
  if (message.document) {
    return true;
  }
  return false;
}

async function resolveEscalationTarget(
  supabaseAdmin: SupabaseClient,
  chatId: number | undefined,
  replyToMessageId: number | undefined,
): Promise<{ conversationId: string; ticketCode: string | null } | null> {
  if (replyToMessageId === undefined || !Number.isSafeInteger(replyToMessageId)) {
    return null;
  }

  const { data: directConv } = await supabaseAdmin
    .from('support_conversations')
    .select('id, ticket_code')
    .eq('telegram_message_id', replyToMessageId)
    .maybeSingle();

  if (directConv && typeof directConv.id === 'string') {
    return {
      conversationId: directConv.id,
      ticketCode:
        typeof directConv.ticket_code === 'string' ? directConv.ticket_code : null,
    };
  }

  if (chatId !== undefined && Number.isSafeInteger(chatId)) {
    const { data: threadRow } = await supabaseAdmin
      .from('telegram_escalation_threads')
      .select('conversation_id, support_conversations!inner(id, ticket_code)')
      .eq('telegram_chat_id', chatId)
      .eq('telegram_message_id', replyToMessageId)
      .maybeSingle();

    if (threadRow && typeof threadRow.conversation_id === 'string') {
      const convJoin = Array.isArray(threadRow.support_conversations)
        ? threadRow.support_conversations[0]
        : threadRow.support_conversations;
      return {
        conversationId: threadRow.conversation_id,
        ticketCode:
          convJoin && typeof (convJoin as { ticket_code?: unknown }).ticket_code === 'string'
            ? ((convJoin as { ticket_code: string }).ticket_code)
            : null,
      };
    }
  }

  return null;
}

/**
 * Phase 5E escalation reply hook: acknowledges receipt of the owner's reply
 * to a support escalation thread and notes Phase 5E relay wiring.
 */
export async function handleSupportEscalationReply(
  ctx: TelegramHandlerContext,
): Promise<boolean> {
  const chatId = ctx.message?.chat?.id ?? ctx.operator.chatId;
  if (chatId === undefined) {
    return false;
  }

  const ticketBadge = ctx.escalationTicketCode
    ? ` for ticket <code>${escapeTelegramHtml(ctx.escalationTicketCode)}</code>`
    : '';

  await sendTelegramMessage(
    chatId,
    `💬 <b>Support Escalation Reply Received</b>${ticketBadge}\n\nYour instruction has been captured. Phase 5E AI Support Concierge relay will polish and deliver this response to the customer.`,
    {
      parse_mode: 'HTML',
      ...(ctx.message?.message_id
        ? { reply_to_message_id: ctx.message.message_id }
        : {}),
    },
  );
  return true;
}

/**
 * Routes an authenticated Telegram update through the strict priority hierarchy,
 * validating single-use callback nonces before executing any mutation handler.
 */
export async function routeTelegramUpdate(
  supabaseAdmin: SupabaseClient,
  operator: AuthorizedTelegramOperator,
  update: TelegramUpdate,
): Promise<TelegramRouteResult> {
  const callbackQuery = update.callback_query;
  const message = update.message;
  const chatId = callbackQuery?.message?.chat?.id ?? message?.chat?.id;
  const routerOperator = buildRouterOperator(operator, chatId);

  if (callbackQuery) {
    const consumed = await consumeNonceCallbackData(
      supabaseAdmin,
      callbackQuery.data,
      operator.telegram_user_id,
    );

    if (!consumed.valid || !consumed.actionType) {
      await answerTelegramCallbackQuery(
        callbackQuery.id,
        'Action expired or already used.',
        true,
      );
      return {
        route: 'callback',
        handled: true,
        nonceValid: false,
        nonceAction: null,
      };
    }

    const ctx: TelegramHandlerContext = {
      supabaseAdmin,
      operator: routerOperator,
      update,
      ...(callbackQuery.message ? { message: callbackQuery.message } : {}),
      callbackQuery,
      nonceAction: consumed.actionType,
      noncePayload: consumed.payload,
    };

    if (consumed.actionType.startsWith(INTAKE_CALLBACK_PREFIX)) {
      const intakeMod = await import('./telegramIntakeHandler.ts');
      await intakeMod.handleTelegramIntakeCallback(ctx);
      return {
        route: 'callback',
        handled: true,
        nonceValid: true,
        nonceAction: consumed.actionType,
      };
    }

    if (
      AGENT_CALLBACK_PREFIXES.some((prefix) =>
        consumed.actionType!.startsWith(prefix),
      )
    ) {
      const agentMod = await import('./telegramAgentHandler.ts');
      await agentMod.handleTelegramAgentCallback(ctx);
      return {
        route: 'callback',
        handled: true,
        nonceValid: true,
        nonceAction: consumed.actionType,
      };
    }

    await answerTelegramCallbackQuery(
      callbackQuery.id,
      'Unsupported action type.',
      true,
    );
    return {
      route: 'callback',
      handled: false,
      nonceValid: true,
      nonceAction: consumed.actionType,
    };
  }

  if (!message) {
    return {
      route: 'natural_language_agent',
      handled: false,
    };
  }

  const text = (message.text ?? message.caption ?? '').trim();
  const escalationTarget = await resolveEscalationTarget(
    supabaseAdmin,
    message.chat?.id,
    message.reply_to_message?.message_id,
  );

  let hasActiveIntakeReply = false;
  let hasActiveAgentReply = false;

  if (!escalationTarget && !text.toLowerCase().startsWith('/cancel')) {
    const [{ data: activeIntake }, { data: activeAgentSession }] =
      await Promise.all([
        supabaseAdmin
          .from('product_intake_items')
          .select('id')
          .eq('telegram_user_id', operator.telegram_user_id)
          .not('awaiting_field', 'is', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabaseAdmin
          .from('telegram_agent_sessions')
          .select('id')
          .eq('telegram_user_id', operator.telegram_user_id)
          .eq('state', 'interviewing')
          .gt('expires_at', new Date().toISOString())
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

    hasActiveIntakeReply = Boolean(activeIntake?.id);
    hasActiveAgentReply = Boolean(activeAgentSession?.id);
  }

  const route = classifyTelegramIncomingPriority({
    hasCallbackQuery: false,
    isReplyToEscalation: Boolean(escalationTarget),
    hasActiveIntakeReply,
    hasActiveAgentReply,
    hasMediaOrZip: detectMessageHasMediaOrZip(message),
    text,
  });

  const ctx: TelegramHandlerContext = {
    supabaseAdmin,
    operator: routerOperator,
    update,
    message,
    noncePayload: {},
    ...(escalationTarget
      ? {
          escalationConversationId: escalationTarget.conversationId,
          escalationTicketCode: escalationTarget.ticketCode,
        }
      : {}),
  };

  switch (route) {
    case 'escalation_reply': {
      const handled = await handleSupportEscalationReply(ctx);
      return { route, handled };
    }
    case 'active_intake_reply': {
      const intakeMod = await import('./telegramIntakeHandler.ts');
      const handled = await intakeMod.handleTelegramActiveIntakeReply(ctx);
      return { route, handled: Boolean(handled) };
    }
    case 'active_agent_reply': {
      const agentMod = await import('./telegramAgentHandler.ts');
      const handled = await agentMod.handleTelegramActiveAgentReply(ctx);
      return { route, handled: Boolean(handled) };
    }
    case 'intake_media': {
      const intakeMod = await import('./telegramIntakeHandler.ts');
      const handled = await intakeMod.handleTelegramProductIntake(ctx);
      return { route, handled: Boolean(handled) };
    }
    case 'slash_command': {
      if (text.toLowerCase().startsWith('/cancel')) {
        await supabaseAdmin
          .from('product_intake_items')
          .update({ awaiting_field: null })
          .eq('telegram_user_id', operator.telegram_user_id)
          .not('awaiting_field', 'is', null);
      }
      const agentMod = await import('./telegramAgentHandler.ts');
      const handled = await agentMod.handleTelegramAgentCommand(ctx);
      return { route, handled: Boolean(handled) };
    }
    case 'natural_language_agent': {
      const agentMod = await import('./telegramAgentHandler.ts');
      const handled = await agentMod.handleTelegramAgentCommand(ctx);
      return { route, handled: Boolean(handled) };
    }
    default: {
      return { route, handled: false };
    }
  }
}

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {
  sanitizeTemplateParamsForRecipient,
  scrubMonetaryText,
  type WHATSAPP_TEMPLATES,
} from './logisticsRules.ts';

export interface SendBrandedWhatsAppMessageParams {
  supabaseAdmin: SupabaseClient;
  recipientPhone: string | null | undefined;
  userId?: string | null;
  templateName: WHATSAPP_TEMPLATES;
  params: Record<string, string | number | boolean | null | undefined>;
  isRecipientMessage: boolean;
  orderNumber?: string | null;
  fallbackTitle?: string | null;
  fallbackBody?: string | null;
  linkUrl?: string | null;
}

export interface SendBrandedWhatsAppMessageResult {
  ok: boolean;
  status:
    | 'sent'
    | 'queued_no_provider_key'
    | 'skipped_invalid_phone'
    | 'provider_error';
  providerMessageId: string | null;
  sanitizedParams: Record<string, string>;
  notificationLogged: boolean;
  error?: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TEMPLATE_DEFAULT_TITLES: Record<WHATSAPP_TEMPLATES, string> = {
  gift_order_confirmed: 'Gift Order Confirmed',
  gift_dispatched: 'Your Gift Is On The Way',
  gift_out_for_delivery: 'Out For Delivery Today',
  gift_delivered: 'Gift Delivered',
  gift_recipient_claimed: 'Gift Delivery Details Confirmed',
  support_reply_ready: 'Giftology Concierge Reply',
  ndr_action_required: 'Delivery Attempt Needs Attention',
};

function normalizeWhatsAppPhone(phone: string | null | undefined): string | null {
  if (typeof phone !== 'string') {
    return null;
  }
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return digits;
  }
  return null;
}

function sanitizeNotificationLink(
  linkUrl: string | null | undefined,
  isRecipientMessage: boolean,
): string | null {
  if (typeof linkUrl !== 'string') {
    return null;
  }
  const trimmed = linkUrl.trim();
  if (!trimmed) {
    return null;
  }
  if (isRecipientMessage && /invoice|price|amount|total|payment/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function buildDefaultBody(
  templateName: WHATSAPP_TEMPLATES,
  sanitizedParams: Record<string, string>,
  orderNumber?: string | null,
): string {
  const orderPrefix = orderNumber ? `Order ${orderNumber}: ` : '';
  const summaryParts = Object.entries(sanitizedParams)
    .map(([key, value]) => `${key.replace(/_/g, ' ')}: ${value}`)
    .join(' · ');

  if (summaryParts) {
    return `${orderPrefix}${summaryParts}`;
  }
  return `${orderPrefix}${TEMPLATE_DEFAULT_TITLES[templateName]}`;
}

/**
 * Dispatches a branded WhatsApp Cloud API template message with strict gift
 * price-privacy sanitization, degrading gracefully when provider secrets are
 * unset and logging to `public.notifications` whenever a valid `userId` is supplied.
 */
export async function sendBrandedWhatsAppMessage(
  input: SendBrandedWhatsAppMessageParams,
): Promise<SendBrandedWhatsAppMessageResult> {
  const sanitizedParams = sanitizeTemplateParamsForRecipient(input.params, {
    isRecipientMessage: input.isRecipientMessage,
  });

  const rawTitle =
    input.fallbackTitle?.trim() ||
    (input.orderNumber
      ? `${TEMPLATE_DEFAULT_TITLES[input.templateName]} · ${input.orderNumber}`
      : TEMPLATE_DEFAULT_TITLES[input.templateName]);

  const rawBody =
    input.fallbackBody?.trim() ||
    buildDefaultBody(input.templateName, sanitizedParams, input.orderNumber);

  const safeTitle = input.isRecipientMessage
    ? scrubMonetaryText(rawTitle) || TEMPLATE_DEFAULT_TITLES[input.templateName]
    : rawTitle;
  const safeBody = input.isRecipientMessage
    ? scrubMonetaryText(rawBody) || TEMPLATE_DEFAULT_TITLES[input.templateName]
    : rawBody;
  const safeLinkUrl = sanitizeNotificationLink(
    input.linkUrl,
    input.isRecipientMessage,
  );

  let notificationLogged = false;
  const trimmedUserId = typeof input.userId === 'string' ? input.userId.trim() : '';
  if (trimmedUserId && UUID_REGEX.test(trimmedUserId)) {
    const { error: notifError } = await input.supabaseAdmin
      .from('notifications')
      .insert({
        user_id: trimmedUserId,
        channel: 'whatsapp',
        title: safeTitle,
        body: safeBody,
        link_url: safeLinkUrl,
      });
    if (!notifError) {
      notificationLogged = true;
    }
  }

  const toPhone = normalizeWhatsAppPhone(input.recipientPhone);
  if (!toPhone) {
    return {
      ok: false,
      status: 'skipped_invalid_phone',
      providerMessageId: null,
      sanitizedParams,
      notificationLogged,
      error: 'Missing or invalid recipient phone number.',
    };
  }

  const waToken = (Deno.env.get('WHATSAPP_API_TOKEN') ?? '').trim();
  const waPhoneId = (Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') ?? '').trim();

  if (!waToken || !waPhoneId) {
    return {
      ok: true,
      status: 'queued_no_provider_key',
      providerMessageId: null,
      sanitizedParams,
      notificationLogged,
    };
  }

  const bodyParameters = Object.values(sanitizedParams).map((text) => ({
    type: 'text',
    text: text.slice(0, 1024),
  }));

  const components =
    bodyParameters.length > 0
      ? [{ type: 'body', parameters: bodyParameters }]
      : [];

  try {
    const response = await fetch(
      `https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${waToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: toPhone,
          type: 'template',
          template: {
            name: input.templateName,
            language: { code: 'en' },
            components,
          },
        }),
      },
    );

    const responseText = await response.text();
    if (!response.ok) {
      return {
        ok: false,
        status: 'provider_error',
        providerMessageId: null,
        sanitizedParams,
        notificationLogged,
        error: `WhatsApp API error (${response.status}): ${responseText.slice(0, 300)}`,
      };
    }

    let providerMessageId: string | null = null;
    try {
      const parsed = JSON.parse(responseText) as {
        messages?: Array<{ id?: string }>;
      };
      providerMessageId = parsed.messages?.[0]?.id ?? null;
    } catch {
      providerMessageId = null;
    }

    return {
      ok: true,
      status: 'sent',
      providerMessageId,
      sanitizedParams,
      notificationLogged,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'WhatsApp dispatch failed.';
    return {
      ok: false,
      status: 'provider_error',
      providerMessageId: null,
      sanitizedParams,
      notificationLogged,
      error: message,
    };
  }
}

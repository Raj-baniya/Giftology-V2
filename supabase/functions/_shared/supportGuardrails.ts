export type EscalationTripwireCategory =
  | 'discount'
  | 'waiver'
  | 'delivery_override'
  | 'refund_or_cancel'
  | 'bulk_or_custom'
  | 'complaint'
  | 'human_request';

export interface EscalationTripwireResult {
  escalate: boolean;
  reason: string | null;
  category: EscalationTripwireCategory | null;
}

export interface EscalationConversationContact {
  customer_phone?: string | null;
  customer_email?: string | null;
  context_product_id?: string | null;
  context_order_id?: string | null;
}

export interface EscalationDetailsCheckResult {
  missingContact: boolean;
  missingScope: boolean;
  promptText: string | null;
}

export interface FallbackPolishContext {
  customerName?: string | null;
  ticketCode?: string | null;
}

export const OFFLINE_THRESHOLD_MS = 2 * 60 * 1000;

const CUSTOMER_VISIBLE_SENDER_TYPES = new Set([
  'customer',
  'ai',
  'owner_direct',
  'system',
]);

const HUMAN_REQUEST_REGEX =
  /\b(talk to (?:a |the )?(?:human|owner|person|manager|agent|founder|someone)|speak (?:to|with) (?:a |the )?(?:human|owner|person|manager|agent|founder|someone)|connect (?:me )?(?:to|with) (?:a |the )?(?:human|owner|manager|agent)|real person|human support|human agent|call me back|owner directly)\b/i;

const COMPLAINT_REGEX =
  /\b(damaged|broken|defective|wrong item|missing item|missing piece|late delivery|delayed|not delivered|never arrived|worst|terrible|horrible|unacceptable|disappointed|spoiled|ruined|scam|fraud|pathetic|broken on arrival|cracked|melted)\b/i;

const REFUND_POLICY_QUESTION_REGEX =
  /\b(what is|tell me|explain|share|how does)\b.*\b(refund|cancellation|return)\s+policy\b/i;

const REFUND_CANCELLATION_REGEX =
  /\b(refund|cancel (?:my |the |this )?order|order cancellation|money back|return (?:my |the |this )?(?:order|item|gift)|chargeback|reverse (?:the )?payment|want my money)\b/i;

const BULK_CUSTOM_REGEX =
  /\b(bulk|bulk order|bulk pricing|corporate|corporate gift(?:ing|s)?|corporate order|logo|custom logo|company logo|branding on|engrav(?:e|ed|ing)|monogram|wholesale|moq|\b(?:1[5-9]|[2-9]\d|\d{3,})\s*(?:pcs|pieces|units|boxes|hampers|qty|quantity|gifts)\b|bespoke hamper|wedding favors|wedding return gifts|custom packaging)\b/i;

const DISCOUNT_POLICY_QUESTION_REGEX =
  /\b(how (?:do i|to) (?:apply|use|enter)|where (?:do i|to) enter)\b.*\b(coupon|promo)\b/i;

const DISCOUNT_NEGOTIATION_REGEX =
  /\b(discount|negotiate|bargain|less price|lower (?:the )?price|reduce (?:the )?price|best price|final price|extra off|\d+\s*%\s*off|special price|cheaper|price match|kitna kam|(?:give|offer)(?: me)? (?:a )?deal)\b/i;

const FREE_SHIPPING_QUESTION_REGEX =
  /\b(what is|minimum|threshold|above what)\b.*\bfree shipping\b/i;

const SHIPPING_WAIVER_REGEX =
  /\b(waive shipping|waive delivery|shipping waiver|delivery charge waiver|free shipping override|remove shipping fee|no delivery charge|make shipping free|free shipping please|free delivery please|waive the shipping)\b/i;

const OFF_POLICY_DELIVERY_REGEX =
  /\b(midnight delivery|deliver at (?:12|midnight|\d{1,2}\s*(?:am|pm))|deliver by tomorrow.*(?:urgent|guarantee)|urgent guarantee|guarantee(?:d)? delivery|by the \d{1,2}(?:st|nd|rd|th)\b|urgent within \d+ hours?|deliver in \d+ hours?|before \d+\s*(?:am|pm) today|custom delivery time|special delivery slot|deliver outside india|international shipping|earlier than cutoff|after cutoff|bypass cutoff)\b/i;

const SCOPE_HINT_REGEX =
  /(\b\d+\s*(?:pcs|pieces|units|boxes|hampers|qty|quantity|gifts)\b|(?:₹|rs\.?|inr)\s*\d+|#?GFT-\d+|\b(?:today|tomorrow|urgent|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week|this week|birthday|anniversary|wedding|corporate|diwali|hamper|mug|frame|bouquet|chocolate|candle|perfume|order|delivery|shipping|refund|cancel|damaged|broken)\b|\b\d{1,2}[\/-]\d{1,2}\b|\b\d{1,2}(?:st|nd|rd|th)\b)/i;

function hasNonEmptyText(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Deterministically inspects customer message text for owner-escalation tripwires.
 */
export function detectEscalationTripwire(
  message: string,
): EscalationTripwireResult {
  const trimmed = message.trim();
  if (!trimmed) {
    return { escalate: false, reason: null, category: null };
  }

  if (HUMAN_REQUEST_REGEX.test(trimmed)) {
    return {
      escalate: true,
      category: 'human_request',
      reason: 'Customer explicitly requested to speak with the owner or a human agent.',
    };
  }

  if (COMPLAINT_REGEX.test(trimmed)) {
    return {
      escalate: true,
      category: 'complaint',
      reason: 'Customer reported a damaged, missing, delayed, or unsatisfactory order issue.',
    };
  }

  if (
    REFUND_CANCELLATION_REGEX.test(trimmed) &&
    !REFUND_POLICY_QUESTION_REGEX.test(trimmed)
  ) {
    return {
      escalate: true,
      category: 'refund_or_cancel',
      reason: 'Customer requested a refund, return, or order cancellation.',
    };
  }

  if (BULK_CUSTOM_REGEX.test(trimmed)) {
    return {
      escalate: true,
      category: 'bulk_or_custom',
      reason: 'Customer inquired about bulk quantity, corporate branding, or bespoke customization.',
    };
  }

  if (
    DISCOUNT_NEGOTIATION_REGEX.test(trimmed) &&
    !DISCOUNT_POLICY_QUESTION_REGEX.test(trimmed)
  ) {
    return {
      escalate: true,
      category: 'discount',
      reason: 'Customer requested a price reduction, special rate, or discount negotiation.',
    };
  }

  if (
    SHIPPING_WAIVER_REGEX.test(trimmed) &&
    !FREE_SHIPPING_QUESTION_REGEX.test(trimmed)
  ) {
    return {
      escalate: true,
      category: 'waiver',
      reason: 'Customer requested a shipping or delivery fee waiver.',
    };
  }

  if (OFF_POLICY_DELIVERY_REGEX.test(trimmed)) {
    return {
      escalate: true,
      category: 'delivery_override',
      reason: 'Customer requested an off-policy delivery window, guaranteed urgent date, midnight slot, or international shipping.',
    };
  }

  return { escalate: false, reason: null, category: null };
}

/**
 * Verifies whether we have enough contact and scope information before escalating to the owner.
 */
export function checkMissingEscalationDetails(
  conversation: EscalationConversationContact,
  message: string,
): EscalationDetailsCheckResult {
  const missingContact =
    !hasNonEmptyText(conversation.customer_phone) &&
    !hasNonEmptyText(conversation.customer_email);

  const trimmedMsg = message.trim();
  const hasScope =
    Boolean(conversation.context_product_id) ||
    Boolean(conversation.context_order_id) ||
    SCOPE_HINT_REGEX.test(trimmedMsg) ||
    trimmedMsg.length >= 45;
  const missingScope = !hasScope;

  if (missingContact && missingScope) {
    return {
      missingContact: true,
      missingScope: true,
      promptText:
        'I would be happy to connect you directly with our gifting concierge owner! Before I send this over, could you share your phone number (or email) along with the product/order, quantity, and target delivery date?',
    };
  }

  if (missingContact) {
    return {
      missingContact: true,
      missingScope: false,
      promptText:
        'I would be glad to escalate this to our founder/concierge team right away! Could you please share your phone number or email address so we can notify you as soon as the owner replies?',
    };
  }

  if (missingScope) {
    return {
      missingContact: false,
      missingScope: true,
      promptText:
        'I have your contact details ready! Could you briefly share which gift, quantity, or order number this is for and your preferred delivery date so the owner can respond with exact details?',
    };
  }

  return {
    missingContact: false,
    missingScope: false,
    promptText: null,
  };
}

/**
 * Returns true strictly when the customer has been offline for > 2 minutes (120,000 ms).
 */
export function shouldSendOfflineNotification(
  lastSeenAtIso: string | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!lastSeenAtIso || typeof lastSeenAtIso !== 'string') {
    return true;
  }

  const lastSeenMs = Date.parse(lastSeenAtIso);
  if (Number.isNaN(lastSeenMs)) {
    return true;
  }

  const currentMs =
    typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();

  return currentMs - lastSeenMs > OFFLINE_THRESHOLD_MS;
}

/**
 * Builds the storefront deep link to resume a support ticket conversation.
 */
export function buildSupportDeepLink(
  siteUrl: string,
  ticketCode: string,
  guestToken: string,
): string {
  const cleanSiteUrl = siteUrl.trim().replace(/\/+$/, '');
  const cleanTicket = encodeURIComponent(ticketCode.trim());
  const cleanToken = encodeURIComponent(guestToken.trim());
  return `${cleanSiteUrl}/shop?supportTicket=${cleanTicket}&token=${cleanToken}`;
}

/**
 * Filters support messages to strictly customer-visible sender types and removes
 * `raw_owner_instruction` from every returned record.
 */
export function filterCustomerVisibleMessages<
  T extends { sender_type?: string | null; raw_owner_instruction?: unknown },
>(messages: T[]): Array<Omit<T, 'raw_owner_instruction'>> {
  const visible: Array<Omit<T, 'raw_owner_instruction'>> = [];

  for (const msg of messages) {
    if (
      typeof msg.sender_type !== 'string' ||
      !CUSTOMER_VISIBLE_SENDER_TYPES.has(msg.sender_type)
    ) {
      continue;
    }
    const clone = { ...msg };
    delete clone.raw_owner_instruction;
    visible.push(clone as Omit<T, 'raw_owner_instruction'>);
  }

  return visible;
}

/**
 * Deterministic Giftology brand-voice fallback polisher for casual owner shorthand
 * when `AI_LLM_API_KEY` is unconfigured or FinOps budget is exhausted.
 * Strictly preserves all numbers, prices, quantities, and timeframes.
 */
export function normalizePolishedFallback(
  instruction: string,
  context?: FallbackPolishContext,
): string {
  const trimmed = instruction.trim();
  const cleanName = context?.customerName?.trim();
  const greeting = cleanName ? `Hi ${cleanName},` : 'Hello,';

  if (!trimmed) {
    return `${greeting} thank you for reaching out to Giftology! Our team is reviewing your request and will share an update shortly.`;
  }

  let body = trimmed
    .replace(
      /^(?:please\s+)?(?:tell\s+(?:him|her|them|the\s+customer)\s*(?:that)?|reply\s*(?:saying|that)?|say\s*(?:that)?|inform\s+(?:him|her|them|the\s+customer)\s*(?:that)?|let\s+(?:him|her|them)\s+know\s*(?:that)?)\s*[:,-]?\s*/i,
      '',
    )
    .trim();

  if (!body) {
    body = trimmed;
  }

  body = body
    .replace(/(?<![₹\w])(\d+(?:\.\d+)?)\s*\/\s*(?:piece|pc|unit)\b/gi, '₹$1 per piece')
    .replace(/\bqty\b/gi, 'units')
    .replace(/\bpls\b/gi, 'please')
    .replace(/\bapprox\b/gi, 'approximately');

  body = body.charAt(0).toUpperCase() + body.slice(1);
  if (!/[.!?]$/.test(body)) {
    body = `${body}.`;
  }

  const ticketNote = context?.ticketCode?.trim()
    ? ` (Ref: #${context.ticketCode.trim()})`
    : '';

  return `${greeting} thank you for your patience! ${body} Please let us know if you would like us to confirm this for you or customize anything further.${ticketNote}`;
}

export const buildFallbackPolishedReply = normalizePolishedFallback;

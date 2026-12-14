import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquareHeart,
  PhoneCall,
  Send,
  Sparkles,
  Tag,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '@/app/providers';
import { SupportProductCard } from '@/features/support/components/SupportProductCard';
import {
  extractProductCardsFromMetadata,
  filterCustomerSafeMessages,
  isCustomerVisibleSenderType,
  parseSupportMessageContent,
  type SupportProductCardPayload,
} from '@/features/support/lib/supportMessageParser';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import { useVisualViewport } from '@/lib/useVisualViewport';
import {
  SupportRateLimitError,
  fetchCustomerConversation,
  getOrCreateSupportGuestToken,
  sendCustomerSupportMessage,
  subscribeToCustomerSupportMessages,
  touchSupportLastSeen,
  type CustomerSupportConversation,
  type CustomerSupportMessage,
  type SupportChatContextInput,
  type SupportConversationStatus,
} from '@/services/supportService';

export interface SupportDrawerContext extends SupportChatContextInput {
  ticketCode?: string;
  token?: string;
}

export interface SupportDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  context: SupportDrawerContext | null;
}

const QUICK_START_CHIPS = [
  'Track my order',
  'Custom / Bulk enquiry',
  'Delivery & personalization help',
  'Talk to the owner',
] as const;

const DISMISS_THRESHOLD_PX = 90;
const PRESENCE_HEARTBEAT_MS = 20_000;

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(max-width: 767px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mediaQuery = window.matchMedia('(max-width: 767px)');
    const handleChange = () => {
      setIsMobile(mediaQuery.matches);
    };
    handleChange();
    mediaQuery.addEventListener('change', handleChange);
    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, []);

  return isMobile;
}

function formatMessageTime(isoDate: string): string {
  try {
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) {
      return '';
    }
    return parsed.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function mergeUniqueMessages(
  existing: CustomerSupportMessage[],
  incoming: CustomerSupportMessage[],
): CustomerSupportMessage[] {
  const safeIncoming = filterCustomerSafeMessages(incoming);
  const next = [...existing];

  for (const item of safeIncoming) {
    if (!isCustomerVisibleSenderType(item.sender_type)) {
      continue;
    }
    if (next.some((m) => m.id === item.id)) {
      continue;
    }

    if (item.sender_type === 'customer') {
      const optimisticIdx = next.findIndex(
        (m) =>
          m.id.startsWith('optimistic_') &&
          m.sender_type === 'customer' &&
          m.content.trim() === item.content.trim(),
      );
      if (optimisticIdx !== -1) {
        next[optimisticIdx] = item;
        continue;
      }
    }

    next.push(item);
  }

  return next;
}

function renderStatusBadge(conversation: CustomerSupportConversation | null) {
  if (!conversation) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#645F5A]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#214E3E]" aria-hidden="true" />
        <span>AI &amp; Studio Concierge</span>
      </span>
    );
  }

  if (conversation.status === 'awaiting_owner') {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-[#E7C8BE] bg-[#F8ECE8] px-2 py-0.5 text-[11px] font-medium text-[#B45B3E] tabular-nums">
        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>#{conversation.ticket_code} · Forwarded to our team</span>
      </span>
    );
  }

  if (conversation.status === 'owner_replied') {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-[#C4D7CE] bg-[#EBF2EF] px-2 py-0.5 text-[11px] font-medium text-[#214E3E]">
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Studio replied</span>
        {conversation.ticket_code && (
          <span className="tabular-nums opacity-80">
            · #{conversation.ticket_code}
          </span>
        )}
      </span>
    );
  }

  if (conversation.status === 'resolved') {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-[#E8E2D9] bg-[#F2ECE4] px-2 py-0.5 text-[11px] font-medium text-[#645F5A] tabular-nums">
        <CheckCircle2 className="h-3 w-3 shrink-0 text-[#214E3E]" aria-hidden="true" />
        <span>#{conversation.ticket_code} · Resolved</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-sm border border-[#E8E2D9] bg-[#F2ECE4] px-2 py-0.5 text-[11px] font-medium text-[#645F5A] tabular-nums">
      <Tag className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>#{conversation.ticket_code}</span>
    </span>
  );
}

export function SupportDrawer({
  isOpen,
  onClose,
  context,
}: SupportDrawerProps) {
  const titleId = useId();
  const location = useLocation();
  const { user, fullName } = useAuth();
  const isMobile = useIsMobileViewport();
  const { keyboardOffset } = useVisualViewport();

  useBodyScrollLock(isOpen && isMobile);

  const [conversation, setConversation] =
    useState<CustomerSupportConversation | null>(null);
  const [messages, setMessages] = useState<CustomerSupportMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [rateLimitBanner, setRateLimitBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Optional inline contact mini-capture state
  const [showContactCapture, setShowContactCapture] = useState(false);
  const [contactDismissed, setContactDismissed] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const pendingEscalationMessageRef = useRef<string | null>(null);

  // Mobile swipe-down dismissal state
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const touchStartYRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const activeConversationIdRef = useRef<string | null>(null);

  const guestToken = useMemo(
    () => getOrCreateSupportGuestToken(context?.token),
    [context?.token],
  );

  // Sync auth / conversation contact fields as initial defaults
  useEffect(() => {
    const authPhone =
      typeof user?.phone === 'string' && user.phone.trim().length > 0
        ? user.phone.trim()
        : '';
    const authEmail =
      typeof user?.email === 'string' && user.email.trim().length > 0
        ? user.email.trim()
        : '';
    const authName = typeof fullName === 'string' ? fullName.trim() : '';

    if (authName && !contactName) setContactName(authName);
    if (authPhone && !contactPhone) setContactPhone(authPhone);
    if (authEmail && !contactEmail) setContactEmail(authEmail);
  }, [user?.phone, user?.email, fullName, contactName, contactPhone, contactEmail]);

  useEffect(() => {
    activeConversationIdRef.current = conversation?.id ?? null;
  }, [conversation?.id]);

  // Escape key closes drawer
  useEffect(() => {
    if (!isOpen) {
      setDragOffset(0);
      setIsDragging(false);
      touchStartYRef.current = null;
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  // Load existing conversation when opened
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let isCancelled = false;

    async function loadThread() {
      setIsLoadingThread(true);
      try {
        const result = await fetchCustomerConversation({
          conversationId: context?.ticketCode
            ? null
            : activeConversationIdRef.current,
          ticketCode: context?.ticketCode ?? null,
          guestToken,
        });
        if (isCancelled) return;
        if (result.conversation) {
          const isSameThread =
            activeConversationIdRef.current === result.conversation.id;
          setConversation(result.conversation);
          if (result.conversation.customer_name) {
            setContactName((prev) => prev || result.conversation?.customer_name || '');
          }
          if (result.conversation.customer_phone) {
            setContactPhone((prev) => prev || result.conversation?.customer_phone || '');
          }
          if (result.conversation.customer_email) {
            setContactEmail((prev) => prev || result.conversation?.customer_email || '');
          }
          if (isSameThread) {
            if (result.messages.length > 0) {
              setMessages((prev) => mergeUniqueMessages(prev, result.messages));
            }
          } else {
            setMessages(mergeUniqueMessages([], result.messages));
          }
        } else if (result.messages.length > 0) {
          setMessages((prev) => mergeUniqueMessages(prev, result.messages));
        }
      } finally {
        if (!isCancelled) {
          setIsLoadingThread(false);
        }
      }
    }

    void loadThread();

    return () => {
      isCancelled = true;
    };
  }, [isOpen, guestToken, context?.ticketCode]);

  // Realtime subscription + presence heartbeat while open with active conversation
  useEffect(() => {
    const conversationId = conversation?.id;
    if (!isOpen || !conversationId) {
      return;
    }

    void touchSupportLastSeen(conversationId, guestToken);

    const heartbeatTimer = window.setInterval(() => {
      void touchSupportLastSeen(conversationId, guestToken);
    }, PRESENCE_HEARTBEAT_MS);

    const unsubscribe = subscribeToCustomerSupportMessages(
      conversationId,
      guestToken,
      (incomingMsg) => {
        setMessages((prev) => mergeUniqueMessages(prev, [incomingMsg]));
      },
      (nextStatus: SupportConversationStatus) => {
        setConversation((prev) => (prev ? { ...prev, status: nextStatus } : prev));
      },
    );

    return () => {
      window.clearInterval(heartbeatTimer);
      unsubscribe();
    };
  }, [isOpen, conversation?.id, guestToken]);

  // Auto-scroll to latest message
  useEffect(() => {
    if (!isOpen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [isOpen, messages.length, isSending, showContactCapture]);

  const resolvedContactName = contactName.trim() || fullName?.trim() || null;
  const resolvedContactPhone =
    contactPhone.trim() ||
    (typeof user?.phone === 'string' && user.phone.trim() ? user.phone.trim() : null);
  const resolvedContactEmail = contactEmail.trim() || user?.email?.trim() || null;
  const hasContactChannel = Boolean(resolvedContactPhone || resolvedContactEmail);

  const handleSendMessage = useCallback(
    async (
      rawText: string,
      contactOverrides?: {
        customerName?: string | null;
        customerPhone?: string | null;
        customerEmail?: string | null;
        requestHuman?: boolean;
      },
    ) => {
      const trimmed = rawText.trim();
      if (!trimmed || isSending) {
        return;
      }

      setErrorBanner(null);
      setRateLimitBanner(null);
      setIsSending(true);

      const optimisticId = `optimistic_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const optimisticMsg: CustomerSupportMessage = {
        id: optimisticId,
        conversation_id: conversation?.id ?? 'pending',
        sender_type: 'customer',
        content: trimmed,
        metadata: {},
        created_at: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, optimisticMsg]);
      if (rawText === draft) {
        setDraft('');
      }

      const contextPayload: SupportChatContextInput = {
        productId: context?.productId,
        productTitle: context?.productTitle,
        variantLabel: context?.variantLabel,
        orderId: context?.orderId,
        orderNumber: context?.orderNumber,
        pageUrl: context?.pageUrl ?? `${location.pathname}${location.search}`,
      };

      try {
        const result = await sendCustomerSupportMessage({
          conversationId: conversation?.id ?? null,
          guestToken,
          message: trimmed,
          customerName: contactOverrides?.customerName ?? resolvedContactName,
          customerPhone: contactOverrides?.customerPhone ?? resolvedContactPhone,
          customerEmail: contactOverrides?.customerEmail ?? resolvedContactEmail,
          requestHuman:
            contactOverrides?.requestHuman ??
            trimmed.toLowerCase() === 'talk to the owner',
          context: contextPayload,
        });

        setIsSending(false);
        setConversation(result.conversation);

        const incomingBatch: CustomerSupportMessage[] = [];
        if (result.customerMessage) incomingBatch.push(result.customerMessage);
        if (result.replyMessage) incomingBatch.push(result.replyMessage);

        if (incomingBatch.length > 0) {
          setMessages((prev) => mergeUniqueMessages(prev, incomingBatch));
        }

        const needsDetails =
          result.replyMessage?.metadata?.needs_escalation_details === true;
        if (needsDetails && !contactDismissed) {
          pendingEscalationMessageRef.current = trimmed;
          setShowContactCapture(true);
        } else {
          pendingEscalationMessageRef.current = null;
        }
      } catch (err) {
        setIsSending(false);
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));

        if (err instanceof SupportRateLimitError) {
          setRateLimitBanner(err.message);
        } else {
          setErrorBanner(
            err instanceof Error
              ? err.message
              : 'Could not send your message right now. Please try again.',
          );
          setDraft((prev) => (prev.trim().length === 0 ? trimmed : prev));
        }
      }
    },
    [
      isSending,
      conversation?.id,
      draft,
      context?.productId,
      context?.productTitle,
      context?.variantLabel,
      context?.orderId,
      context?.orderNumber,
      context?.pageUrl,
      location.pathname,
      location.search,
      guestToken,
      resolvedContactName,
      resolvedContactPhone,
      resolvedContactEmail,
      contactDismissed,
    ],
  );

  const handleContactCaptureSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanPhone = contactPhone.trim();
    const cleanEmail = contactEmail.trim();
    const cleanName = contactName.trim();

    if (!cleanPhone && !cleanEmail) {
      setErrorBanner('Please enter a phone number or email so our team can reach you.');
      return;
    }

    setShowContactCapture(false);
    setContactDismissed(true);

    const followUpMessage =
      pendingEscalationMessageRef.current ??
      `Please connect me with the studio team (${cleanPhone || cleanEmail}).`;
    const shouldForceHuman =
      followUpMessage.toLowerCase() === 'talk to the owner' ||
      pendingEscalationMessageRef.current !== null;
    pendingEscalationMessageRef.current = null;

    await handleSendMessage(followUpMessage, {
      customerName: cleanName || resolvedContactName,
      customerPhone: cleanPhone || null,
      customerEmail: cleanEmail || null,
      requestHuman: shouldForceHuman,
    });
  };

  const handleTextareaKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSendMessage(draft);
    }
  };

  const handleTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (!isMobile) return;
    const firstTouch = event.touches[0];
    if (!firstTouch) return;
    touchStartYRef.current = firstTouch.clientY;
    setIsDragging(true);
  };

  const handleTouchMove = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (!isMobile || touchStartYRef.current === null) return;
    const firstTouch = event.touches[0];
    if (!firstTouch) return;
    const delta = firstTouch.clientY - touchStartYRef.current;
    setDragOffset(Math.max(0, delta));
  };

  const handleTouchEnd = () => {
    if (!isMobile) return;
    setIsDragging(false);
    touchStartYRef.current = null;
    if (dragOffset >= DISMISS_THRESHOLD_PX) {
      setDragOffset(0);
      onClose();
    } else {
      setDragOffset(0);
    }
  };

  if (typeof document === 'undefined' || !isOpen) {
    return null;
  }

  const contextLabel = context?.productTitle
    ? `Asking about ${context.productTitle}`
    : context?.orderNumber
      ? `Order #${context.orderNumber}`
      : context?.orderId
        ? 'Order inquiry attached'
        : null;

  const composerBottomStyle =
    isMobile && keyboardOffset > 0
      ? { paddingBottom: `${keyboardOffset + 12}px` }
      : undefined;

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-50">
      {/* Mobile backdrop */}
      {isMobile && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="pointer-events-auto fixed inset-0 bg-[#191817]/40 backdrop-blur-[1px] transition-opacity duration-300 ease-editorial md:hidden"
        />
      )}

      <section
        role="dialog"
        aria-modal={isMobile ? 'true' : undefined}
        aria-labelledby={titleId}
        style={
          isMobile
            ? {
                transform: `translateY(${dragOffset}px)`,
                transition: isDragging ? 'none' : undefined,
              }
            : undefined
        }
        className={[
          'pointer-events-auto fixed inset-0 z-50 flex h-dvh-safe w-full flex-col overflow-hidden rounded-t-2xl bg-[#FAF8F5] text-[#191817]',
          'transition-transform duration-300 ease-editorial',
          'md:inset-auto md:bottom-6 md:right-6 md:h-[600px] md:max-h-[600px] md:w-[380px] md:rounded-2xl md:border md:border-[#E8E2D9] md:shadow-[0_12px_32px_rgba(0,0,0,0.12)]',
        ].join(' ')}
      >
        {/* Header + Mobile Swipe-Down Handle */}
        <header className="safe-top shrink-0 border-b border-[#E8E2D9] bg-[#FFFFFF] md:pt-0">
          <div
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            className="flex touch-none flex-col items-center pb-1 pt-2 md:hidden"
          >
            <span aria-hidden="true" className="h-1 w-10 rounded-full bg-[#E8E2D9]" />
          </div>

          <div className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F8ECE8] text-[#B45B3E]">
                  <MessageSquareHeart className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2
                  id={titleId}
                  className="truncate font-serif text-base font-medium tracking-tight text-[#191817]"
                >
                  Giftology Concierge
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pl-9">
                {renderStatusBadge(conversation)}
              </div>
            </div>

            <div className="flex items-center gap-1">
              {!hasContactChannel && !showContactCapture && (
                <button
                  type="button"
                  onClick={() => setShowContactCapture(true)}
                  aria-label="Share contact details"
                  title="Share phone or email"
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[#645F5A] transition-colors duration-150 ease-editorial hover:bg-[#F2ECE4] hover:text-[#191817] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45B3E]"
                >
                  <PhoneCall className="h-4 w-4" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label="Close concierge"
                className="-mr-1.5 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[#645F5A] transition-colors duration-150 ease-editorial hover:bg-[#F2ECE4] hover:text-[#191817] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45B3E]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Attached Context Pill */}
          {contextLabel && (
            <div className="border-t border-[#E8E2D9] bg-[#F2ECE4]/75 px-4 py-2 sm:px-5">
              <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#E8E2D9] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#191817]">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#B45B3E]" aria-hidden="true" />
                <span className="truncate">
                  {contextLabel}
                  {context?.variantLabel ? ` · ${context.variantLabel}` : ''}
                </span>
              </div>
            </div>
          )}
        </header>

        {/* Conversation Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {isLoadingThread && messages.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <div className="flex items-center gap-2 text-sm text-[#645F5A]">
                <Loader2 className="h-4 w-4 animate-spin text-[#B45B3E]" aria-hidden="true" />
                <span>Loading conversation…</span>
              </div>
            </div>
          ) : messages.length === 0 ? (
            <div className="space-y-4">
              <div className="space-y-2 rounded-xl border border-[#E8E2D9] bg-[#FFFFFF] p-4">
                <div className="inline-flex items-center gap-1.5 rounded-sm border border-[#C4D7CE] bg-[#EBF2EF] px-2 py-0.5 text-[11px] font-medium text-[#214E3E]">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>Always-Available Craftsmanship</span>
                </div>
                <h3 className="font-serif text-base font-medium leading-snug text-[#191817]">
                  How can we help you craft the perfect gift?
                </h3>
                <p className="font-sans text-xs leading-relaxed text-[#645F5A]">
                  Ask about bespoke hampers, personalization timelines, order tracking, or connect directly with our studio team.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#645F5A]">
                  Quick questions
                </p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_START_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      disabled={isSending || Boolean(rateLimitBanner)}
                      onClick={() => void handleSendMessage(chip)}
                      className="min-h-[44px] rounded-full border border-[#E8E2D9] bg-[#FFFFFF] px-3.5 py-2 text-left font-sans text-xs font-medium text-[#191817] transition-colors duration-150 ease-editorial hover:border-[#B45B3E]/60 hover:bg-[#F2ECE4] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45B3E]"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              {messages.map((msg) => {
                if (!isCustomerVisibleSenderType(msg.sender_type)) {
                  return null;
                }

                const segments = parseSupportMessageContent(msg.content);
                const metaCards = extractProductCardsFromMetadata(msg.metadata);
                const inlineProductIds = new Set(
                  segments
                    .filter(
                      (seg): seg is { type: 'product_card'; props: SupportProductCardPayload } =>
                        seg.type === 'product_card',
                    )
                    .map((seg) => seg.props.product_id),
                );
                const extraMetaCards = metaCards.filter(
                  (card) => !inlineProductIds.has(card.product_id),
                );
                const timeLabel = formatMessageTime(msg.created_at);

                if (msg.sender_type === 'system') {
                  const systemText =
                    segments
                      .filter((seg): seg is { type: 'text'; text: string } => seg.type === 'text')
                      .map((seg) => seg.text)
                      .join(' ') || msg.content;
                  return (
                    <div key={msg.id} className="flex justify-center py-1">
                      <span className="rounded-full border border-[#E8E2D9] bg-[#F2ECE4]/80 px-3 py-1 text-center text-[11px] text-[#645F5A]">
                        {systemText}
                      </span>
                    </div>
                  );
                }

                const isCustomer = msg.sender_type === 'customer';
                const isOwnerDirect = msg.sender_type === 'owner_direct';

                return (
                  <div
                    key={msg.id}
                    className={[
                      'flex flex-col gap-1.5',
                      isCustomer ? 'items-end' : 'items-start',
                    ].join(' ')}
                  >
                    {!isCustomer && (
                      <span
                        className={[
                          'px-1 text-[11px] font-medium',
                          isOwnerDirect ? 'text-[#214E3E]' : 'text-[#645F5A]',
                        ].join(' ')}
                      >
                        {isOwnerDirect ? 'Studio Owner' : 'Giftology Concierge'}
                      </span>
                    )}

                    {segments.map((segment, segIdx) => {
                      if (segment.type === 'product_card') {
                        return (
                          <div
                            key={`${msg.id}_card_${segment.props.product_id}_${segIdx}`}
                            className="w-full max-w-[94%] pt-0.5"
                          >
                            <SupportProductCard
                              product={segment.props}
                              onNavigate={onClose}
                            />
                          </div>
                        );
                      }

                      return (
                        <div
                          key={`${msg.id}_text_${segIdx}`}
                          className={[
                            'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
                            isCustomer
                              ? 'rounded-br-sm bg-[#191817] text-[#FAF8F5]'
                              : isOwnerDirect
                                ? 'rounded-bl-sm border border-[#C4D7CE] bg-[#EBF2EF] text-[#191817]'
                                : 'rounded-bl-sm border border-[#E8E2D9] bg-[#FFFFFF] text-[#191817]',
                          ].join(' ')}
                        >
                          <p className="whitespace-pre-wrap break-words">{segment.text}</p>
                        </div>
                      );
                    })}

                    {segments.length === 0 && extraMetaCards.length === 0 && (
                      <div
                        className={[
                          'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
                          isCustomer
                            ? 'rounded-br-sm bg-[#191817] text-[#FAF8F5]'
                            : isOwnerDirect
                              ? 'rounded-bl-sm border border-[#C4D7CE] bg-[#EBF2EF] text-[#191817]'
                              : 'rounded-bl-sm border border-[#E8E2D9] bg-[#FFFFFF] text-[#191817]',
                        ].join(' ')}
                      >
                        <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                      </div>
                    )}

                    {extraMetaCards.length > 0 && (
                      <div className="w-full max-w-[94%] space-y-2 pt-0.5">
                        {extraMetaCards.map((card, cardIdx) => (
                          <SupportProductCard
                            key={`${msg.id}_meta_${card.product_id}_${cardIdx}`}
                            product={card}
                            onNavigate={onClose}
                          />
                        ))}
                      </div>
                    )}

                    {timeLabel && (
                      <span className="px-1 text-[10px] text-[#645F5A] tabular-nums">
                        {timeLabel}
                      </span>
                    )}
                  </div>
                );
              })}

              {isSending && (
                <div className="flex flex-col items-start gap-1">
                  <span className="px-1 text-[11px] font-medium text-[#645F5A]">
                    Giftology Concierge
                  </span>
                  <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-[#E8E2D9] bg-[#FFFFFF] px-3.5 py-2.5 text-xs text-[#645F5A]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B45B3E]" aria-hidden="true" />
                    <span>Crafting a reply…</span>
                  </div>
                </div>
              )}

              {/* Optional Inline Contact Mini-Capture Prompt */}
              {showContactCapture && (
                <form
                  onSubmit={(event) => void handleContactCaptureSubmit(event)}
                  className="space-y-2.5 rounded-xl border border-[#E8E2D9] bg-[#FFFFFF] p-3.5 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#191817]">
                      <UserCheck className="h-3.5 w-3.5 text-[#214E3E]" aria-hidden="true" />
                      <span>Where should our studio reach you?</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowContactCapture(false);
                        setContactDismissed(true);
                      }}
                      aria-label="Dismiss contact prompt"
                      className="flex min-h-[28px] min-w-[28px] items-center justify-center rounded-sm text-[#645F5A] hover:bg-[#F2ECE4]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <p className="text-[11px] leading-relaxed text-[#645F5A]">
                    Optional — share your phone or email so we can notify you when the owner replies.
                  </p>

                  <div className="space-y-2">
                    <input
                      type="text"
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="Your name (optional)"
                      aria-label="Your name"
                      className="min-h-[44px] w-full rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] px-3 py-2 text-[16px] text-[#191817] placeholder:text-[#645F5A] focus:border-[#B45B3E] focus:outline-none"
                    />
                    <input
                      type="tel"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="Phone / WhatsApp number"
                      aria-label="Phone or WhatsApp number"
                      className="min-h-[44px] w-full rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] px-3 py-2 text-[16px] text-[#191817] placeholder:text-[#645F5A] focus:border-[#B45B3E] focus:outline-none"
                    />
                    <input
                      type="email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="Email address (optional if phone entered)"
                      aria-label="Email address"
                      className="min-h-[44px] w-full rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] px-3 py-2 text-[16px] text-[#191817] placeholder:text-[#645F5A] focus:border-[#B45B3E] focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowContactCapture(false);
                        setContactDismissed(true);
                      }}
                      className="min-h-[44px] rounded-lg px-3 py-2 text-xs font-medium text-[#645F5A] hover:bg-[#F2ECE4] hover:text-[#191817]"
                    >
                      Skip
                    </button>
                    <button
                      type="submit"
                      disabled={isSending}
                      className="min-h-[44px] rounded-lg bg-[#214E3E] px-3.5 py-2 text-xs font-medium text-[#FAF8F5] transition-colors hover:bg-[#193C30] disabled:opacity-50"
                    >
                      Share &amp; Connect
                    </button>
                  </div>
                </form>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Rate-limit & error banners */}
        {(rateLimitBanner || errorBanner) && (
          <div
            role="alert"
            className="shrink-0 border-t border-[#E8E2D9] bg-[#F8ECE8] px-4 py-2.5 text-xs text-[#B45B3E] sm:px-5"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="flex-1 font-medium leading-relaxed">
                {rateLimitBanner ?? errorBanner}
              </p>
              {!rateLimitBanner && (
                <button
                  type="button"
                  onClick={() => setErrorBanner(null)}
                  aria-label="Dismiss notice"
                  className="flex min-h-[28px] min-w-[28px] items-center justify-center rounded-sm text-[#B45B3E] hover:bg-[#FFFFFF]/60"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Composer Bar */}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleSendMessage(draft);
          }}
          style={composerBottomStyle}
          className={[
            'shrink-0 border-t border-[#E8E2D9] bg-[#FFFFFF] px-3 pt-2.5 sm:px-4',
            isMobile && keyboardOffset > 0 ? 'pb-3' : 'safe-bottom',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          <div className="flex items-end gap-2">
            <label htmlFor={`${titleId}-input`} className="sr-only">
              Message Giftology Concierge
            </label>
            <textarea
              id={`${titleId}-input`}
              rows={1}
              value={draft}
              disabled={isSending || Boolean(rateLimitBanner)}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder={
                rateLimitBanner
                  ? 'Studio contact required — limit reached'
                  : 'Ask about gifts, delivery, or an order…'
              }
              className="min-h-[44px] max-h-28 flex-1 resize-none rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] px-3 py-2.5 font-sans text-[16px] leading-snug text-[#191817] placeholder:text-[#645F5A] focus:border-[#B45B3E] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isSending || Boolean(rateLimitBanner) || draft.trim().length === 0}
              aria-label="Send message"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg bg-[#B45B3E] text-[#FAF8F5] transition-colors duration-150 ease-editorial hover:bg-[#9D4E34] active:bg-[#8E452E] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45B3E] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FFFFFF]"
            >
              {isSending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </form>
      </section>
    </div>,
    document.body,
  );
}

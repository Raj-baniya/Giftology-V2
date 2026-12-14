import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  EyeOff,
  Headphones,
  Loader2,
  Lock,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  User,
  UserCheck,
} from 'lucide-react';
import { useToast } from '@/app/providers';
import { Skeleton } from '@/design-system';
import { SupportCustomer360Sidebar } from '@/features/admin/support/components/SupportCustomer360Sidebar';
import { SupportDualComposer } from '@/features/admin/support/components/SupportDualComposer';
import { SupportTriageList } from '@/features/admin/support/components/SupportTriageList';
import {
  formatWaitingAge,
  getConversationSlaReferenceIso,
  getSupportConversationByTicketOrId,
  getSupportCustomer360,
  isSlaBreached,
  listSupportConversationMessages,
  listSupportConversations,
  subscribeToAdminSupportInbox,
  updateSupportTicketStatus,
  type AdminSupportConversation,
  type AdminSupportMessage,
  type RelayOwnerReplyResult,
  type SupportConversationStatus,
  type SupportPriority,
} from '@/services/admin/adminSupportService';

type MobilePane = 'queue' | 'thread' | 'customer360';

const SUPPORT_LIST_KEY = ['admin', 'support', 'conversations'] as const;
const SUPPORT_THREAD_KEY = ['admin', 'support', 'thread'] as const;
const SUPPORT_CUSTOMER_360_KEY = ['admin', 'support', 'customer360'] as const;

const STATUS_LABEL_MAP: Record<
  SupportConversationStatus,
  { label: string; badgeClass: string }
> = {
  awaiting_owner: {
    label: 'Awaiting Owner',
    badgeClass: 'border-red-200 bg-red-50 text-red-700',
  },
  ai_handling: {
    label: 'AI Handled',
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-700',
  },
  owner_replied: {
    label: 'Owner Replied',
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  },
  resolved: {
    label: 'Resolved',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
};

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderTranscriptMessage(msg: AdminSupportMessage) {
  const timeLabel = formatMessageTime(msg.created_at);

  if (msg.sender_type === 'system') {
    return (
      <div key={msg.id} className="flex justify-center py-1">
        <div className="max-w-lg rounded-sm border border-[#E2E8F0] bg-slate-100 px-3 py-1.5 text-center text-[11px] text-slate-600">
          <span>{msg.content}</span>
          {timeLabel && (
            <span className="ml-2 font-mono text-[10px] tabular-nums text-slate-400">
              {timeLabel}
            </span>
          )}
        </div>
      </div>
    );
  }

  if (msg.sender_type === 'owner_instruction') {
    const instructionBody = msg.raw_owner_instruction ?? msg.content;
    return (
      <div key={msg.id} className="flex justify-end">
        <div className="w-full max-w-[85%] rounded-sm border border-amber-300 bg-amber-50 p-3 text-amber-950 shadow-xs">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 rounded-sm border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-900">
              <Lock className="h-3 w-3" aria-hidden="true" />
              <span>Owner Instruction · Hidden from Customer</span>
            </span>
            {timeLabel && (
              <span className="font-mono text-[10px] tabular-nums text-amber-700">
                {timeLabel}
              </span>
            )}
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">
            {instructionBody}
          </p>
        </div>
      </div>
    );
  }

  if (msg.sender_type === 'internal_note') {
    return (
      <div key={msg.id} className="flex justify-center">
        <div className="w-full max-w-[90%] rounded-sm border border-dashed border-slate-400 bg-slate-100 p-3 text-slate-800">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 rounded-sm border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-700">
              <EyeOff className="h-3 w-3" aria-hidden="true" />
              <span>Internal Team Note · Private</span>
            </span>
            {timeLabel && (
              <span className="font-mono text-[10px] tabular-nums text-slate-500">
                {timeLabel}
              </span>
            )}
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">
            {msg.content}
          </p>
        </div>
      </div>
    );
  }

  if (msg.sender_type === 'customer') {
    return (
      <div key={msg.id} className="flex justify-start">
        <div className="max-w-[85%] rounded-sm border border-[#E2E8F0] bg-white p-3 text-[#0F172A] shadow-xs">
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
              <User className="h-3 w-3" aria-hidden="true" />
              <span>Customer</span>
            </span>
            {timeLabel && (
              <span className="font-mono text-[10px] tabular-nums text-slate-400">
                {timeLabel}
              </span>
            )}
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">
            {msg.content}
          </p>
        </div>
      </div>
    );
  }

  const isOwnerDirect = msg.sender_type === 'owner_direct';
  return (
    <div key={msg.id} className="flex justify-end">
      <div
        className={[
          'max-w-[85%] rounded-sm p-3 text-white shadow-xs',
          isOwnerDirect
            ? 'border border-slate-700 bg-[#1E293B]'
            : 'bg-[#0F172A]',
        ].join(' ')}
      >
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <span
            className={[
              'inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
              isOwnerDirect
                ? 'bg-indigo-500/25 text-indigo-100 border border-indigo-400/30'
                : 'bg-white/15 text-slate-100',
            ].join(' ')}
          >
            {isOwnerDirect ? (
              <UserCheck className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{isOwnerDirect ? 'Owner Direct' : 'AI Concierge'}</span>
          </span>
          {timeLabel && (
            <span className="font-mono text-[10px] tabular-nums text-slate-300">
              {timeLabel}
            </span>
          )}
        </div>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-50">
          {msg.content}
        </p>
      </div>
    </div>
  );
}

export function AdminSupportInboxPage() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkParam = searchParams.get('id')?.trim() ?? '';

  const [activeStatus, setActiveStatus] = useState<
    SupportConversationStatus | 'all'
  >('awaiting_owner');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedConversationId, setSelectedConversationId] = useState<
    string | null
  >(null);
  const [deepLinkedConversation, setDeepLinkedConversation] =
    useState<AdminSupportConversation | null>(null);
  const [mobilePane, setMobilePane] = useState<MobilePane>('queue');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const lastResolvedDeepLinkRef = useRef<string>('');

  // Keep SLA waiting timers ticking smoothly every 30s
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Resolve deep-linked ?id=ENQ-XXXX or UUID from Telegram [Open in Admin Inbox]
  useEffect(() => {
    if (!deepLinkParam) return;
    if (lastResolvedDeepLinkRef.current === deepLinkParam) return;

    let cancelled = false;
    lastResolvedDeepLinkRef.current = deepLinkParam;

    async function resolveDeepLink() {
      try {
        const found = await getSupportConversationByTicketOrId(deepLinkParam);
        if (cancelled) return;
        if (found) {
          setDeepLinkedConversation(found);
          setSelectedConversationId(found.id);
          setActiveStatus(found.status);
          setMobilePane('thread');
        } else {
          showToast({
            title: `Ticket "${deepLinkParam}" not found`,
            variant: 'error',
          });
        }
      } catch (err) {
        if (cancelled) return;
        showToast({
          title: 'Could not open linked ticket',
          description: err instanceof Error ? err.message : 'Unexpected error',
          variant: 'error',
        });
      }
    }

    void resolveDeepLink();
    return () => {
      cancelled = true;
    };
  }, [deepLinkParam, showToast]);

  const conversationsQuery = useQuery({
    queryKey: [...SUPPORT_LIST_KEY, activeStatus, searchQuery],
    queryFn: () =>
      listSupportConversations({
        status: activeStatus,
        search: searchQuery,
      }),
  });

  const conversations = useMemo(
    () => conversationsQuery.data?.conversations ?? [],
    [conversationsQuery.data],
  );

  const activeConversation = useMemo(() => {
    if (selectedConversationId) {
      const fromList = conversations.find(
        (c) => c.id === selectedConversationId,
      );
      if (fromList) return fromList;
      if (
        deepLinkedConversation &&
        deepLinkedConversation.id === selectedConversationId
      ) {
        return deepLinkedConversation;
      }
    }
    return conversations[0] ?? null;
  }, [conversations, deepLinkedConversation, selectedConversationId]);

  const effectiveConversationId = activeConversation?.id ?? null;

  // Auto-select first conversation when queue loads without an explicit selection
  useEffect(() => {
    if (!selectedConversationId && conversations.length > 0 && conversations[0]) {
      setSelectedConversationId(conversations[0].id);
    }
  }, [conversations, selectedConversationId]);

  const threadQuery = useQuery({
    queryKey: [...SUPPORT_THREAD_KEY, effectiveConversationId],
    queryFn: () => listSupportConversationMessages(effectiveConversationId!),
    enabled: Boolean(effectiveConversationId),
  });

  const customer360Query = useQuery({
    queryKey: [...SUPPORT_CUSTOMER_360_KEY, effectiveConversationId],
    queryFn: () => getSupportCustomer360(effectiveConversationId!),
    enabled: Boolean(effectiveConversationId),
  });

  const refreshInboxData = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: SUPPORT_LIST_KEY }),
      ...(effectiveConversationId
        ? [
            queryClient.invalidateQueries({
              queryKey: [...SUPPORT_THREAD_KEY, effectiveConversationId],
            }),
            queryClient.invalidateQueries({
              queryKey: [...SUPPORT_CUSTOMER_360_KEY, effectiveConversationId],
            }),
          ]
        : []),
    ]);
  }, [effectiveConversationId, queryClient]);

  // Zero-refresh Supabase Realtime subscription
  useEffect(() => {
    const unsubscribe = subscribeToAdminSupportInbox({
      activeConversationId: effectiveConversationId,
      onConversationEvent: () => {
        void refreshInboxData();
      },
      onMessageEvent: () => {
        void refreshInboxData();
      },
    });
    return unsubscribe;
  }, [effectiveConversationId, refreshInboxData]);

  // Auto-scroll to latest message when thread changes
  const messageCount = threadQuery.data?.length ?? 0;
  useEffect(() => {
    if (messageCount > 0) {
      transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [effectiveConversationId, messageCount]);

  const handleSelectConversation = (conv: AdminSupportConversation) => {
    setSelectedConversationId(conv.id);
    setDeepLinkedConversation(conv);
    setMobilePane('thread');
    lastResolvedDeepLinkRef.current = conv.ticket_code;
    setSearchParams({ id: conv.ticket_code }, { replace: true });
  };

  const handleStatusUpdate = async (
    nextStatus: SupportConversationStatus,
    nextPriority?: SupportPriority,
  ) => {
    if (!activeConversation) return;
    setIsUpdatingStatus(true);
    try {
      const updated = await updateSupportTicketStatus({
        conversationId: activeConversation.id,
        status: nextStatus,
        ...(nextPriority ? { priority: nextPriority } : {}),
      });
      setDeepLinkedConversation((prev) => {
        if (updated) return updated;
        if (prev && prev.id === activeConversation.id) {
          return {
            ...prev,
            status: nextStatus,
            ...(nextPriority ? { priority: nextPriority } : {}),
          };
        }
        return {
          ...activeConversation,
          status: nextStatus,
          ...(nextPriority ? { priority: nextPriority } : {}),
        };
      });
      await refreshInboxData();
      showToast({
        title: `Ticket #${activeConversation.ticket_code} updated`,
        description: `Status set to ${STATUS_LABEL_MAP[nextStatus].label}.`,
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Status update failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleMessageSent = useCallback(
    async (result: RelayOwnerReplyResult) => {
      if (result.conversation) {
        setDeepLinkedConversation(result.conversation);
      } else if (activeConversation && result.status) {
        setDeepLinkedConversation({
          ...activeConversation,
          status: result.status,
          ...(result.mode === 'preview'
            ? { draft_owner_reply: result.previewText ?? result.draft_text }
            : result.mode === 'polish' ||
                result.mode === 'direct' ||
                result.mode === 'send_draft'
              ? { draft_owner_reply: null }
              : {}),
        });
      }
      await refreshInboxData();
    },
    [activeConversation, refreshInboxData],
  );

  const counts = conversationsQuery.data?.counts ?? {
    all: 0,
    awaiting_owner: 0,
    ai_handling: 0,
    owner_replied: 0,
    resolved: 0,
    overdue_awaiting: 0,
  };

  const messages = threadQuery.data ?? [];
  const activeStatusMeta = activeConversation
    ? STATUS_LABEL_MAP[activeConversation.status]
    : null;
  const activeSlaBreached = activeConversation
    ? isSlaBreached(activeConversation, 15, nowMs)
    : false;
  const activeWaitingAge = activeConversation
    ? formatWaitingAge(
        getConversationSlaReferenceIso(activeConversation),
        nowMs,
      )
    : '—';

  return (
    <div className="flex min-h-[calc(100vh-8rem)] flex-col bg-[#F8FAFC] text-[#0F172A] space-y-3">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-sm border border-[#E2E8F0] bg-white text-[#0F172A]">
            <Headphones className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
              AI Support Concierge &amp; Escalation Relay
            </p>
            <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">
              Support Inbox
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshInboxData()}
            disabled={conversationsQuery.isFetching}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-sm border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={[
                'h-3.5 w-3.5',
                conversationsQuery.isFetching
                  ? 'animate-spin motion-reduce:animate-none'
                  : '',
              ].join(' ')}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Mobile Pane Switcher */}
      <div className="grid grid-cols-3 gap-1.5 lg:hidden">
        <button
          type="button"
          onClick={() => setMobilePane('queue')}
          className={[
            'min-h-[40px] rounded-sm border px-2 text-xs font-semibold transition-colors tabular-nums',
            mobilePane === 'queue'
              ? 'border-[#0F172A] bg-[#0F172A] text-white'
              : 'border-[#E2E8F0] bg-white text-[#0F172A]',
          ].join(' ')}
        >
          Queue ({counts.awaiting_owner})
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('thread')}
          className={[
            'min-h-[40px] rounded-sm border px-2 text-xs font-semibold transition-colors',
            mobilePane === 'thread'
              ? 'border-[#0F172A] bg-[#0F172A] text-white'
              : 'border-[#E2E8F0] bg-white text-[#0F172A]',
          ].join(' ')}
        >
          {activeConversation
            ? `#${activeConversation.ticket_code}`
            : 'Transcript'}
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('customer360')}
          className={[
            'min-h-[40px] rounded-sm border px-2 text-xs font-semibold transition-colors',
            mobilePane === 'customer360'
              ? 'border-[#0F172A] bg-[#0F172A] text-white'
              : 'border-[#E2E8F0] bg-white text-[#0F172A]',
          ].join(' ')}
        >
          Customer 360
        </button>
      </div>

      {/* 3-Pane Industrial Admin Workspace */}
      <div className="grid flex-1 grid-cols-1 gap-3 lg:grid-cols-[300px_minmax(0,1fr)_300px] xl:grid-cols-[320px_minmax(0,1fr)_320px] lg:h-[calc(100dvh-13.5rem)] lg:min-h-[600px]">
        {/* LEFT PANE: Triage Queue */}
        <div
          className={[
            'min-h-[480px] lg:min-h-0 lg:h-full',
            mobilePane === 'queue' ? 'block' : 'hidden lg:block',
          ].join(' ')}
        >
          <SupportTriageList
            conversations={conversations}
            counts={counts}
            activeStatus={activeStatus}
            onStatusChange={setActiveStatus}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            selectedId={effectiveConversationId}
            onSelect={handleSelectConversation}
            isLoading={conversationsQuery.isLoading}
            nowMs={nowMs}
          />
        </div>

        {/* CENTER PANE: Transcript & Dual-Mode Composer */}
        <section
          aria-label="Conversation transcript and reply composer"
          className={[
            'flex min-h-[540px] flex-col overflow-hidden rounded-sm border border-[#E2E8F0] bg-white lg:min-h-0 lg:h-full',
            mobilePane === 'thread' ? 'flex' : 'hidden lg:flex',
          ].join(' ')}
        >
          {!activeConversation ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <MessageSquare
                className="h-10 w-10 text-slate-300"
                aria-hidden="true"
              />
              <h2 className="mt-3 text-base font-semibold text-[#0F172A]">
                No ticket selected
              </h2>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Choose a conversation from the triage queue on the left to
                inspect the transcript and reply via AI Concierge or directly.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <header className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setMobilePane('queue')}
                      aria-label="Back to queue"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-sm border border-[#E2E8F0] bg-white text-[#0F172A] lg:hidden"
                    >
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    </button>

                    <span className="rounded-sm border border-[#0F172A] bg-[#0F172A] px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-white">
                      #{activeConversation.ticket_code}
                    </span>

                    {activeStatusMeta && (
                      <span
                        className={[
                          'inline-flex items-center rounded-sm border px-2 py-0.5 text-[11px] font-semibold',
                          activeStatusMeta.badgeClass,
                        ].join(' ')}
                      >
                        {activeStatusMeta.label}
                      </span>
                    )}

                    {activeConversation.telegram_message_id !== null && (
                      <span className="inline-flex items-center gap-1 rounded-sm border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                        <Send className="h-3 w-3" aria-hidden="true" />
                        <span>Telegram Linked</span>
                      </span>
                    )}

                    <span
                      className={[
                        'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] font-semibold tabular-nums',
                        activeSlaBreached
                          ? 'border-red-300 bg-red-50 text-red-700'
                          : 'border-[#E2E8F0] bg-white text-slate-600',
                      ].join(' ')}
                    >
                      {activeSlaBreached && (
                        <AlertTriangle
                          className="h-3 w-3 text-red-600"
                          aria-hidden="true"
                        />
                      )}
                      <span>Wait: {activeWaitingAge}</span>
                    </span>
                  </div>

                  {/* Header Controls: Priority + Mark Resolved / Reopen Ticket */}
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Ticket priority"
                      value={activeConversation.priority}
                      disabled={isUpdatingStatus}
                      onChange={(e) =>
                        void handleStatusUpdate(
                          activeConversation.status,
                          e.target.value as SupportPriority,
                        )
                      }
                      className="min-h-[36px] rounded-sm border border-[#E2E8F0] bg-white px-2 text-xs font-medium text-[#0F172A] focus:border-[#0F172A] focus:outline-none"
                    >
                      <option value="normal">Priority: Normal</option>
                      <option value="high">Priority: High</option>
                      <option value="urgent">Priority: Urgent</option>
                    </select>

                    {activeConversation.status === 'resolved' ? (
                      <button
                        type="button"
                        onClick={() => void handleStatusUpdate('awaiting_owner')}
                        disabled={isUpdatingStatus}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-slate-100 disabled:opacity-50"
                      >
                        {isUpdatingStatus ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                          />
                        ) : (
                          <RotateCcw
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        )}
                        <span>Reopen Ticket</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleStatusUpdate('resolved')}
                        disabled={isUpdatingStatus}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-sm bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        {isUpdatingStatus ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                          />
                        ) : (
                          <CheckCircle2
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        )}
                        <span>Mark Resolved</span>
                      </button>
                    )}
                  </div>
                </div>

                {activeConversation.ai_summary && (
                  <div className="mt-2 flex items-start gap-2 rounded-sm border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs text-slate-700">
                    <Bot
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500"
                      aria-hidden="true"
                    />
                    <p className="leading-relaxed">
                      <span className="font-semibold text-[#0F172A]">
                        AI Summary:{' '}
                      </span>
                      {activeConversation.ai_summary}
                    </p>
                  </div>
                )}
              </header>

              {/* Transcript Messages */}
              <div className="flex-1 overflow-y-auto bg-[#F8FAFC]/60 p-4 space-y-3">
                {threadQuery.isLoading ? (
                  <div className="space-y-3">
                    <Skeleton className="h-16 w-2/3 bg-slate-200" />
                    <Skeleton className="ml-auto h-16 w-2/3 bg-slate-200" />
                    <Skeleton className="h-16 w-1/2 bg-slate-200" />
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                    <MessageSquare
                      className="h-8 w-8 text-slate-300"
                      aria-hidden="true"
                    />
                    <p className="mt-2 text-sm font-medium text-[#0F172A]">
                      No messages recorded yet
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Use the dual-mode composer below to send a polished or
                      direct message.
                    </p>
                  </div>
                ) : (
                  messages.map(renderTranscriptMessage)
                )}
                <div ref={transcriptEndRef} />
              </div>

              {/* Dual-Mode Reply Composer */}
              <SupportDualComposer
                conversationId={activeConversation.id}
                ticketCode={activeConversation.ticket_code}
                status={activeConversation.status}
                initialDraft={activeConversation.draft_owner_reply}
                onMessageSent={handleMessageSent}
              />
            </>
          )}
        </section>

        {/* RIGHT PANE: Customer 360 Sidebar */}
        <div
          className={[
            'min-h-[420px] lg:min-h-0 lg:h-full',
            mobilePane === 'customer360' ? 'block' : 'hidden lg:block',
          ].join(' ')}
        >
          <SupportCustomer360Sidebar
            customer360={customer360Query.data ?? null}
            conversation={activeConversation}
            isLoading={customer360Query.isLoading}
          />
        </div>
      </div>
    </div>
  );
}

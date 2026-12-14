import { useMemo } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  MessageSquareReply,
  Search,
  Send,
  X,
} from 'lucide-react';
import { Skeleton } from '@/design-system';
import {
  formatWaitingAge,
  getConversationSlaReferenceIso,
  isSlaBreached,
  type AdminSupportConversation,
  type SupportConversationStatus,
  type SupportTriageCounts,
} from '@/services/admin/adminSupportService';

export interface SupportTriageListProps {
  conversations: AdminSupportConversation[];
  counts: SupportTriageCounts;
  activeStatus: SupportConversationStatus | 'all';
  onStatusChange: (status: SupportConversationStatus | 'all') => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  selectedId: string | null;
  onSelect: (conversation: AdminSupportConversation) => void;
  isLoading?: boolean;
  nowMs?: number;
}

interface TriageTabConfig {
  id: SupportConversationStatus | 'all';
  label: string;
  shortLabel: string;
}

const STATUS_TABS: readonly TriageTabConfig[] = [
  { id: 'awaiting_owner', label: 'Awaiting Owner', shortLabel: 'Awaiting' },
  { id: 'ai_handling', label: 'AI Handled', shortLabel: 'AI Handled' },
  { id: 'owner_replied', label: 'Replied', shortLabel: 'Replied' },
  { id: 'resolved', label: 'Resolved', shortLabel: 'Resolved' },
  { id: 'all', label: 'All Tickets', shortLabel: 'All' },
];

const STATUS_BADGE_MAP: Record<
  SupportConversationStatus,
  { label: string; className: string }
> = {
  awaiting_owner: {
    label: 'Awaiting Owner',
    className: 'border-red-200 bg-red-50 text-red-700',
  },
  ai_handling: {
    label: 'AI Handled',
    className: 'border-sky-200 bg-sky-50 text-sky-700',
  },
  owner_replied: {
    label: 'Replied',
    className: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  },
  resolved: {
    label: 'Resolved',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
};

function renderStatusIcon(status: SupportConversationStatus) {
  switch (status) {
    case 'awaiting_owner':
      return <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'ai_handling':
      return <Bot className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'owner_replied':
      return (
        <MessageSquareReply className="h-3 w-3 shrink-0" aria-hidden="true" />
      );
    case 'resolved':
      return <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
}

export function SupportTriageList({
  conversations,
  counts,
  activeStatus,
  onStatusChange,
  searchQuery,
  onSearchChange,
  selectedId,
  onSelect,
  isLoading = false,
  nowMs,
}: SupportTriageListProps) {
  const effectiveNowMs = nowMs ?? Date.now();

  const hasAwaitingSlaAlert = useMemo(() => {
    return (
      counts.overdue_awaiting > 0 ||
      conversations.some((conv) => isSlaBreached(conv, 15, effectiveNowMs))
    );
  }, [conversations, counts.overdue_awaiting, effectiveNowMs]);

  return (
    <aside
      aria-label="Support triage queue"
      className="flex h-full flex-col rounded-sm border border-[#E2E8F0] bg-white"
    >
      {/* Search + Queue Header */}
      <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Triage Queue
          </span>
          {counts.awaiting_owner > 0 && (
            <span
              className={[
                'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] font-semibold tabular-nums',
                hasAwaitingSlaAlert
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800',
              ].join(' ')}
            >
              {hasAwaitingSlaAlert && (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-red-600 animate-pulse motion-reduce:animate-none"
                  aria-hidden="true"
                />
              )}
              <span>{counts.awaiting_owner} awaiting</span>
            </span>
          )}
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search #ENQ, name, phone, email..."
            aria-label="Search support tickets"
            className="min-h-[40px] w-full rounded-sm border border-[#E2E8F0] bg-white pl-8 pr-8 text-[16px] sm:text-xs text-[#0F172A] placeholder:text-slate-400 focus:border-[#0F172A] focus:outline-none focus:ring-1 focus:ring-[#0F172A]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Status Filter Tabs */}
        <div
          role="tablist"
          aria-label="Filter support conversations by status"
          className="grid grid-cols-2 gap-1.5"
        >
          {STATUS_TABS.map((tab) => {
            const isSelected = activeStatus === tab.id;
            const count = counts[tab.id];
            const showAwaitingAlert =
              tab.id === 'awaiting_owner' &&
              count > 0 &&
              (hasAwaitingSlaAlert || activeStatus !== 'awaiting_owner');
            const isOverdueTab =
              tab.id === 'awaiting_owner' && hasAwaitingSlaAlert;

            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => onStatusChange(tab.id)}
                className={[
                  'flex min-h-[44px] sm:min-h-[36px] items-center justify-between gap-1.5 rounded-sm border px-2.5 py-1.5 text-left text-xs font-medium transition-colors',
                  tab.id === 'all' ? 'col-span-2' : '',
                  isSelected
                    ? 'border-[#0F172A] bg-[#0F172A] text-white'
                    : isOverdueTab
                      ? 'border-rose-300 bg-rose-50/70 text-rose-900 hover:bg-rose-50'
                      : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-slate-50',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <span className="flex items-center gap-1.5 truncate">
                  {tab.id === 'awaiting_owner' && showAwaitingAlert && (
                    <span
                      title="SLA alert: awaiting owner response"
                      className={[
                        'inline-block h-2 w-2 shrink-0 rounded-full',
                        hasAwaitingSlaAlert
                          ? 'bg-rose-600 animate-pulse motion-reduce:animate-none'
                          : 'bg-amber-500',
                      ].join(' ')}
                    />
                  )}
                  <span className="truncate">{tab.label}</span>
                </span>
                <span
                  className={[
                    'rounded-sm px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                    isSelected
                      ? isOverdueTab
                        ? 'bg-rose-500/30 text-rose-100'
                        : 'bg-white/15 text-white'
                      : isOverdueTab
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-slate-100 text-slate-700',
                  ].join(' ')}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0]">
        {isLoading ? (
          <div className="space-y-3 p-3">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="space-y-2 rounded-sm border border-[#E2E8F0] p-3"
              >
                <div className="flex justify-between">
                  <Skeleton className="h-4 w-20 bg-slate-200" />
                  <Skeleton className="h-4 w-12 bg-slate-200" />
                </div>
                <Skeleton className="h-4 w-36 bg-slate-200" />
                <Skeleton className="h-8 w-full bg-slate-100" />
              </div>
            ))}
          </div>
        ) : conversations.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
            <CheckCircle2
              className="h-8 w-8 text-slate-300"
              aria-hidden="true"
            />
            <p className="mt-2.5 text-sm font-semibold text-[#0F172A]">
              No matching tickets
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {searchQuery
                ? 'Try clearing your search query or switching status tabs.'
                : 'Queue is clear for this filter.'}
            </p>
          </div>
        ) : (
          conversations.map((conv) => {
            const isSelected = conv.id === selectedId;
            const slaRefIso = getConversationSlaReferenceIso(conv);
            const waitingAge = formatWaitingAge(slaRefIso, effectiveNowMs);
            const slaBreached = isSlaBreached(conv, 15, effectiveNowMs);
            const statusBadge = STATUS_BADGE_MAP[conv.status];
            const displayName =
              conv.customer_name ||
              `Guest · ${conv.guest_token.slice(0, 6).toUpperCase()}`;

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelect(conv)}
                aria-current={isSelected ? 'true' : undefined}
                className={[
                  'w-full text-left p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F172A]',
                  isSelected
                    ? 'bg-slate-100/90 border-l-4 border-l-[#0F172A]'
                    : 'bg-white hover:bg-[#F8FAFC] border-l-4 border-l-transparent',
                ].join(' ')}
              >
                {/* Top row: ticket pill, Telegram badge, SLA age */}
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#0F172A]">
                      #{conv.ticket_code}
                    </span>
                    {conv.telegram_message_id !== null && (
                      <span
                        title={`Linked to Telegram message #${conv.telegram_message_id}`}
                        className="inline-flex items-center gap-1 rounded-sm border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700"
                      >
                        <Send className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>TG</span>
                      </span>
                    )}
                    {conv.priority !== 'normal' && (
                      <span
                        className={[
                          'inline-flex items-center rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                          conv.priority === 'urgent'
                            ? 'border-red-300 bg-red-100 text-red-800'
                            : 'border-amber-200 bg-amber-50 text-amber-800',
                        ].join(' ')}
                      >
                        {conv.priority}
                      </span>
                    )}
                  </div>

                  <span
                    className={[
                      'inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                      slaBreached
                        ? 'border-red-300 bg-red-50 text-red-700'
                        : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-600',
                    ].join(' ')}
                    title={
                      slaBreached
                        ? 'SLA Breach: waiting over 15 minutes'
                        : 'Time since last escalation / customer message'
                    }
                  >
                    {slaBreached && (
                      <AlertTriangle
                        className="h-3 w-3 text-red-600"
                        aria-hidden="true"
                      />
                    )}
                    <span>{waitingAge}</span>
                  </span>
                </div>

                {/* Customer identity & status */}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-semibold text-[#0F172A]">
                    {displayName}
                  </p>
                  <span
                    className={[
                      'inline-flex shrink-0 items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold',
                      statusBadge.className,
                    ].join(' ')}
                  >
                    {renderStatusIcon(conv.status)}
                    <span>{statusBadge.label}</span>
                  </span>
                </div>

                {(conv.customer_phone || conv.customer_email) && (
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 tabular-nums">
                    {[conv.customer_phone, conv.customer_email]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}

                {/* AI Summary Preview (1-line) */}
                <p className="mt-1.5 truncate text-xs text-slate-600">
                  {conv.ai_summary ||
                    'No AI summary yet. Open thread to view customer messages.'}
                </p>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}

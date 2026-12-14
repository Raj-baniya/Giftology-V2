import { useEffect, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MessageSquareText,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { useToast } from '@/app/providers';
import {
  relaySupportOwnerReply,
  type RelayOwnerReplyResult,
  type SupportConversationStatus,
} from '@/services/admin/adminSupportService';

export interface SupportDualComposerProps {
  conversationId: string;
  ticketCode: string;
  status: SupportConversationStatus;
  initialDraft?: string | null;
  onMessageSent: (result: RelayOwnerReplyResult) => void | Promise<void>;
  disabled?: boolean;
}

type ComposerTab = 'polish' | 'direct' | 'internal_note';

export function SupportDualComposer({
  conversationId,
  ticketCode,
  status,
  initialDraft = null,
  onMessageSent,
  disabled = false,
}: SupportDualComposerProps) {
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<ComposerTab>('polish');
  const [shorthandText, setShorthandText] = useState('');
  const [directText, setDirectText] = useState('');
  const [internalNoteText, setInternalNoteText] = useState('');

  // Preview AI draft state
  const [previewDraft, setPreviewDraft] = useState<string | null>(null);
  const [previewInstructionId, setPreviewInstructionId] = useState<string | null>(
    null,
  );
  const [previewProvider, setPreviewProvider] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<
    null | 'preview' | 'polish' | 'send_draft' | 'direct' | 'internal_note'
  >(null);

  // Reset preview & text buffers when switching conversations
  useEffect(() => {
    setPreviewDraft(initialDraft ?? null);
    setPreviewInstructionId(null);
    setPreviewProvider(initialDraft ? 'Saved Draft' : null);
    setShorthandText('');
    setDirectText('');
    setInternalNoteText('');
    setBusyAction(null);
  }, [conversationId, initialDraft]);

  const isBusy = disabled || busyAction !== null;

  const handlePreviewDraft = async () => {
    const trimmed = shorthandText.trim();
    if (!trimmed) {
      showToast({
        title: 'Enter shorthand instruction first',
        variant: 'error',
      });
      return;
    }

    setBusyAction('preview');
    try {
      const result = await relaySupportOwnerReply({
        conversationId,
        mode: 'preview',
        rawInstruction: trimmed,
      });
      const draft = (result.previewText ?? result.draft_text ?? '').trim();
      if (!draft) {
        throw new Error('AI preview did not return a draft message.');
      }
      setPreviewDraft(draft);
      setPreviewInstructionId(result.instruction_id);
      setPreviewProvider(result.ai_provider);
      showToast({
        title: 'AI draft ready for review',
        description: 'Edit the wording below or send as-is.',
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Failed to generate AI preview',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendApprovedDraft = async () => {
    const trimmedDraft = (previewDraft ?? '').trim();
    if (!trimmedDraft) {
      showToast({ title: 'Draft text cannot be empty', variant: 'error' });
      return;
    }

    setBusyAction('send_draft');
    try {
      const result = await relaySupportOwnerReply({
        conversationId,
        mode: 'send_draft',
        rawInstruction: trimmedDraft,
        ...(previewInstructionId ? { instructionId: previewInstructionId } : {}),
      });
      setPreviewDraft(null);
      setPreviewInstructionId(null);
      setPreviewProvider(null);
      setShorthandText('');
      await onMessageSent(result);
      showToast({
        title: `Reply sent on #${ticketCode}`,
        description: 'Approved AI draft delivered to customer.',
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Failed to send approved draft',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePolishAndSend = async () => {
    const trimmed = shorthandText.trim();
    if (!trimmed) {
      showToast({
        title: 'Enter shorthand instruction first',
        variant: 'error',
      });
      return;
    }

    setBusyAction('polish');
    try {
      const result = await relaySupportOwnerReply({
        conversationId,
        mode: 'polish',
        rawInstruction: trimmed,
      });
      setPreviewDraft(null);
      setPreviewInstructionId(null);
      setPreviewProvider(null);
      setShorthandText('');
      await onMessageSent(result);
      showToast({
        title: `Polished reply sent on #${ticketCode}`,
        description: 'Instruction kept private; polished reply sent to customer.',
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Polish & Send failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendDirect = async () => {
    const trimmed = directText.trim();
    if (!trimmed) {
      showToast({ title: 'Enter your message first', variant: 'error' });
      return;
    }

    setBusyAction('direct');
    try {
      const result = await relaySupportOwnerReply({
        conversationId,
        mode: 'direct',
        rawInstruction: trimmed,
      });
      setDirectText('');
      await onMessageSent(result);
      showToast({
        title: `Direct reply sent on #${ticketCode}`,
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Direct reply failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveInternalNote = async () => {
    const trimmed = internalNoteText.trim();
    if (!trimmed) {
      showToast({ title: 'Enter an internal note first', variant: 'error' });
      return;
    }

    setBusyAction('internal_note');
    try {
      const result = await relaySupportOwnerReply({
        conversationId,
        mode: 'internal_note',
        rawInstruction: trimmed,
      });
      setInternalNoteText('');
      await onMessageSent(result);
      showToast({
        title: 'Internal note saved',
        description: 'Hidden from customer.',
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Failed to save internal note',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="border-t border-[#E2E8F0] bg-white p-3 space-y-3">
      {status === 'resolved' && (
        <div className="rounded-sm border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900">
          This ticket is marked <strong>Resolved</strong>. Sending a customer
          reply will update the conversation thread.
        </div>
      )}

      {/* Composer Mode Tabs */}
      <div
        role="tablist"
        aria-label="Reply composer mode"
        className="flex flex-wrap gap-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'polish'}
          onClick={() => setActiveTab('polish')}
          className={[
            'inline-flex min-h-[38px] items-center gap-1.5 rounded-sm border px-3 text-xs font-semibold transition-colors',
            activeTab === 'polish'
              ? 'border-[#0F172A] bg-[#0F172A] text-white'
              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:bg-slate-100',
          ].join(' ')}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Tell AI What to Say (Auto-Polish)</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'direct'}
          onClick={() => setActiveTab('direct')}
          className={[
            'inline-flex min-h-[38px] items-center gap-1.5 rounded-sm border px-3 text-xs font-semibold transition-colors',
            activeTab === 'direct'
              ? 'border-[#0F172A] bg-[#0F172A] text-white'
              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:bg-slate-100',
          ].join(' ')}
        >
          <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Send Exact Words (Direct)</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'internal_note'}
          onClick={() => setActiveTab('internal_note')}
          className={[
            'inline-flex min-h-[38px] items-center gap-1.5 rounded-sm border px-3 text-xs font-semibold transition-colors',
            activeTab === 'internal_note'
              ? 'border-amber-700 bg-amber-700 text-white'
              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:bg-slate-100',
          ].join(' ')}
        >
          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Internal Team Note</span>
        </button>
      </div>

      {/* TAB 1: Tell AI What to Say (Auto-Polish) */}
      {activeTab === 'polish' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <span>
              Write quick shorthand — AI polishes it into warm Giftology brand
              copy. Your raw instruction stays hidden from the customer.
            </span>
          </div>

          <textarea
            value={shorthandText}
            onChange={(e) => setShorthandText(e.target.value)}
            rows={3}
            disabled={isBusy}
            placeholder="e.g. Tell her we'll replace the mug free of charge and ship tomorrow morning via express courier."
            aria-label="Shorthand owner instruction for AI concierge"
            className="min-h-[84px] w-full rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[16px] leading-snug text-[#0F172A] placeholder:text-slate-400 focus:border-[#0F172A] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0F172A] disabled:opacity-60"
          />

          {/* Live Editable AI Draft Preview Card */}
          {previewDraft !== null && (
            <div className="rounded-sm border border-sky-300 bg-sky-50/70 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-900">
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>AI Polished Draft Preview</span>
                  {previewProvider && (
                    <span className="rounded-sm border border-sky-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
                      {previewProvider}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewDraft(null);
                    setPreviewInstructionId(null);
                    setPreviewProvider(null);
                  }}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-white hover:text-[#0F172A]"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  <span>Discard</span>
                </button>
              </div>

              <textarea
                value={previewDraft}
                onChange={(e) => setPreviewDraft(e.target.value)}
                rows={3}
                disabled={isBusy}
                aria-label="Editable AI draft preview"
                className="min-h-[84px] w-full rounded-sm border border-sky-200 bg-white px-3 py-2 text-[16px] leading-snug text-[#0F172A] focus:border-[#0F172A] focus:outline-none focus:ring-1 focus:ring-[#0F172A]"
              />

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void handleSendApprovedDraft()}
                  disabled={isBusy || !previewDraft.trim()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-sm bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:pointer-events-none disabled:opacity-50"
                >
                  {busyAction === 'send_draft' ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                  ) : (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Send Approved Draft</span>
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void handlePreviewDraft()}
              disabled={isBusy || !shorthandText.trim()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-sm border border-[#E2E8F0] bg-white px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50"
            >
              {busyAction === 'preview' ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Preview AI Draft</span>
            </button>

            <button
              type="button"
              onClick={() => void handlePolishAndSend()}
              disabled={isBusy || !shorthandText.trim()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-sm bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:pointer-events-none disabled:opacity-50"
            >
              {busyAction === 'polish' ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Polish &amp; Send</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: Send Exact Words (Direct) */}
      {activeTab === 'direct' && (
        <div className="space-y-2.5">
          <p className="text-[11px] text-slate-600">
            Delivered verbatim to the customer under <strong>Owner Direct</strong>{' '}
            without AI rewriting.
          </p>
          <textarea
            value={directText}
            onChange={(e) => setDirectText(e.target.value)}
            rows={3}
            disabled={isBusy}
            placeholder="Write the exact message to deliver to the customer..."
            aria-label="Direct verbatim reply to customer"
            className="min-h-[84px] w-full rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[16px] leading-snug text-[#0F172A] placeholder:text-slate-400 focus:border-[#0F172A] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0F172A] disabled:opacity-60"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleSendDirect()}
              disabled={isBusy || !directText.trim()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-sm bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:pointer-events-none disabled:opacity-50"
            >
              {busyAction === 'direct' ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Send Exact Words</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: Internal Team Note */}
      {activeTab === 'internal_note' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-sm border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
              <Lock className="h-3 w-3" aria-hidden="true" />
              <span>Hidden from customer &amp; Realtime public feed</span>
            </span>
            <span className="text-[11px] text-slate-500">
              Only visible to Giftology admin staff inside this thread.
            </span>
          </div>

          <textarea
            value={internalNoteText}
            onChange={(e) => setInternalNoteText(e.target.value)}
            rows={3}
            disabled={isBusy}
            placeholder="Add private handoff context, courier details, or refund notes..."
            aria-label="Private internal team note"
            className="min-h-[84px] w-full rounded-sm border border-dashed border-amber-300 bg-amber-50/40 px-3 py-2 text-[16px] leading-snug text-[#0F172A] placeholder:text-slate-400 focus:border-amber-700 focus:bg-white focus:outline-none focus:ring-1 focus:ring-amber-700 disabled:opacity-60"
          />

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleSaveInternalNote()}
              disabled={isBusy || !internalNoteText.trim()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-sm bg-amber-700 px-4 text-xs font-semibold text-white hover:bg-amber-800 disabled:pointer-events-none disabled:opacity-50"
            >
              {busyAction === 'internal_note' ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Save Internal Note</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

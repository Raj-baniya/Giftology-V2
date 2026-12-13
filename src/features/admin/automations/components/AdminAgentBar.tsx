import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Bot,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import { useVisualViewport } from '@/lib/useVisualViewport';
import {
  clarifyAutomationIntent,
  compileAndDryRunAutomation,
  getTelegramAgentSession,
  runOnceAutomation,
  saveAutomation,
} from '@/services/admin/adminAutomationService';
import type {
  ClarificationAnswers,
  ClarificationAnswerValue,
  ClarificationQuestion,
  ClarifyAutomationResponse,
  CompileAndDryRunResponse,
  RunAutomationResponse,
} from '../lib/automationSchemas';
import { ClarificationInterviewForm } from './ClarificationInterviewForm';
import { DryRunPreviewCard } from './DryRunPreviewCard';

export interface AdminAgentTriggerButtonProps {
  onClick: () => void;
  className?: string;
}

/**
 * Compact header trigger button for opening the Phase 5C AI Ops Agent Bar (Cmd+J).
 */
export function AdminAgentTriggerButton({
  onClick,
  className = '',
}: AdminAgentTriggerButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        'inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A] transition-colors hover:border-slate-300 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Bot className="h-3.5 w-3.5 text-slate-700" aria-hidden="true" />
      <span>AI Ops</span>
      <kbd className="hidden sm:inline-flex rounded border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500">
        ⌘J
      </kbd>
    </button>
  );
}

export interface AdminAgentBarProps {
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  resumeTelegramSessionId?: string | null;
  onAutomationChanged?: () => void;
}

type AgentStage = 'intent' | 'clarify' | 'preview';

interface QuickStarterChip {
  label: string;
  prompt: string;
}

const QUICK_STARTER_CHIPS: readonly QuickStarterChip[] = [
  {
    label: 'Auto-tag products for Gift Finder',
    prompt:
      'Auto-tag active products for Gift Finder occasions and relationships where tags are missing',
  },
  {
    label: 'Slow-mover weekend discount',
    prompt:
      'Discount slow-moving variants with low 30-day sales every weekend while protecting our minimum INR price floor',
  },
  {
    label: 'Pause seasonal items automatically',
    prompt:
      'Pause seasonal gift items automatically on schedule and notify ops when toggled',
  },
  {
    label: 'Daily 9 PM orders & support digest',
    prompt:
      'Send a daily 9:00 PM IST summary of sales KPIs, pending proofs, and open support escalations',
  },
  {
    label: 'Auto-fill missing SEO metadata',
    prompt:
      'Auto-fill missing SEO titles, meta descriptions, and Gift Finder tags for active products',
  },
];

function buildInitialAnswers(
  questions: ClarificationQuestion[],
  existing: ClarificationAnswers = {},
): ClarificationAnswers {
  const next: ClarificationAnswers = { ...existing };

  for (const question of questions) {
    if (next[question.id] !== undefined) {
      continue;
    }
    switch (question.type) {
      case 'single_select':
        next[question.id] =
          question.defaultValue ?? question.options[0]?.value ?? '';
        break;
      case 'multi_select':
        next[question.id] = question.defaultValue ?? [];
        break;
      case 'number_input':
        next[question.id] =
          question.defaultValue ?? question.min ?? 0;
        break;
      case 'schedule_picker':
        next[question.id] = question.defaultValue ?? '0 21 * * *';
        break;
      case 'toggle':
        next[question.id] = question.defaultValue ?? false;
        break;
    }
  }

  return next;
}

export function AdminAgentBar({
  isOpen,
  onOpen,
  onClose,
  resumeTelegramSessionId,
  onAutomationChanged,
}: AdminAgentBarProps) {
  const { role } = useAuth();
  const { showToast } = useToast();
  const { keyboardOffset } = useVisualViewport();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [stage, setStage] = useState<AgentStage>('intent');
  const [prompt, setPrompt] = useState('');
  const [clarifyState, setClarifyState] =
    useState<ClarifyAutomationResponse | null>(null);
  const [answers, setAnswers] = useState<ClarificationAnswers>({});
  const [followupRound, setFollowupRound] = useState(0);
  const [compiled, setCompiled] = useState<CompileAndDryRunResponse | null>(
    null,
  );
  const [lastRunResult, setLastRunResult] =
    useState<RunAutomationResponse | null>(null);

  const [isLoadingClarify, setIsLoadingClarify] = useState(false);
  const [isCompiling, setIsCompiling] = useState(false);
  const [isRunningOnce, setIsRunningOnce] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!resumeTelegramSessionId) return;
    let active = true;
    void getTelegramAgentSession(resumeTelegramSessionId).then((session) => {
      if (!active || !session) return;
      setPrompt(session.raw_prompt);
      if (session.questions.length > 0) {
        setClarifyState({
          questions: session.questions,
          needs_followup: false,
          followup_hint: 'Resumed directly from your Telegram Bot session.',
          intent_summary: session.raw_prompt,
          suggested_name: session.raw_prompt.slice(0, 48),
          used_fallback: false,
        });
        setAnswers(buildInitialAnswers(session.questions, session.answers));
        setStage('clarify');
      } else {
        setStage('intent');
      }
      onOpen();
    });
    return () => {
      active = false;
    };
  }, [resumeTelegramSessionId, onOpen]);

  useEffect(() => {
    if (isOpen && stage === 'intent') {
      const timer = window.setTimeout(() => {
        textareaRef.current?.focus();
      }, 30);
      return () => {
        window.clearTimeout(timer);
      };
    }
    return undefined;
  }, [isOpen, stage]);

  const resetWorkflow = useCallback(() => {
    setStage('intent');
    setPrompt('');
    setClarifyState(null);
    setAnswers({});
    setFollowupRound(0);
    setCompiled(null);
    setLastRunResult(null);
    setErrorBanner(null);
  }, []);

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  const startClarification = useCallback(
    async (
      rawPrompt: string,
      priorAnswers?: ClarificationAnswers,
      nextRound = 0,
    ) => {
      const trimmed = rawPrompt.trim();
      if (trimmed.length < 4) {
        setErrorBanner(
          'Describe the automation task in a few words (at least 4 characters).',
        );
        return;
      }

      setErrorBanner(null);
      setIsLoadingClarify(true);
      setPrompt(trimmed);

      try {
        const response = await clarifyAutomationIntent({
          prompt: trimmed,
          priorAnswers,
          followupRound: nextRound,
        });
        setClarifyState(response);
        setAnswers((prev) =>
          buildInitialAnswers(
            response.questions,
            nextRound > 0 ? prev : {},
          ),
        );
        setFollowupRound(nextRound);
        setCompiled(null);
        setLastRunResult(null);
        setStage('clarify');
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to analyze automation intent.';
        setErrorBanner(message);
        showToast({
          title: 'Clarification failed',
          description: message,
          variant: 'error',
        });
      } finally {
        setIsLoadingClarify(false);
      }
    },
    [showToast],
  );

  const handleIntentSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void startClarification(prompt);
  };

  const handleAnswerChange = useCallback(
    (questionId: string, value: ClarificationAnswerValue) => {
      setAnswers((prev) => ({ ...prev, [questionId]: value }));
    },
    [],
  );

  const handleClarifySubmit = useCallback(async () => {
    if (!clarifyState) return;

    if (clarifyState.needs_followup && followupRound < 1) {
      await startClarification(prompt, answers, 1);
      return;
    }

    setErrorBanner(null);
    setIsCompiling(true);
    setLastRunResult(null);

    try {
      const result = await compileAndDryRunAutomation({
        prompt,
        answers,
        suggestedName: clarifyState.suggested_name,
      });
      setCompiled(result);
      setStage('preview');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to compile automation recipe.';
      setErrorBanner(message);
      showToast({
        title: 'Dry-run compilation failed',
        description: message,
        variant: 'error',
      });
    } finally {
      setIsCompiling(false);
    }
  }, [answers, clarifyState, followupRound, prompt, showToast, startClarification]);

  const handleRunOnce = useCallback(async () => {
    if (!compiled) return;
    setErrorBanner(null);
    setIsRunningOnce(true);

    try {
      const result = await runOnceAutomation({
        recipe: compiled.recipe,
        approveBlastRadius:
          role === 'super_admin' && compiled.preview.blast_radius_exceeded,
      });
      setLastRunResult(result);
      onAutomationChanged?.();
      showToast({
        title:
          result.status === 'awaiting_approval'
            ? 'Run queued for Super Admin approval'
            : 'Automation run complete',
        description: result.message,
        variant:
          result.status === 'failed'
            ? 'error'
            : result.status === 'awaiting_approval'
              ? 'default'
              : 'success',
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Automation execution failed.';
      setErrorBanner(message);
      showToast({
        title: 'Execution failed',
        description: message,
        variant: 'error',
      });
    } finally {
      setIsRunningOnce(false);
    }
  }, [compiled, onAutomationChanged, role, showToast]);

  const handleSave = useCallback(
    async (status: 'active' | 'paused') => {
      if (!compiled) return;
      setErrorBanner(null);
      setIsSaving(true);

      try {
        await saveAutomation({
          recipe: compiled.recipe,
          status,
          naturalPrompt: prompt,
          clarificationAnswers: answers,
        });
        onAutomationChanged?.();
        showToast({
          title:
            status === 'active'
              ? 'Automation saved & activated'
              : 'Saved as paused draft',
          description: `${compiled.recipe.name} (${compiled.preview.trigger_summary})`,
          variant: 'success',
        });
        resetWorkflow();
        onClose();
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to save automation.';
        setErrorBanner(message);
        showToast({
          title: 'Save failed',
          description: message,
          variant: 'error',
        });
      } finally {
        setIsSaving(false);
      }
    },
    [
      answers,
      compiled,
      onAutomationChanged,
      onClose,
      prompt,
      resetWorkflow,
      showToast,
    ],
  );

  if (!isOpen) {
    return null;
  }

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Giftology AI Operations Agent"
      data-agent-open={isOpen ? 'true' : 'false'}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-[1px] md:items-center md:p-4"
    >
      <div
        style={
          keyboardOffset > 0
            ? { paddingBottom: `${keyboardOffset}px` }
            : undefined
        }
        className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#F8FAFC] text-[#0F172A] shadow-2xl md:h-auto md:max-h-[88dvh] md:max-w-3xl md:rounded-lg md:border md:border-[#E2E8F0]"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E2E8F0] bg-white px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#0F172A] text-white">
              <Bot className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-semibold text-[#0F172A]">
                  AI Ops Agent
                </h2>
                <span className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500">
                  IST · Safe Mode
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-500">
                Natural language → structured questions → dry-run preview
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {stage !== 'intent' && (
              <button
                type="button"
                onClick={resetWorkflow}
                className="min-h-[36px] rounded-md border border-[#E2E8F0] bg-white px-2.5 text-[11px] font-medium text-slate-600 hover:bg-[#F8FAFC]"
              >
                New Task
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close AI Agent Bar"
              className="flex min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] items-center justify-center rounded-md border border-[#E2E8F0] bg-white text-slate-600 hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* 3-Stage Stepper */}
        <div className="flex shrink-0 items-center gap-2 border-b border-[#E2E8F0] bg-white px-4 py-2 text-[11px] font-medium">
          {(
            [
              { key: 'intent', label: '1. Intent' },
              { key: 'clarify', label: '2. Clarify' },
              { key: 'preview', label: '3. Dry-Run Preview' },
            ] as const
          ).map((step, idx) => {
            const active = stage === step.key;
            return (
              <div key={step.key} className="flex items-center gap-2">
                {idx > 0 && <span className="text-slate-300">/</span>}
                <span
                  className={[
                    'rounded px-2 py-0.5',
                    active
                      ? 'bg-[#0F172A] font-semibold text-white'
                      : 'text-slate-500',
                  ].join(' ')}
                >
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {errorBanner && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-800"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{errorBanner}</span>
            </div>
          )}

          {/* Stage 1: Intent Capture */}
          {stage === 'intent' && (
            <form onSubmit={handleIntentSubmit} className="space-y-4">
              <div className="rounded-md border border-[#E2E8F0] bg-white p-4">
                <label
                  htmlFor="admin-agent-intent-input"
                  className="block text-sm font-semibold text-[#0F172A]"
                >
                  What repetitive task should I automate for you?
                </label>
                <p className="mt-1 text-xs text-slate-500">
                  Describe the catalog, pricing, order, support, or digest workflow in plain English. We will ask 3–6 quick questions and simulate every change before running.
                </p>

                <textarea
                  ref={textareaRef}
                  id="admin-agent-intent-input"
                  rows={4}
                  value={prompt}
                  disabled={isLoadingClarify}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="e.g. Every Friday at 6 PM IST, discount mugs with fewer than 2 orders in the last 30 days by 15%, never below ₹450..."
                  className="mt-3 w-full resize-y rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[16px] sm:text-sm text-[#0F172A] placeholder:text-slate-400 focus:border-[#0F172A] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0F172A]"
                />

                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-[11px] text-slate-500">
                    All writes are allowlisted, snapshot-backed, and blast-radius guarded (&gt;50 rows requires Super Admin).
                  </span>

                  <button
                    type="submit"
                    disabled={isLoadingClarify || prompt.trim().length < 4}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[#0F172A] px-5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] focus-visible:ring-offset-2 disabled:opacity-50"
                  >
                    {isLoadingClarify ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>Clarify &amp; Build Recipe</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Quick Starter Automations
                </p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_STARTER_CHIPS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      disabled={isLoadingClarify}
                      onClick={() => void startClarification(chip.prompt)}
                      className="min-h-[44px] sm:min-h-[36px] rounded-md border border-[#E2E8F0] bg-white px-3 py-1.5 text-left text-xs font-medium text-[#0F172A] transition-colors hover:border-[#0F172A] hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] disabled:opacity-50"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            </form>
          )}

          {/* Stage 2: Structured Clarification Interview */}
          {stage === 'clarify' && clarifyState && (
            <ClarificationInterviewForm
              questions={clarifyState.questions}
              answers={answers}
              onChangeAnswer={handleAnswerChange}
              onSubmit={() => void handleClarifySubmit()}
              onBack={() => setStage('intent')}
              intentSummary={clarifyState.intent_summary}
              followupHint={clarifyState.followup_hint}
              needsFollowup={clarifyState.needs_followup}
              followupRound={followupRound}
              isSubmitting={isLoadingClarify || isCompiling}
              usedFallback={clarifyState.used_fallback}
            />
          )}

          {/* Stage 3: Dry-Run Preview & Action Controls */}
          {stage === 'preview' && compiled && (
            <DryRunPreviewCard
              recipe={compiled.recipe}
              preview={compiled.preview}
              actorRole={role}
              isRunning={isRunningOnce}
              isSaving={isSaving}
              lastRunResult={lastRunResult}
              onRunOnce={() => void handleRunOnce()}
              onSaveActive={() => void handleSave('active')}
              onSavePaused={() => void handleSave('paused')}
              onRefineAnswers={() => setStage('clarify')}
            />
          )}
        </div>
      </div>
    </div>
  );

  // Keep onOpen referenced cleanly in case consumers invoke trigger helpers via controller
  void onOpen;

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}

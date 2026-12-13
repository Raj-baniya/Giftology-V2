import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Loader2,
  Minus,
  Plus,
  Sparkles,
} from 'lucide-react';
import type {
  ClarificationAnswers,
  ClarificationAnswerValue,
  ClarificationQuestion,
} from '../lib/automationSchemas';
import { SchedulePickerInput } from './SchedulePickerInput';

export interface ClarificationInterviewFormProps {
  questions: ClarificationQuestion[];
  answers: ClarificationAnswers;
  onChangeAnswer: (questionId: string, value: ClarificationAnswerValue) => void;
  onSubmit: () => void;
  onBack?: () => void;
  intentSummary?: string;
  followupHint?: string | null;
  needsFollowup?: boolean;
  followupRound?: number;
  isSubmitting?: boolean;
  usedFallback?: boolean;
}

export function ClarificationInterviewForm({
  questions,
  answers,
  onChangeAnswer,
  onSubmit,
  onBack,
  intentSummary,
  followupHint,
  needsFollowup = false,
  followupRound = 0,
  isSubmitting = false,
  usedFallback = false,
}: ClarificationInterviewFormProps) {
  const [validationError, setValidationError] = useState<string | null>(null);

  const validateAndSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    for (const q of questions) {
      const answer = answers[q.id];
      if (q.required) {
        if (answer === undefined || answer === null || answer === '') {
          setValidationError(`Please complete "${q.label}" before continuing.`);
          return;
        }
        if (q.type === 'multi_select' && (!Array.isArray(answer) || answer.length === 0)) {
          setValidationError(`Please select at least one option for "${q.label}".`);
          return;
        }
      }

      if (q.type === 'number_input' && typeof answer === 'number') {
        if (!Number.isFinite(answer)) {
          setValidationError(`Please enter a valid number for "${q.label}".`);
          return;
        }
        if (q.min !== undefined && answer < q.min) {
          setValidationError(`"${q.label}" must be at least ${q.min} ${q.unit}.`);
          return;
        }
        if (q.max !== undefined && answer > q.max) {
          setValidationError(`"${q.label}" must be at most ${q.max} ${q.unit}.`);
          return;
        }
      }
    }

    setValidationError(null);
    onSubmit();
  };

  return (
    <form onSubmit={validateAndSubmit} className="space-y-4">
      {intentSummary && (
        <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Understood Automation Scope
            </span>
            {usedFallback && (
              <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                Offline Template Mode
              </span>
            )}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[#0F172A]">
            {intentSummary}
          </p>
        </div>
      )}

      {(followupHint || (needsFollowup && followupRound < 1)) && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-md border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-950"
        >
          <Sparkles
            className="mt-0.5 h-4 w-4 shrink-0 text-indigo-700"
            aria-hidden="true"
          />
          <div>
            <p className="font-semibold">
              {followupRound >= 1
                ? 'Final refinement details'
                : 'Clarification pass'}
            </p>
            <p className="mt-0.5 text-indigo-900">
              {followupHint ??
                'Confirm these parameters so we can compile a safe dry-run preview.'}
            </p>
          </div>
        </div>
      )}

      {validationError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{validationError}</span>
        </div>
      )}

      <div className="space-y-3.5">
        {questions.map((question, index) => {
          const currentValue = answers[question.id];

          return (
            <fieldset
              key={question.id}
              className="rounded-md border border-[#E2E8F0] bg-white p-3.5"
            >
              <legend className="px-1 text-xs font-semibold text-[#0F172A]">
                <span className="mr-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                  {String(index + 1).padStart(2, '0')}
                </span>
                {question.label}
                {question.required && (
                  <span className="ml-1 text-rose-600" aria-hidden="true">
                    *
                  </span>
                )}
              </legend>

              {question.helpText && (
                <p className="mt-1 text-xs text-slate-500">
                  {question.helpText}
                </p>
              )}

              <div className="mt-2.5">
                {question.type === 'single_select' && (
                  <div className="flex flex-wrap gap-2">
                    {question.options.map((opt) => {
                      const active = currentValue === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={isSubmitting}
                          aria-pressed={active}
                          onClick={() => onChangeAnswer(question.id, opt.value)}
                          className={[
                            'min-h-[44px] sm:min-h-[38px] rounded-md border px-3 py-2 text-left transition-colors',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]',
                            active
                              ? 'border-[#0F172A] bg-[#0F172A] text-white'
                              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:border-slate-300 hover:bg-white',
                          ].join(' ')}
                        >
                          <span className="block text-xs font-semibold">
                            {opt.label}
                          </span>
                          {opt.description && (
                            <span
                              className={[
                                'mt-0.5 block text-[11px]',
                                active ? 'text-slate-200' : 'text-slate-500',
                              ].join(' ')}
                            >
                              {opt.description}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {question.type === 'multi_select' && (
                  <div className="flex flex-wrap gap-2">
                    {question.options.map((opt) => {
                      const selectedList = Array.isArray(currentValue)
                        ? currentValue
                        : [];
                      const checked = selectedList.includes(opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={isSubmitting}
                          aria-pressed={checked}
                          onClick={() => {
                            const next = checked
                              ? selectedList.filter((item) => item !== opt.value)
                              : [...selectedList, opt.value];
                            onChangeAnswer(question.id, next);
                          }}
                          className={[
                            'inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]',
                            checked
                              ? 'border-[#0F172A] bg-[#0F172A] text-white'
                              : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-700 hover:border-slate-300 hover:bg-white',
                          ].join(' ')}
                        >
                          <span
                            aria-hidden="true"
                            className={[
                              'flex h-4 w-4 items-center justify-center rounded border text-[10px]',
                              checked
                                ? 'border-white bg-white text-[#0F172A]'
                                : 'border-slate-300 bg-white text-transparent',
                            ].join(' ')}
                          >
                            <Check className="h-3 w-3" />
                          </span>
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {question.type === 'number_input' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC]">
                      <button
                        type="button"
                        disabled={
                          isSubmitting ||
                          (question.min !== undefined &&
                            Number(currentValue ?? question.defaultValue ?? 0) <=
                              question.min)
                        }
                        aria-label={`Decrease ${question.label}`}
                        onClick={() => {
                          const step = question.step ?? 1;
                          const curr =
                            typeof currentValue === 'number'
                              ? currentValue
                              : question.defaultValue ?? question.min ?? 0;
                          const next = curr - step;
                          const clamped =
                            question.min !== undefined
                              ? Math.max(question.min, next)
                              : next;
                          onChangeAnswer(question.id, clamped);
                        }}
                        className="flex min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] items-center justify-center border-r border-[#E2E8F0] text-slate-700 hover:bg-white disabled:opacity-40"
                      >
                        <Minus className="h-4 w-4" aria-hidden="true" />
                      </button>

                      <input
                        id={`clarify-num-${question.id}`}
                        type="number"
                        inputMode="decimal"
                        disabled={isSubmitting}
                        min={question.min}
                        max={question.max}
                        step={question.step ?? 1}
                        value={
                          typeof currentValue === 'number'
                            ? currentValue
                            : question.defaultValue ?? ''
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            onChangeAnswer(
                              question.id,
                              question.min ?? question.defaultValue ?? 0,
                            );
                            return;
                          }
                          const parsed = Number(raw);
                          if (Number.isFinite(parsed)) {
                            onChangeAnswer(question.id, parsed);
                          }
                        }}
                        className="min-h-[44px] sm:min-h-[38px] w-28 bg-white px-3 text-center text-[16px] sm:text-sm font-semibold tabular-nums text-[#0F172A] focus:outline-none"
                      />

                      <button
                        type="button"
                        disabled={
                          isSubmitting ||
                          (question.max !== undefined &&
                            Number(currentValue ?? question.defaultValue ?? 0) >=
                              question.max)
                        }
                        aria-label={`Increase ${question.label}`}
                        onClick={() => {
                          const step = question.step ?? 1;
                          const curr =
                            typeof currentValue === 'number'
                              ? currentValue
                              : question.defaultValue ?? question.min ?? 0;
                          const next = curr + step;
                          const clamped =
                            question.max !== undefined
                              ? Math.min(question.max, next)
                              : next;
                          onChangeAnswer(question.id, clamped);
                        }}
                        className="flex min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] items-center justify-center border-l border-[#E2E8F0] text-slate-700 hover:bg-white disabled:opacity-40"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    <span className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-semibold text-slate-700">
                      {question.unit}
                    </span>

                    {(question.min !== undefined || question.max !== undefined) && (
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {question.min !== undefined ? `Min ${question.min}` : ''}
                        {question.min !== undefined && question.max !== undefined
                          ? ' · '
                          : ''}
                        {question.max !== undefined ? `Max ${question.max}` : ''}
                      </span>
                    )}
                  </div>
                )}

                {question.type === 'schedule_picker' && (
                  <SchedulePickerInput
                    id={`clarify-schedule-${question.id}`}
                    disabled={isSubmitting}
                    value={
                      typeof currentValue === 'string'
                        ? currentValue
                        : question.defaultValue ?? '0 21 * * *'
                    }
                    onChange={(cron) => onChangeAnswer(question.id, cron)}
                  />
                )}

                {question.type === 'toggle' && (
                  <div className="flex items-center justify-between gap-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
                    <span className="text-xs font-medium text-slate-700">
                      {Boolean(currentValue) ? 'Enabled' : 'Disabled'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(currentValue)}
                      disabled={isSubmitting}
                      onClick={() =>
                        onChangeAnswer(question.id, !Boolean(currentValue))
                      }
                      className={[
                        'relative inline-flex min-h-[30px] w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] focus-visible:ring-offset-2',
                        Boolean(currentValue) ? 'bg-[#0F172A]' : 'bg-slate-300',
                      ].join(' ')}
                    >
                      <span
                        aria-hidden="true"
                        className={[
                          'pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow transition-transform',
                          Boolean(currentValue) ? 'translate-x-5' : 'translate-x-0',
                        ].join(' ')}
                      />
                    </button>
                  </div>
                )}
              </div>
            </fieldset>
          );
        })}
      </div>

      <div className="flex flex-col-reverse gap-2 border-t border-[#E2E8F0] pt-3 sm:flex-row sm:items-center sm:justify-between">
        {onBack ? (
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-4 text-xs font-medium text-slate-700 hover:bg-[#F8FAFC] disabled:opacity-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Edit Prompt</span>
          </button>
        ) : (
          <div />
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[#0F172A] px-5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] focus-visible:ring-offset-2 disabled:opacity-50"
        >
          {isSubmitting && (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          )}
          <span>
            {needsFollowup && followupRound < 1
              ? 'Continue Refinement'
              : 'Compile & Preview Dry Run'}
          </span>
        </button>
      </div>
    </form>
  );
}

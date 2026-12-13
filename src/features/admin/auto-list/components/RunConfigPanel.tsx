import { Cpu, Film, Palette, ShieldCheck, Sparkles } from 'lucide-react';
import { Badge, Button } from '@/design-system';
import {
  BACKDROP_HEX,
  type BackdropPreset,
  type StudioProcessingMode,
} from '../lib/localStudioEngine';

export type ShowcaseVideoDuration = 0 | 5 | 8 | 10 | 15;

export interface RunConfigValue {
  processingMode: StudioProcessingMode;
  backdrop: BackdropPreset;
  videoDurationSec: ShowcaseVideoDuration;
}

export interface RunConfigPanelProps {
  value: RunConfigValue;
  onChange: (next: RunConfigValue) => void;
  remainingBudgetUsd?: number | null;
  monthlyCapUsd?: number | null;
  stagedGroupCount?: number;
  missingPriceCount?: number;
  isProcessing?: boolean;
  onStartRun?: () => void;
  startButtonLabel?: string;
  className?: string;
}

const PROCESSING_MODES: ReadonlyArray<{
  id: StudioProcessingMode;
  title: string;
  subtitle: string;
  costTag: string;
}> = [
  {
    id: 'free_local',
    title: 'Free Local Studio ($0)',
    subtitle:
      'In-browser WASM/WebGPU segmentation + 4:5 shadow. Preserves engraved text, logos & geometry.',
    costTag: '$0.00 / batch',
  },
  {
    id: 'ai_editorial',
    title: 'AI Editorial Studio (API)',
    subtitle:
      'Server-side contextual lifestyle backdrops via Edge Function, gated by FinOps monthly cap.',
    costTag: 'FinOps Gated',
  },
  {
    id: 'keep_original',
    title: 'Keep Original (4:5)',
    subtitle:
      'Retains original studio lighting with 4:5 canvas padding and gentle tonal normalization only.',
    costTag: '$0.00 / batch',
  },
];

const BACKDROP_PRESETS: ReadonlyArray<{
  id: BackdropPreset;
  label: string;
  note: string;
}> = [
  {
    id: 'warm_alabaster',
    label: 'Warm Alabaster',
    note: 'Giftology Standard',
  },
  {
    id: 'studio_white',
    label: 'Crisp Studio White',
    note: 'High Contrast',
  },
  {
    id: 'soft_linen',
    label: 'Soft Linen',
    note: 'Editorial Warmth',
  },
];

const VIDEO_DURATIONS: ReadonlyArray<{
  value: ShowcaseVideoDuration;
  label: string;
}> = [
  { value: 0, label: 'Off' },
  { value: 5, label: '5s' },
  { value: 8, label: '8s' },
  { value: 10, label: '10s' },
  { value: 15, label: '15s' },
];

/**
 * Industrial Slate "Ask Owner First" Run Configuration Panel.
 * Enforces explicit operator consent over Studio Mode ($0 Local vs FinOps-capped API),
 * standardized 4:5 backdrop hex, and optional $0 Ken Burns MP4 generation.
 */
export function RunConfigPanel({
  value,
  onChange,
  remainingBudgetUsd = null,
  monthlyCapUsd = null,
  stagedGroupCount = 0,
  missingPriceCount = 0,
  isProcessing = false,
  onStartRun,
  startButtonLabel = 'Process Batch into Draft Queue',
  className = '',
}: RunConfigPanelProps) {
  const budgetExhausted =
    remainingBudgetUsd !== null && remainingBudgetUsd <= 0;

  return (
    <section
      aria-label="Run Configuration — Ask Owner First"
      className={[
        'rounded-sm border border-slate-800 bg-slate-900 text-slate-100 shadow-sm',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* Industrial Slate Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/70 px-4 py-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-100">
            Ask Owner First · Run Configuration
          </h2>
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px]">
          {remainingBudgetUsd !== null ? (
            <span
              className={[
                'rounded-sm border px-2 py-0.5 tabular-nums',
                budgetExhausted
                  ? 'border-amber-500/40 bg-amber-950/50 text-amber-300'
                  : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300',
              ].join(' ')}
            >
              FinOps Cap: ${remainingBudgetUsd.toFixed(2)}
              {monthlyCapUsd !== null ? ` / $${monthlyCapUsd.toFixed(2)}` : ''}{' '}
              left
            </span>
          ) : (
            <span className="rounded-sm border border-slate-700 bg-slate-800 px-2 py-0.5 text-slate-300">
              FinOps Ledger Ready
            </span>
          )}
        </div>
      </div>

      <div className="space-y-5 p-4">
        {/* 1. Image Processing Mode */}
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <Cpu className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>1. Image Processing Mode (4:5 · 1200×1500 WebP)</span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-3">
            {PROCESSING_MODES.map((mode) => {
              const isActive = value.processingMode === mode.id;
              const showExhaustedWarning =
                mode.id === 'ai_editorial' && budgetExhausted;

              return (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() =>
                    onChange({
                      ...value,
                      processingMode: mode.id,
                    })
                  }
                  className={[
                    'flex min-h-[44px] flex-col justify-between rounded-sm border p-3 text-left transition-colors',
                    isActive
                      ? 'border-amber-400 bg-slate-800/90 ring-1 ring-amber-400/70'
                      : 'border-slate-700/80 bg-slate-950/40 hover:border-slate-600 hover:bg-slate-800/40',
                  ].join(' ')}
                >
                  <div className="flex w-full items-start justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-sm font-medium text-slate-50">
                      {mode.id === 'ai_editorial' && (
                        <Sparkles
                          className="h-3.5 w-3.5 text-amber-300"
                          aria-hidden="true"
                        />
                      )}
                      {mode.title}
                    </span>
                    <span className="shrink-0 rounded-sm bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      {mode.id === 'ai_editorial' && remainingBudgetUsd !== null
                        ? `$${remainingBudgetUsd.toFixed(2)} cap`
                        : mode.costTag}
                    </span>
                  </div>

                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    {mode.subtitle}
                  </p>

                  {showExhaustedWarning && (
                    <p className="mt-2 font-mono text-[11px] text-amber-300">
                      Monthly cap reached — degrades safely to Free Local
                      Studio.
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Backdrop Preset + 3. Showcase Video */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
              <Palette className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>2. Studio Backdrop Preset</span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {BACKDROP_PRESETS.map((preset) => {
                const isActive = value.backdrop === preset.id;
                const hex = BACKDROP_HEX[preset.id];

                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() =>
                      onChange({
                        ...value,
                        backdrop: preset.id,
                      })
                    }
                    className={[
                      'flex min-h-[44px] items-center gap-2.5 rounded-sm border px-3 py-2 text-left transition-colors',
                      isActive
                        ? 'border-amber-400 bg-slate-800 ring-1 ring-amber-400/70'
                        : 'border-slate-700/80 bg-slate-950/40 hover:border-slate-600',
                    ].join(' ')}
                  >
                    <span
                      className="h-6 w-6 shrink-0 rounded-sm border border-slate-500/60"
                      style={{ backgroundColor: hex }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium text-slate-100">
                        {preset.label}
                      </span>
                      <span className="block font-mono text-[10px] text-slate-400">
                        {hex}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-300">
              <span className="flex items-center gap-2">
                <Film className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>3. Showcase Video ($0 Ken Burns MP4)</span>
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                yuv420p · 0.5s crossfade
              </span>
            </div>

            <div
              role="group"
              aria-label="Showcase video duration"
              className="grid grid-cols-5 gap-1.5"
            >
              {VIDEO_DURATIONS.map((opt) => {
                const isActive = value.videoDurationSec === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() =>
                      onChange({
                        ...value,
                        videoDurationSec: opt.value,
                      })
                    }
                    className={[
                      'min-h-[44px] rounded-sm border px-2 py-2 font-mono text-xs font-medium transition-colors',
                      isActive
                        ? 'border-amber-400 bg-amber-400 text-slate-950'
                        : 'border-slate-700/80 bg-slate-950/40 text-slate-200 hover:border-slate-600',
                    ].join(' ')}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Action Footer */}
        {onStartRun && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
              <Badge variant="subtle" className="border-slate-700 bg-slate-800 text-slate-200">
                {stagedGroupCount}{' '}
                {stagedGroupCount === 1 ? 'product' : 'products'} staged
              </Badge>
              {missingPriceCount > 0 && (
                <Badge variant="brand">
                  {missingPriceCount} without price → stages as needs_input
                </Badge>
              )}
            </div>

            <Button
              variant="primary"
              size="md"
              disabled={stagedGroupCount === 0 || isProcessing}
              isLoading={isProcessing}
              onClick={onStartRun}
            >
              {startButtonLabel}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

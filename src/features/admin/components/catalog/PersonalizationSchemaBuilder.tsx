import { useState } from 'react';
import { Eye, Image as ImageIcon, MessageSquare, Sparkles, Type } from 'lucide-react';
import { Badge, Button, Input } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import type { PersonalizationSchemaConfig } from '@/lib/personalizationSchema';

export interface PersonalizationSchemaBuilderProps {
  value: PersonalizationSchemaConfig;
  onChange: (next: PersonalizationSchemaConfig) => void;
  onSaveSchema?: () => void;
  isSaving?: boolean;
  readOnly?: boolean;
}

const ENGRAVING_STYLES: Array<{
  id: NonNullable<PersonalizationSchemaConfig['engraving_style']>;
  label: string;
  hint: string;
}> = [
  { id: 'laser_wood', label: 'Laser Wood Etch', hint: 'Warm natural burn on walnut/bamboo' },
  { id: 'gold_foil', label: 'Gold Foil Stamp', hint: 'Metallic foil press on leather/boxes' },
  { id: 'brass_etch', label: 'Brass Plate Etch', hint: 'Precision diamond-tip engraving' },
  { id: 'linen_stamp', label: 'Linen Blind Deboss', hint: 'Tactile deboss on cotton/linen' },
];

export function PersonalizationSchemaBuilder({
  value,
  onChange,
  onSaveSchema,
  isSaving = false,
  readOnly = false,
}: PersonalizationSchemaBuilderProps) {
  const [previewText, setPreviewText] = useState('');
  const [previewNote, setPreviewNote] = useState('');
  const [showJson, setShowJson] = useState(false);

  const update = (patch: Partial<PersonalizationSchemaConfig>) => {
    if (readOnly) return;
    onChange({ ...value, ...patch });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-sm border border-[#E2E8F0] bg-white text-[#0F172A]">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#0F172A]">
              Customer Personalization Studio
            </p>
            <p className="text-xs text-slate-600">
              Configure engraving limits, gift notes, and photo print aspect ratios shown on PDP.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowJson((prev) => !prev)}
            className="min-h-[36px] rounded-sm border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {showJson ? 'Hide JSON' : 'Inspect JSON'}
          </button>
          <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-sm border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#0F172A]">
            <input
              type="checkbox"
              checked={value.enabled}
              disabled={readOnly}
              onChange={(e) => update({ enabled: e.target.checked })}
              className="h-4 w-4 accent-[#0F172A]"
            />
            <span>{value.enabled ? 'Personalization Enabled' : 'Disabled'}</span>
          </label>
        </div>
      </div>

      {showJson && (
        <pre className="max-h-48 overflow-auto rounded-sm border border-[#E2E8F0] bg-[#0F172A] p-3 text-xs text-slate-100">
          {JSON.stringify(value, null, 2)}
        </pre>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Schema Controls */}
        <div className="space-y-4 lg:col-span-7">
          {/* Text / Recipient Engraving Section */}
          <div className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Type className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <span className="text-sm font-semibold text-[#0F172A]">
                  Recipient Name / Engraving Text
                </span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={value.supports_text}
                  disabled={readOnly || !value.enabled}
                  onChange={(e) => update({ supports_text: e.target.checked })}
                  className="h-4 w-4 accent-[#0F172A]"
                />
                <span>Enable Text Field</span>
              </label>
            </div>

            {value.supports_text && (
              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                <Input
                  label="Field Label"
                  value={value.text_label ?? 'Recipient Name / Engraving'}
                  disabled={readOnly || !value.enabled}
                  onChange={(e) => update({ text_label: e.target.value })}
                  placeholder="e.g. Monogram Initials"
                />
                <Input
                  label="Placeholder Hint"
                  value={value.text_placeholder ?? 'e.g. Aarav & Meera'}
                  disabled={readOnly || !value.enabled}
                  onChange={(e) => update({ text_placeholder: e.target.value })}
                  placeholder="Enter placeholder text"
                />
                <div>
                  <label className="block text-sm font-medium text-[#0F172A] mb-1.5">
                    Max Text Characters:{' '}
                    <span className="tabular-nums font-semibold">
                      {value.max_text_characters}
                    </span>
                  </label>
                  <input
                    type="range"
                    min={4}
                    max={120}
                    value={value.max_text_characters}
                    disabled={readOnly || !value.enabled}
                    onChange={(e) =>
                      update({ max_text_characters: Number(e.target.value) || 24 })
                    }
                    className="w-full accent-[#0F172A]"
                  />
                </div>
                <Input
                  label="Engraving Fee (₹)"
                  type="number"
                  min={0}
                  step={10}
                  value={value.engraving_fee}
                  disabled={readOnly || !value.enabled}
                  onChange={(e) =>
                    update({ engraving_fee: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
                <div className="sm:col-span-2">
                  <p className="mb-1.5 text-sm font-medium text-[#0F172A]">
                    Engraving Style
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {ENGRAVING_STYLES.map((style) => {
                      const active = value.engraving_style === style.id;
                      return (
                        <button
                          key={style.id}
                          type="button"
                          disabled={readOnly || !value.enabled}
                          onClick={() => update({ engraving_style: style.id })}
                          className={[
                            'rounded-sm border p-2.5 text-left transition-colors',
                            active
                              ? 'border-[#0F172A] bg-[#F8FAFC]'
                              : 'border-[#E2E8F0] bg-white hover:bg-slate-50',
                          ].join(' ')}
                        >
                          <p className="text-xs font-semibold text-[#0F172A]">
                            {style.label}
                          </p>
                          <p className="text-[11px] text-slate-500">{style.hint}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Gift Note Section */}
          <div className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <span className="text-sm font-semibold text-[#0F172A]">
                  Printed Gift Note Card
                </span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={value.supports_gift_note}
                  disabled={readOnly || !value.enabled}
                  onChange={(e) => update({ supports_gift_note: e.target.checked })}
                  className="h-4 w-4 accent-[#0F172A]"
                />
                <span>Allow Gift Note</span>
              </label>
            </div>
            {value.supports_gift_note && (
              <div>
                <label className="block text-sm font-medium text-[#0F172A] mb-1.5">
                  Max Note Characters:{' '}
                  <span className="tabular-nums font-semibold">
                    {value.max_note_characters}
                  </span>
                </label>
                <input
                  type="range"
                  min={40}
                  max={500}
                  step={10}
                  value={value.max_note_characters}
                  disabled={readOnly || !value.enabled}
                  onChange={(e) =>
                    update({ max_note_characters: Number(e.target.value) || 220 })
                  }
                  className="w-full accent-[#0F172A]"
                />
              </div>
            )}
          </div>

          {/* Photo Upload Section */}
          <div className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <span className="text-sm font-semibold text-[#0F172A]">
                  Customer Photo Upload
                </span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={value.supports_photo}
                  disabled={readOnly || !value.enabled}
                  onChange={(e) => update({ supports_photo: e.target.checked })}
                  className="h-4 w-4 accent-[#0F172A]"
                />
                <span>Enable Photo Upload</span>
              </label>
            </div>

            {value.supports_photo && (
              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
                <div className="sm:col-span-3">
                  <p className="mb-1.5 text-xs font-medium text-slate-700">
                    Print Crop Ratio
                  </p>
                  <div className="flex gap-2">
                    {(['1:1', '4:5'] as const).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        disabled={readOnly || !value.enabled}
                        onClick={() => update({ photo_aspect_ratio: ratio })}
                        className={[
                          'min-h-[40px] flex-1 rounded-sm border px-3 text-xs font-semibold tabular-nums transition-colors',
                          value.photo_aspect_ratio === ratio
                            ? 'border-[#0F172A] bg-[#0F172A] text-white'
                            : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-slate-50',
                        ].join(' ')}
                      >
                        {ratio === '1:1' ? '1:1 Square' : '4:5 Portrait'}
                      </button>
                    ))}
                  </div>
                </div>
                <Input
                  label="Min Width (px)"
                  type="number"
                  min={200}
                  value={value.min_photo_width}
                  disabled={readOnly || !value.enabled}
                  onChange={(e) =>
                    update({ min_photo_width: Math.max(200, Number(e.target.value) || 800) })
                  }
                />
                <Input
                  label="Min Height (px)"
                  type="number"
                  min={200}
                  value={value.min_photo_height}
                  disabled={readOnly || !value.enabled}
                  onChange={(e) =>
                    update({ min_photo_height: Math.max(200, Number(e.target.value) || 800) })
                  }
                />
                <Input
                  label="Min DPI"
                  type="number"
                  min={72}
                  value={value.min_resolution_dpi}
                  disabled={readOnly || !value.enabled}
                  onChange={(e) =>
                    update({ min_resolution_dpi: Math.max(72, Number(e.target.value) || 300) })
                  }
                />
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Storefront Preview */}
        <div className="lg:col-span-5">
          <div className="sticky top-4 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>PDP Studio Preview</span>
              </div>
              <Badge variant={value.enabled ? 'trust' : 'subtle'}>
                {value.enabled ? 'Active on PDP' : 'Off'}
              </Badge>
            </div>

            {!value.enabled ? (
              <div className="rounded-sm border border-dashed border-[#CBD5E1] bg-white p-6 text-center text-xs text-slate-500">
                Enable Personalization Studio to expose custom text, photo, or gift note inputs on the product page.
              </div>
            ) : (
              <div className="space-y-3 rounded-sm border border-[#E2E8F0] bg-white p-3.5">
                {value.supports_text && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#0F172A]">
                        {value.text_label || 'Recipient Name / Engraving'}
                      </span>
                      <span className="tabular-nums text-slate-500">
                        {previewText.length}/{value.max_text_characters}
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={value.max_text_characters}
                      value={previewText}
                      onChange={(e) => setPreviewText(e.target.value)}
                      placeholder={value.text_placeholder || 'Type to test character limit...'}
                      className="min-h-[40px] w-full rounded-sm border border-[#E2E8F0] px-3 text-sm text-[#0F172A]"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>
                        Style:{' '}
                        {ENGRAVING_STYLES.find((s) => s.id === value.engraving_style)?.label ??
                          'Standard'}
                      </span>
                      {value.engraving_fee > 0 && (
                        <span className="tabular-nums font-medium text-[#0F172A]">
                          +{formatINR(value.engraving_fee)}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {value.supports_photo && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#0F172A]">
                        Upload Keepsake Photo
                      </span>
                      <span className="tabular-nums text-slate-500">
                        {value.photo_aspect_ratio} · ≥{value.min_photo_width}×
                        {value.min_photo_height}px
                      </span>
                    </div>
                    <div
                      className={[
                        'mx-auto flex w-40 items-center justify-center rounded-sm border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-center text-[11px] text-slate-500',
                        value.photo_aspect_ratio === '4:5' ? 'aspect-[4/5]' : 'aspect-square',
                      ].join(' ')}
                    >
                      <div className="px-2">
                        <ImageIcon className="mx-auto mb-1 h-5 w-5 text-slate-400" />
                        <span>{value.photo_aspect_ratio} Crop Frame</span>
                      </div>
                    </div>
                  </div>
                )}

                {value.supports_gift_note && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#0F172A]">Gift Card Message</span>
                      <span className="tabular-nums text-slate-500">
                        {previewNote.length}/{value.max_note_characters}
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={value.max_note_characters}
                      value={previewNote}
                      onChange={(e) => setPreviewNote(e.target.value)}
                      placeholder="Write a warm note for the printed card..."
                      className="w-full rounded-sm border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A]"
                    />
                  </div>
                )}
              </div>
            )}

            {onSaveSchema && !readOnly && (
              <Button
                variant="primary"
                fullWidth
                isLoading={isSaving}
                onClick={onSaveSchema}
              >
                Save Personalization Schema
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

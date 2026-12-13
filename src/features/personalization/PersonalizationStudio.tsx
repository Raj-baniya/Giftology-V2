import { useState } from 'react';
import { Camera, CheckCircle2, Trash2, AlertCircle } from 'lucide-react';
import { Badge, Button, Input } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import type { GiftAddonItem } from '@/services/catalogService';
import {
  parsePersonalizationSchema,
  type UploadPersonalizationPhotoResult,
} from '@/services/personalizationService';
import { EngravingPreview } from './EngravingPreview';
import { GiftAddonSelector } from './GiftAddonSelector';
import { GiftNoteComposer } from './GiftNoteComposer';
import { PhotoCropperModal } from './PhotoCropperModal';

export interface PersonalizationStudioValue {
  recipientName: string;
  senderName: string;
  giftMessage: string;
  engravingText: string;
  photoStoragePath: string | null;
  photoSignedUrl: string | null;
  selectedAddons: GiftAddonItem[];
  addonTotal: number;
  engravingFee: number;
  qrVideoEnabled: boolean;
}

export interface PersonalizationStudioProps {
  productSlug: string;
  isPersonalizable: boolean;
  rawSchema: Record<string, unknown>;
  addons: GiftAddonItem[];
  value: PersonalizationStudioValue;
  onChange: (next: PersonalizationStudioValue) => void;
}

export function createInitialPersonalizationValue(): PersonalizationStudioValue {
  return {
    recipientName: '',
    senderName: '',
    giftMessage: '',
    engravingText: '',
    photoStoragePath: null,
    photoSignedUrl: null,
    selectedAddons: [],
    addonTotal: 0,
    engravingFee: 0,
    qrVideoEnabled: false,
  };
}

export function PersonalizationStudio({
  productSlug,
  isPersonalizable,
  rawSchema,
  addons,
  value,
  onChange,
}: PersonalizationStudioProps) {
  const [isCropperOpen, setIsCropperOpen] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const schema = parsePersonalizationSchema(rawSchema, isPersonalizable);
  const showEngraving = schema.enabled && schema.supports_text;
  const showPhotoUpload = schema.enabled && schema.supports_photo;

  const updateField = <K extends keyof PersonalizationStudioValue>(
    key: K,
    fieldValue: PersonalizationStudioValue[K],
  ) => {
    onChange({
      ...value,
      [key]: fieldValue,
    });
  };

  const handleEngravingChange = (nextText: string) => {
    const trimmedFee =
      nextText.trim().length > 0 ? schema.engraving_fee : 0;
    onChange({
      ...value,
      engravingText: nextText.slice(0, schema.max_text_characters),
      engravingFee: trimmedFee,
    });
  };

  const handlePhotoUploaded = (result: UploadPersonalizationPhotoResult) => {
    setUploadNotice(result.warning ?? null);
    onChange({
      ...value,
      photoStoragePath: result.storagePath,
      photoSignedUrl: result.signedUrl,
    });
  };

  const handleRemovePhoto = () => {
    setUploadNotice(null);
    onChange({
      ...value,
      photoStoragePath: null,
      photoSignedUrl: null,
    });
  };

  const handleToggleAddon = (addonId: string) => {
    const exists = value.selectedAddons.some((a) => a.id === addonId);
    const nextAddons = exists
      ? value.selectedAddons.filter((a) => a.id !== addonId)
      : [...value.selectedAddons, ...addons.filter((a) => a.id === addonId)];

    const addonTotal = nextAddons.reduce((sum, a) => sum + a.price, 0);
    const qrVideoEnabled = nextAddons.some((a) => a.type === 'qr_video_card');

    onChange({
      ...value,
      selectedAddons: nextAddons,
      addonTotal,
      qrVideoEnabled,
    });
  };

  return (
    <section
      aria-label="Personalization Studio"
      className="space-y-4 rounded-sm border border-hairline bg-subtle/30 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-brand">
            Gifting Studio
          </p>
          <h3 className="font-serif text-lg font-medium text-ink">
            Personalize &amp; Dress Your Gift
          </h3>
        </div>
        {(showEngraving || showPhotoUpload) && (
          <Badge variant="brand">Made to Order</Badge>
        )}
      </div>

      {showEngraving && (
        <div className="space-y-3 rounded-sm border border-hairline bg-surface p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-ink">
              {schema.text_label ?? 'Custom Engraving / Monogram'}
            </span>
            {schema.engraving_fee > 0 ? (
              <span className="text-xs font-medium text-brand tabular-nums">
                +{formatINR(schema.engraving_fee)}
              </span>
            ) : (
              <span className="text-xs font-medium text-trust">Complimentary</span>
            )}
          </div>

          <Input
            label="Recipient Name or Monogram"
            placeholder={schema.text_placeholder ?? 'e.g. Aarav & Meera'}
            maxLength={schema.max_text_characters}
            value={value.engravingText}
            onChange={(e) => handleEngravingChange(e.target.value)}
            hint={`Up to ${schema.max_text_characters} characters · Crafted before dispatch`}
          />

          <EngravingPreview
            text={value.engravingText}
            maxLength={schema.max_text_characters}
            styleVariant={schema.engraving_style}
            placeholderText={schema.text_placeholder ?? 'Aarav & Meera'}
          />
        </div>
      )}

      {showPhotoUpload && (
        <div className="space-y-3 rounded-sm border border-hairline bg-surface p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium text-ink">
                Archival Photo Print ({schema.photo_aspect_ratio})
              </p>
              <p className="text-xs text-muted">
                Printed at {schema.min_resolution_dpi} DPI and mounted inside your gift
              </p>
            </div>
            {value.photoSignedUrl ? (
              <Badge variant="trust">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Photo Attached</span>
              </Badge>
            ) : null}
          </div>

          {value.photoSignedUrl ? (
            <div className="flex items-center gap-3 rounded-sm border border-hairline bg-subtle/40 p-2.5">
              <img
                src={value.photoSignedUrl}
                alt="Cropped personalization preview"
                className="h-20 w-16 shrink-0 rounded-sm border border-hairline object-cover"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-xs font-medium text-ink">
                  Cropped &amp; ready for studio printing
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setIsCropperOpen(true)}
                  >
                    Re-crop / Change
                  </Button>
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    aria-label="Remove uploaded photo"
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-sm px-2.5 text-xs font-medium text-muted hover:bg-subtle hover:text-ink"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <Button
              variant="secondary"
              fullWidth
              onClick={() => setIsCropperOpen(true)}
            >
              <span className="inline-flex items-center gap-2">
                <Camera className="h-4 w-4 text-brand" aria-hidden="true" />
                <span>Upload &amp; Crop Photo ({schema.photo_aspect_ratio})</span>
              </span>
            </Button>
          )}

          {uploadNotice && (
            <p className="flex items-start gap-2 rounded-sm bg-subtle p-2.5 text-xs text-muted">
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand"
                aria-hidden="true"
              />
              <span>{uploadNotice}</span>
            </p>
          )}

          <PhotoCropperModal
            isOpen={isCropperOpen}
            onClose={() => setIsCropperOpen(false)}
            productSlug={productSlug}
            defaultAspectRatio={schema.photo_aspect_ratio}
            minWidth={schema.min_photo_width}
            minHeight={schema.min_photo_height}
            onUploaded={handlePhotoUploaded}
          />
        </div>
      )}

      {schema.supports_gift_note && (
        <GiftNoteComposer
          recipientName={value.recipientName}
          senderName={value.senderName}
          giftMessage={value.giftMessage}
          maxCharacters={schema.max_note_characters}
          onChangeRecipientName={(v) => updateField('recipientName', v)}
          onChangeSenderName={(v) => updateField('senderName', v)}
          onChangeGiftMessage={(v) => updateField('giftMessage', v)}
        />
      )}

      <GiftAddonSelector
        addons={addons}
        selectedAddonIds={value.selectedAddons.map((a) => a.id)}
        onToggleAddon={handleToggleAddon}
      />
    </section>
  );
}

import { Check, Gift, QrCode, Ribbon, Sparkles } from 'lucide-react';
import { Badge } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import type { GiftAddonItem } from '@/services/catalogService';

export interface GiftAddonSelectorProps {
  addons: GiftAddonItem[];
  selectedAddonIds: string[];
  onToggleAddon: (addonId: string) => void;
}

function AddonIcon({ type }: { type: GiftAddonItem['type'] }) {
  if (type === 'qr_video_card') {
    return <QrCode className="h-4 w-4 text-trust" aria-hidden="true" />;
  }
  if (type === 'ribbon') {
    return <Ribbon className="h-4 w-4 text-brand" aria-hidden="true" />;
  }
  if (type === 'greeting_card') {
    return <Sparkles className="h-4 w-4 text-brand" aria-hidden="true" />;
  }
  return <Gift className="h-4 w-4 text-brand" aria-hidden="true" />;
}

export function GiftAddonSelector({
  addons,
  selectedAddonIds,
  onToggleAddon,
}: GiftAddonSelectorProps) {
  if (addons.length === 0) {
    return null;
  }

  const selectedAddons = addons.filter((a) => selectedAddonIds.includes(a.id));
  const addonsSubtotal = selectedAddons.reduce((sum, a) => sum + a.price, 0);
  const hasQrCardOption = addons.some((a) => a.type === 'qr_video_card');

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-medium text-ink">
            Finishing Touches &amp; Gifting Add-Ons
          </h4>
          <p className="text-xs text-muted">
            Elevate the unboxing experience before checkout
          </p>
        </div>
        {addonsSubtotal > 0 && (
          <Badge variant="brand" className="tabular-nums">
            +{formatINR(addonsSubtotal)}
          </Badge>
        )}
      </div>

      <div className="space-y-2" role="group" aria-label="Gift add-ons">
        {addons.map((addon) => {
          const isSelected = selectedAddonIds.includes(addon.id);
          const isQrCard = addon.type === 'qr_video_card';

          return (
            <button
              key={addon.id}
              type="button"
              onClick={() => onToggleAddon(addon.id)}
              aria-pressed={isSelected}
              className={[
                'flex min-h-[56px] w-full items-start gap-3 rounded-sm border p-3 text-left transition-colors duration-150 ease-editorial',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                isSelected
                  ? 'border-brand bg-[#FBF4F1]'
                  : 'border-hairline bg-surface hover:bg-subtle/40',
              ].join(' ')}
            >
              <span
                className={[
                  'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border transition-colors',
                  isSelected
                    ? 'border-brand bg-brand text-surface'
                    : 'border-hairline bg-surface',
                ].join(' ')}
                aria-hidden="true"
              >
                {isSelected && <Check className="h-3.5 w-3.5" />}
              </span>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-ink">
                    <AddonIcon type={addon.type} />
                    <span>{addon.title}</span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-ink tabular-nums">
                    +{formatINR(addon.price)}
                  </span>
                </div>

                {addon.description && (
                  <p className="text-xs leading-relaxed text-muted">
                    {addon.description}
                  </p>
                )}

                {isQrCard && (
                  <p className="inline-flex items-center gap-1.5 rounded-sm bg-[#EBF2EF] px-2 py-1 text-[11px] font-medium text-trust">
                    Add QR Video/Audio now — record right after checkout with zero rush.
                  </p>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {hasQrCardOption && (
        <p className="text-[11px] text-muted">
          QR greeting cards never delay dispatch—your recipient scans the printed card to reveal your personal video or voice note.
        </p>
      )}
    </div>
  );
}

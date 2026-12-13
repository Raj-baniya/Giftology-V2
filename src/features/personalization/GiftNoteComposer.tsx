import { useState } from 'react';
import { ChevronDown, ChevronUp, PenLine } from 'lucide-react';
import { Input, Textarea } from '@/design-system';

const INSPIRATION_CHIPS = [
  {
    label: 'Birthday',
    copy: 'Wishing you a year filled with warmth, quiet joys, and unforgettable moments. Happy Birthday!',
  },
  {
    label: 'Anniversary',
    copy: 'Here is to every shared coffee morning, late-night laugh, and milestone still to come. Happy Anniversary!',
  },
  {
    label: 'Thank You',
    copy: 'A small keepsake to thank you for your kindness and thoughtful support—truly grateful for you.',
  },
  {
    label: 'Cheer Up',
    copy: 'Sending a little warmth your way today. Hope this brings a gentle smile to your desk.',
  },
] as const;

export interface GiftNoteComposerProps {
  recipientName: string;
  senderName: string;
  giftMessage: string;
  maxCharacters?: number;
  onChangeRecipientName: (value: string) => void;
  onChangeSenderName: (value: string) => void;
  onChangeGiftMessage: (value: string) => void;
}

export function GiftNoteComposer({
  recipientName,
  senderName,
  giftMessage,
  maxCharacters = 220,
  onChangeRecipientName,
  onChangeSenderName,
  onChangeGiftMessage,
}: GiftNoteComposerProps) {
  const [isExpanded, setIsExpanded] = useState(
    Boolean(giftMessage.trim() || senderName.trim()),
  );

  const handleApplyInspiration = (copy: string) => {
    setIsExpanded(true);
    onChangeGiftMessage(copy.slice(0, maxCharacters));
  };

  return (
    <div className="rounded-sm border border-hairline bg-surface p-3.5 space-y-3">
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        aria-expanded={isExpanded}
        className="flex min-h-[44px] w-full items-center justify-between gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-sm"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-subtle text-brand">
            <PenLine className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-medium text-ink">
              Include a Printed Gift Note
            </p>
            <p className="text-xs text-muted">
              Complimentary card · Inspiration prompts available
            </p>
          </div>
        </div>
        {isExpanded ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        )}
      </button>

      {isExpanded && (
        <div className="space-y-3 border-t border-hairline pt-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Recipient Name"
              placeholder="e.g. Aditi Sharma"
              maxLength={80}
              value={recipientName}
              onChange={(e) => onChangeRecipientName(e.target.value)}
            />
            <Input
              label="From (Sender Name)"
              placeholder="e.g. Rohan"
              maxLength={80}
              value={senderName}
              onChange={(e) => onChangeSenderName(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted">
                Need inspiration? Tap a mood:
              </span>
              <span className="text-xs text-muted tabular-nums">
                {giftMessage.length}/{maxCharacters}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {INSPIRATION_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => handleApplyInspiration(chip.copy)}
                  className="inline-flex min-h-[36px] items-center rounded-sm border border-hairline bg-subtle/70 px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-brand/50 hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <Textarea
              label="Your Gift Message"
              rows={3}
              maxLength={maxCharacters}
              placeholder="Write a personal note to be printed on our archival cardstock..."
              value={giftMessage}
              onChange={(e) => onChangeGiftMessage(e.target.value)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

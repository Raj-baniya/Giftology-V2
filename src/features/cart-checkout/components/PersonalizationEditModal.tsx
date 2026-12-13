import { useEffect, useState, type FormEvent } from 'react';
import { Sparkles } from 'lucide-react';
import { Badge, Button, Input, Modal, Textarea } from '@/design-system';
import {
  useBagDraftStore,
  type BagDraftItem,
} from '@/features/cart-checkout/store/bagDraftStore';

export interface PersonalizationEditModalProps {
  isOpen: boolean;
  item: BagDraftItem | null;
  onClose: () => void;
  onSaved?: (updatedTitle: string) => void;
}

export function PersonalizationEditModal({
  isOpen,
  item,
  onClose,
  onSaved,
}: PersonalizationEditModalProps) {
  const [recipientName, setRecipientName] = useState('');
  const [senderName, setSenderName] = useState('');
  const [giftNote, setGiftNote] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !item) return;
    setErrorMessage(null);
    if (item.item_type === 'standard') {
      setRecipientName(item.personalization?.recipient_name ?? '');
      setSenderName(item.personalization?.sender_name ?? '');
      setGiftNote(item.personalization?.gift_message ?? '');
    } else {
      setRecipientName('');
      setSenderName('');
      setGiftNote(item.finishing_touches.personal_note ?? '');
    }
  }, [isOpen, item]);

  if (!item) {
    return null;
  }

  const isHamper = item.item_type === 'custom_hamper';
  const itemTitle = isHamper ? item.box_name : item.product_title;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedRecipient = recipientName.trim();
    const trimmedSender = senderName.trim();
    const trimmedNote = giftNote.trim();

    if (trimmedNote.length > 240) {
      setErrorMessage('Please keep your gift note under 240 characters.');
      return;
    }

    useBagDraftStore.setState((state) => ({
      items: state.items.map((existing) => {
        if (existing.id !== item.id) return existing;

        if (existing.item_type === 'custom_hamper') {
          const nextNote =
            trimmedRecipient && !trimmedNote.toLowerCase().includes(trimmedRecipient.toLowerCase())
              ? `For ${trimmedRecipient}: ${trimmedNote}`.trim()
              : trimmedNote;
          return {
            ...existing,
            finishing_touches: {
              ...existing.finishing_touches,
              personal_note: nextNote,
            },
          };
        }

        return {
          ...existing,
          personalization: {
            ...existing.personalization,
            recipient_name: trimmedRecipient || undefined,
            sender_name: trimmedSender || undefined,
            gift_message: trimmedNote || undefined,
          },
        };
      }),
    }));

    onSaved?.(itemTitle);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Edit Gift Personalization"
      description={itemTitle}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center justify-between gap-2 rounded-sm border border-hairline bg-subtle/60 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs font-medium text-ink">
            <Sparkles className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
            <span>
              {isHamper
                ? `${item.slot_items.length} curated items · ${item.finishing_touches.ribbon_color} ribbon`
                : item.variant_label}
            </span>
          </div>
          {((!isHamper && item.personalization?.photo_signed_url) ||
            (isHamper && item.finishing_touches.qr_video_enabled)) && (
            <Badge variant="trust">
              {isHamper ? 'QR Card Ready' : 'Photo Attached'}
            </Badge>
          )}
        </div>

        {!isHamper && item.personalization?.photo_signed_url && (
          <div className="flex items-center gap-3 rounded-sm border border-hairline bg-surface p-2.5">
            <img
              src={item.personalization.photo_signed_url}
              alt="Personalization preview"
              className="h-14 w-14 rounded-sm border border-hairline object-cover shrink-0"
            />
            <p className="text-xs text-muted">
              Your cropped keepsake photograph is locked and ready for print proof review.
            </p>
          </div>
        )}

        <Input
          label="Recipient’s Name"
          name="recipientName"
          type="text"
          maxLength={60}
          placeholder="e.g. Ananya Sharma"
          value={recipientName}
          onChange={(e) => setRecipientName(e.target.value)}
          hint={
            isHamper
              ? 'Optional — included on your hamper’s letterpress greeting card.'
              : 'Printed/engraved on the gift tag or keepsake.'
          }
        />

        {!isHamper && (
          <Input
            label="From (Sender Name)"
            name="senderName"
            type="text"
            maxLength={60}
            placeholder="e.g. Aarav"
            value={senderName}
            onChange={(e) => setSenderName(e.target.value)}
          />
        )}

        <Textarea
          label="Personal Gift Note"
          name="giftNote"
          rows={3}
          maxLength={240}
          placeholder="Write a warm note to be printed on linen cardstock..."
          value={giftNote}
          error={errorMessage ?? undefined}
          onChange={(e) => {
            setGiftNote(e.target.value);
            if (errorMessage) setErrorMessage(null);
          }}
          hint={`${giftNote.length}/240 characters`}
        />

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            Save Personalization
          </Button>
        </div>
      </form>
    </Modal>
  );
}

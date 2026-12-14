import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/app/providers/ToastProvider';
import { Badge, Button, Input, Modal, Textarea } from '@/design-system';
import type { BagDraftItem } from '@/features/cart-checkout/store/bagDraftStore';
import { formatINR } from '@/lib/formatters';
import {
  buildCustomerToOwnerWhatsAppUrl,
  isValidWhatsAppPhone,
  type EnquirySnapshotItem,
} from '@/lib/whatsappEnquiry';
import { syncDraftToSupabaseCart } from '@/services/cartService';
import {
  fetchEnquiryUserPrefill,
  fetchStorefrontCheckoutConfig,
  submitWhatsAppEnquiry,
  type WhatsAppEnquirySource,
} from '@/services/enquiryService';

export interface WhatsAppEnquiryModalProps {
  isOpen: boolean;
  onClose: () => void;
  source: WhatsAppEnquirySource;
  items: EnquirySnapshotItem[];
  estimatedTotal: number;
  draftItemsToSync?: readonly BagDraftItem[];
  initialName?: string;
  initialPhone?: string;
  initialNote?: string;
  onSubmitted?: (enquiryCode: string) => void;
}

export function WhatsAppEnquiryModal({
  isOpen,
  onClose,
  source,
  items,
  estimatedTotal,
  draftItemsToSync,
  initialName = '',
  initialPhone = '',
  initialNote = '',
  onSubmitted,
}: WhatsAppEnquiryModalProps) {
  const { user, fullName: authFullName } = useAuth();
  const { showToast } = useToast();

  const checkoutConfigQuery = useQuery({
    queryKey: ['storefront', 'checkout-config'],
    queryFn: fetchStorefrontCheckoutConfig,
    staleTime: 60_000,
    enabled: isOpen,
  });

  const userPrefillQuery = useQuery({
    queryKey: ['storefront', 'enquiry-user-prefill', user?.id ?? 'guest'],
    queryFn: () => fetchEnquiryUserPrefill(user?.id),
    staleTime: 60_000,
    enabled: isOpen && Boolean(user?.id),
  });

  const [customerName, setCustomerName] = useState(initialName);
  const [customerPhone, setCustomerPhone] = useState(initialPhone);
  const [customerNote, setCustomerNote] = useState(initialNote);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [savedResult, setSavedResult] = useState<{
    enquiryCode: string;
    whatsappUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSavedResult(null);
    setFormError(null);
    setCustomerName(
      (prev) =>
        initialName.trim() ||
        prev.trim() ||
        userPrefillQuery.data?.fullName ||
        authFullName?.trim() ||
        '',
    );
    setCustomerPhone(
      (prev) =>
        initialPhone.trim() ||
        prev.trim() ||
        userPrefillQuery.data?.phone ||
        '',
    );
    if (initialNote.trim()) {
      setCustomerNote(initialNote);
    }
  }, [
    isOpen,
    initialName,
    initialPhone,
    initialNote,
    authFullName,
    userPrefillQuery.data?.fullName,
    userPrefillQuery.data?.phone,
  ]);

  const totalUnits = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items],
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const trimmedName = customerName.trim();
    const trimmedPhone = customerPhone.trim();

    if (trimmedName.length < 2) {
      setFormError('Please enter your name so our concierge knows who to address.');
      return;
    }

    if (!isValidWhatsAppPhone(trimmedPhone)) {
      setFormError('Please enter a valid 10-digit WhatsApp phone number.');
      return;
    }

    if (items.length === 0) {
      setFormError('Select at least one gift item before sending an enquiry.');
      return;
    }

    setIsSubmitting(true);
    try {
      let resolvedCartId: string | null = null;
      if (draftItemsToSync && draftItemsToSync.length > 0) {
        const syncResult = await syncDraftToSupabaseCart(
          user?.id ?? null,
          [...draftItemsToSync],
        );
        resolvedCartId = syncResult.cartId;
      }

      const saved = await submitWhatsAppEnquiry({
        source,
        customerName: trimmedName,
        customerPhone: trimmedPhone,
        itemsSnapshot: items,
        estimatedTotal,
        customerNote: customerNote.trim() || null,
        cartId: resolvedCartId,
        userId: user?.id ?? null,
      });

      const ownerPhone = checkoutConfigQuery.data?.whatsappBusinessNumber ?? '';
      const whatsappUrl = buildCustomerToOwnerWhatsAppUrl(ownerPhone, {
        enquiryCode: saved.enquiryCode,
        customerName: trimmedName,
        items,
        estimatedTotal,
        note: customerNote.trim() || null,
      });

      setSavedResult({
        enquiryCode: saved.enquiryCode,
        whatsappUrl,
      });

      showToast({
        title: `Enquiry ${saved.enquiryCode} saved`,
        description: 'Opening WhatsApp chat with your gift selection.',
        variant: 'success',
      });

      onSubmitted?.(saved.enquiryCode);
      window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Unable to save your enquiry right now. Please try again.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={savedResult ? 'Enquiry Saved' : 'Enquire on WhatsApp'}
      maxWidthClass="max-w-lg"
    >
      {savedResult ? (
        <div className="space-y-5">
          <div className="rounded-sm border border-[#214E3E]/30 bg-[#EEF5F1] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-trust">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Concierge Request Logged</span>
              </span>
              <Badge variant="trust">{savedResult.enquiryCode}</Badge>
            </div>
            <p className="text-xs leading-relaxed text-ink">
              We&apos;ve saved your selected gifts and contact details under{' '}
              <span className="font-semibold">{savedResult.enquiryCode}</span>. If WhatsApp
              did not open automatically, tap the button below.
            </p>
          </div>

          <div className="rounded-sm border border-hairline bg-canvas p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between text-muted">
              <span>{totalUnits} item{totalUnits === 1 ? '' : 's'} selected</span>
              <span className="font-semibold text-ink tabular-nums">
                Est. {formatINR(estimatedTotal)}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <a
              href={savedResult.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-sm bg-[#214E3E] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#193D30]"
            >
              <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Open WhatsApp Chat</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </a>
            <Button variant="secondary" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <p className="text-xs leading-relaxed text-muted">
            Share your name and WhatsApp number so our studio concierge can confirm personalization,
            delivery timing, and payment directly with you on WhatsApp.
          </p>

          {/* Selected items compact summary */}
          <div className="rounded-sm border border-hairline bg-canvas p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-ink">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                <span>
                  {items.length} selection{items.length === 1 ? '' : 's'} ({totalUnits} unit
                  {totalUnits === 1 ? '' : 's'})
                </span>
              </span>
              <span className="tabular-nums">{formatINR(estimatedTotal)}</span>
            </div>

            <ul className="max-h-36 space-y-1.5 overflow-y-auto pr-1 text-xs">
              {items.map((item, idx) => (
                <li
                  key={`${item.product_id ?? 'item'}-${item.variant_id ?? idx}-${idx}`}
                  className="flex items-start justify-between gap-2 border-t border-hairline/70 pt-1.5 first:border-t-0 first:pt-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-ink line-clamp-1">
                      {item.product_title}
                    </p>
                    <p className="text-[11px] text-muted line-clamp-1">
                      {item.variant_label} × {item.quantity}
                      {item.personalization?.recipient_name
                        ? ` · For ${item.personalization.recipient_name}`
                        : ''}
                    </p>
                  </div>
                  <span className="shrink-0 font-medium text-ink tabular-nums">
                    {formatINR(item.unit_price * item.quantity)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Your Full Name"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Ananya Sharma"
              autoComplete="name"
            />
            <Input
              label="WhatsApp Number"
              type="tel"
              inputMode="tel"
              required
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="e.g. 9876543210"
              autoComplete="tel"
            />
          </div>

          <Textarea
            label="Occasion / Customization Note (Optional)"
            rows={2}
            value={customerNote}
            onChange={(e) => setCustomerNote(e.target.value)}
            placeholder="Target delivery date, engraving details, or ribbon color preference..."
          />

          {formError && (
            <p
              role="alert"
              className="rounded-sm border border-brand/40 bg-[#F8ECE8] px-3 py-2 text-xs text-brand"
            >
              {formError}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={isSubmitting}
              disabled={items.length === 0}
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>Continue to WhatsApp</span>
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

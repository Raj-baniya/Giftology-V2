import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Check,
  Gift,
  MessageCircle,
  Pencil,
  Plus,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { useBagActions } from '@/app/providers/cartDrawerContext';
import { useToast } from '@/app/providers/ToastProvider';
import {
  Badge,
  Button,
  Drawer,
  Input,
  QuantityStepper,
  Skeleton,
  Textarea,
} from '@/design-system';
import { FREE_SHIPPING_THRESHOLD_INR } from '@/features/cart-checkout/lib/checkoutValidation';
import type { BagDraftItem } from '@/features/cart-checkout/store/bagDraftStore';
import { WhatsAppEnquiryModal } from '@/features/enquiry';
import { formatINR } from '@/lib/formatters';
import { draftItemsToEnquirySnapshot } from '@/lib/whatsappEnquiry';
import { fetchStorefrontCheckoutConfig } from '@/services/enquiryService';
import {
  fetchActiveCartAddons,
  getStoredCartGiftingPrefs,
  saveStoredCartGiftingPrefs,
  syncDraftToSupabaseCart,
  validateCoupon,
  type CartAddonItem,
  type CartGiftingPreferences,
} from '@/services/cartService';
import { PersonalizationEditModal } from './PersonalizationEditModal';

export interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CartDrawer({ isOpen, onClose }: CartDrawerProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const {
    items,
    itemCount,
    subtotal,
    removeDraftItem,
    updateDraftQuantity,
  } = useBagActions();

  const [prefs, setPrefs] = useState<CartGiftingPreferences>(() =>
    getStoredCartGiftingPrefs(),
  );
  const [addons, setAddons] = useState<CartAddonItem[]>([]);
  const [addonsLoading, setAddonsLoading] = useState(false);
  const [editingItem, setEditingItem] = useState<BagDraftItem | null>(null);
  const [isEnquiryOpen, setIsEnquiryOpen] = useState(false);

  const checkoutConfigQuery = useQuery({
    queryKey: ['storefront', 'checkout-config'],
    queryFn: fetchStorefrontCheckoutConfig,
    staleTime: 60_000,
    enabled: isOpen,
  });

  const checkoutMode = checkoutConfigQuery.data?.checkoutMode ?? 'whatsapp_enquiry';
  const enquiryItems = useMemo(() => draftItemsToEnquirySnapshot(items), [items]);

  const [couponInput, setCouponInput] = useState(
    () => getStoredCartGiftingPrefs().appliedCoupon?.code ?? '',
  );
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponFeedback, setCouponFeedback] = useState<{
    valid: boolean;
    message: string;
  } | null>(() => {
    const saved = getStoredCartGiftingPrefs().appliedCoupon;
    return saved?.valid ? { valid: true, message: saved.message } : null;
  });

  useEffect(() => {
    if (!isOpen) return;
    setPrefs(getStoredCartGiftingPrefs());
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setAddonsLoading(true);
    void fetchActiveCartAddons().then((loaded) => {
      if (!active) return;
      setAddons(loaded);
      setAddonsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      void syncDraftToSupabaseCart(user?.id ?? null, items);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [isOpen, items, user?.id]);

  const updatePrefs = (updater: (prev: CartGiftingPreferences) => CartGiftingPreferences) => {
    setPrefs((prev) => {
      const next = updater(prev);
      saveStoredCartGiftingPrefs(next);
      return next;
    });
  };

  const selectedAddons = useMemo(
    () => addons.filter((addon) => prefs.selectedOrderAddonIds.includes(addon.id)),
    [addons, prefs.selectedOrderAddonIds],
  );

  const orderAddonsSubtotal = useMemo(
    () => selectedAddons.reduce((sum, addon) => sum + addon.price, 0),
    [selectedAddons],
  );

  const merchandiseSubtotal = useMemo(
    () => Math.round((subtotal + orderAddonsSubtotal) * 100) / 100,
    [subtotal, orderAddonsSubtotal],
  );

  const couponDiscount = prefs.appliedCoupon?.valid
    ? Math.min(merchandiseSubtotal, prefs.appliedCoupon.discount_amount)
    : 0;

  const estimatedAfterDiscount = Math.max(
    0,
    Math.round((merchandiseSubtotal - couponDiscount) * 100) / 100,
  );

  const remainingForFreeShipping = Math.max(
    0,
    Math.round((FREE_SHIPPING_THRESHOLD_INR - merchandiseSubtotal) * 100) / 100,
  );
  const progressPct = Math.min(
    100,
    Math.round((merchandiseSubtotal / FREE_SHIPPING_THRESHOLD_INR) * 100),
  );

  const handleToggleAddon = (addonId: string) => {
    updatePrefs((prev) => {
      const exists = prev.selectedOrderAddonIds.includes(addonId);
      return {
        ...prev,
        selectedOrderAddonIds: exists
          ? prev.selectedOrderAddonIds.filter((id) => id !== addonId)
          : [...prev.selectedOrderAddonIds, addonId],
      };
    });
  };

  const handleApplyCoupon = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = couponInput.trim().toUpperCase();
    if (!trimmed) {
      setCouponFeedback({ valid: false, message: 'Enter a promo code to apply.' });
      return;
    }

    setCouponLoading(true);
    const result = await validateCoupon(trimmed, merchandiseSubtotal, user?.id ?? null);
    setCouponLoading(false);

    if (result.valid) {
      updatePrefs((prev) => ({
        ...prev,
        appliedCoupon: result,
      }));
      setCouponFeedback({ valid: true, message: result.message });
      showToast({
        title: `Promo ${trimmed} applied`,
        description: result.message,
        variant: 'success',
      });
    } else {
      updatePrefs((prev) => ({
        ...prev,
        appliedCoupon: null,
      }));
      setCouponFeedback({ valid: false, message: result.message });
    }
  };

  const handleRemoveCoupon = () => {
    setCouponInput('');
    setCouponFeedback(null);
    updatePrefs((prev) => ({
      ...prev,
      appliedCoupon: null,
    }));
  };

  return (
    <>
      <Drawer
        isOpen={isOpen}
        onClose={onClose}
        title={`Your Gift Bag${itemCount > 0 ? ` (${itemCount})` : ''}`}
        side="right"
        footer={
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs text-muted">
                <span>
                  {remainingForFreeShipping === 0
                    ? 'Complimentary gift-boxed shipping unlocked'
                    : `Add ${formatINR(remainingForFreeShipping)} more for free shipping`}
                </span>
                <span className="font-medium text-ink tabular-nums">
                  {formatINR(merchandiseSubtotal)}
                </span>
              </div>
              <div
                className="h-1.5 w-full overflow-hidden rounded-full bg-subtle"
                role="progressbar"
                aria-valuenow={progressPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Free shipping threshold progress"
              >
                <div
                  className="h-full bg-trust transition-all duration-300 ease-editorial"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {couponDiscount > 0 && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-trust font-medium">
                  Coupon ({prefs.appliedCoupon?.code})
                </span>
                <span className="font-medium text-trust tabular-nums">
                  -{formatINR(couponDiscount)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between text-sm">
              <span className="text-muted">Estimated Subtotal</span>
              <span className="font-semibold text-ink tabular-nums">
                {formatINR(estimatedAfterDiscount)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Link to="/shop" onClick={onClose} className="block">
                <Button variant="secondary" fullWidth>
                  Continue Shopping
                </Button>
              </Link>
              {checkoutMode === 'whatsapp_enquiry' ? (
                <Button
                  type="button"
                  variant="primary"
                  fullWidth
                  disabled={itemCount === 0}
                  onClick={() => setIsEnquiryOpen(true)}
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Enquire on WhatsApp</span>
                </Button>
              ) : (
                <Link to="/checkout" onClick={onClose} className="block">
                  <Button variant="primary" fullWidth disabled={itemCount === 0}>
                    Proceed to Checkout
                  </Button>
                </Link>
              )}
            </div>
          </div>
        }
      >
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center py-10 text-center space-y-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-hairline bg-subtle text-brand">
              <ShoppingBag className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5 max-w-xs">
              <h3 className="font-serif text-lg font-medium text-ink">
                Your gift bag is waiting
              </h3>
              <p className="text-sm leading-relaxed text-muted">
                Every keepsake includes optional linen gift wrapping, letterpress cards, and QR video reveal notes.
              </p>
            </div>
            <div className="flex flex-col w-full max-w-xs gap-2.5 pt-2">
              <Link to="/gift-finder" onClick={onClose} className="block">
                <Button variant="primary" fullWidth>
                  <span className="inline-flex items-center gap-2">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Launch Gift Finder</span>
                  </span>
                </Button>
              </Link>
              <Link to="/hampers/build" onClick={onClose} className="block">
                <Button variant="subtle" fullWidth>
                  <span className="inline-flex items-center gap-2">
                    <Gift className="h-4 w-4" aria-hidden="true" />
                    <span>Build a Custom Hamper</span>
                  </span>
                </Button>
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Cart items list */}
            <ul className="space-y-3" aria-label="Gift bag items">
              {items.map((item) => {
                const isHamper = item.item_type === 'custom_hamper';
                const itemTitle = isHamper ? item.box_name : item.product_title;
                const photoThumb = !isHamper
                  ? item.personalization?.photo_signed_url
                  : null;
                const recipientName = !isHamper
                  ? item.personalization?.recipient_name
                  : undefined;
                const giftMessage = isHamper
                  ? item.finishing_touches.personal_note
                  : item.personalization?.gift_message;
                const hasQrVideo = isHamper
                  ? item.finishing_touches.qr_video_enabled
                  : Boolean(item.personalization?.qr_video_enabled);

                return (
                  <li
                    key={item.id}
                    className="rounded-sm border border-hairline bg-surface p-3.5 space-y-3"
                  >
                    <div className="flex gap-3">
                      <div className="relative h-20 w-16 shrink-0 overflow-hidden rounded-sm border border-hairline bg-subtle">
                        {item.image_url ? (
                          <img
                            src={item.image_url}
                            alt={itemTitle}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted">
                            <Gift className="h-5 w-5" aria-hidden="true" />
                          </div>
                        )}
                        {photoThumb && (
                          <img
                            src={photoThumb}
                            alt="Uploaded personalization"
                            className="absolute bottom-1 right-1 h-7 w-7 rounded-sm border border-surface object-cover shadow-sm"
                          />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-serif text-sm font-medium text-ink line-clamp-2">
                            {itemTitle}
                          </p>
                          <button
                            type="button"
                            onClick={() => removeDraftItem(item.id)}
                            aria-label={`Remove ${itemTitle} from bag`}
                            className="-mr-1 -mt-1 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-sm text-muted transition-colors hover:bg-subtle hover:text-ink"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>

                        {isHamper ? (
                          <div className="space-y-1 text-xs text-muted">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="brand">Custom Hamper</Badge>
                              <span>{item.slot_items.length} curated gifts</span>
                            </div>
                            <p className="line-clamp-1">
                              {item.slot_items.map((slot) => slot.title).join(' · ')}
                            </p>
                            <p className="truncate">
                              Ribbon: {item.finishing_touches.ribbon_color}
                              {item.finishing_touches.card_title
                                ? ` · ${item.finishing_touches.card_title}`
                                : ''}
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-1 text-xs text-muted">
                            <p>{item.variant_label}</p>
                            {item.personalization?.addon_titles &&
                              item.personalization.addon_titles.length > 0 && (
                                <p className="truncate">
                                  + {item.personalization.addon_titles.join(', ')}
                                </p>
                              )}
                          </div>
                        )}

                        {/* Inline personalization summary + 1-tap Edit modal trigger */}
                        <div className="mt-1.5 rounded-sm border border-hairline bg-canvas px-2.5 py-2 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              {recipientName ? (
                                <span className="font-medium text-trust">
                                  For {recipientName}
                                </span>
                              ) : (
                                <span className="text-muted">Personalize note</span>
                              )}
                              {hasQrVideo && (
                                <Badge variant="trust" className="px-1.5 py-0.5 text-[11px]">
                                  <Video className="h-3 w-3" aria-hidden="true" />
                                  QR Video
                                </Badge>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => setEditingItem(item)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-sm px-2 text-xs font-medium text-brand hover:bg-subtle transition-colors"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              <span>Edit Personalization</span>
                            </button>
                          </div>

                          {giftMessage && (
                            <p className="text-xs italic text-muted line-clamp-2">
                              “{giftMessage}”
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-hairline pt-2.5">
                      <QuantityStepper
                        value={item.quantity}
                        min={1}
                        max={20}
                        onChange={(qty) => updateDraftQuantity(item.id, qty)}
                        label={itemTitle}
                      />
                      <span className="text-sm font-semibold text-ink tabular-nums">
                        {formatINR(item.line_total)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Order-level gifting toggle */}
            <div className="rounded-sm border border-hairline bg-surface p-3.5 space-y-3">
              <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={prefs.isGift}
                  onChange={(e) =>
                    updatePrefs((prev) => ({ ...prev, isGift: e.target.checked }))
                  }
                  className="mt-1 h-5 w-5 shrink-0 rounded-sm border-hairline accent-brand"
                />
                <div className="space-y-0.5">
                  <span className="block text-sm font-medium text-ink">
                    Make this a gift — hide prices &amp; add gift note
                  </span>
                  <span className="block text-xs text-muted">
                    Complimentary price-free gift invoice included inside the parcel.
                  </span>
                </div>
              </label>

              {prefs.isGift && (
                <Textarea
                  label="Order Gift Note (Optional)"
                  name="orderGiftNote"
                  rows={2}
                  maxLength={220}
                  placeholder="Write an overarching note for the whole gift box..."
                  value={prefs.orderGiftNote}
                  onChange={(e) =>
                    updatePrefs((prev) => ({
                      ...prev,
                      orderGiftNote: e.target.value,
                    }))
                  }
                />
              )}
            </div>

            {/* Curated Gift Add-Ons Strip */}
            <section aria-label="Curated gift add-ons" className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-serif text-sm font-medium text-ink">
                  Elevate Your Unboxing
                </h3>
                <span className="text-xs text-muted">Optional finishing touches</span>
              </div>

              {addonsLoading ? (
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  <Skeleton className="h-24 w-44 shrink-0" />
                  <Skeleton className="h-24 w-44 shrink-0" />
                </div>
              ) : addons.length === 0 ? (
                <p className="rounded-sm border border-hairline bg-subtle/50 px-3 py-2.5 text-xs text-muted">
                  Signature Giftology ribbon &amp; keepsake packaging are included with every order.
                </p>
              ) : (
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  {addons.map((addon) => {
                    const isSelected = prefs.selectedOrderAddonIds.includes(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        onClick={() => handleToggleAddon(addon.id)}
                        aria-pressed={isSelected}
                        className={[
                          'flex w-48 shrink-0 flex-col justify-between rounded-sm border p-3 text-left transition-colors duration-150 ease-editorial min-h-[88px]',
                          isSelected
                            ? 'border-brand bg-[#F8ECE8]/50'
                            : 'border-hairline bg-surface hover:bg-subtle/60',
                        ].join(' ')}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-medium text-ink line-clamp-2">
                            {addon.title}
                          </span>
                          <span
                            className={[
                              'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border',
                              isSelected
                                ? 'border-brand bg-brand text-surface'
                                : 'border-hairline bg-canvas text-muted',
                            ].join(' ')}
                          >
                            {isSelected ? (
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between text-xs">
                          <span className="capitalize text-muted">
                            {addon.type.replace(/_/g, ' ')}
                          </span>
                          <span className="font-semibold text-ink tabular-nums">
                            {addon.price > 0 ? `+${formatINR(addon.price)}` : 'Complimentary'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Live Coupon Validation */}
            <form onSubmit={handleApplyCoupon} className="space-y-2">
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Input
                    label="Promo or Gift Code"
                    name="drawerCoupon"
                    type="text"
                    placeholder="e.g. GIFT10"
                    value={couponInput}
                    onChange={(e) => {
                      setCouponInput(e.target.value.toUpperCase());
                      if (couponFeedback && !couponFeedback.valid) {
                        setCouponFeedback(null);
                      }
                    }}
                  />
                </div>
                {prefs.appliedCoupon?.valid ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleRemoveCoupon}
                    aria-label="Remove applied coupon"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    <span>Clear</span>
                  </Button>
                ) : (
                  <Button type="submit" variant="secondary" isLoading={couponLoading}>
                    <Tag className="h-4 w-4" aria-hidden="true" />
                    <span>Apply</span>
                  </Button>
                )}
              </div>

              {couponFeedback && (
                <p
                  role="status"
                  className={[
                    'text-xs font-medium',
                    couponFeedback.valid ? 'text-trust' : 'text-brand',
                  ].join(' ')}
                >
                  {couponFeedback.message}
                </p>
              )}
            </form>
          </div>
        )}
      </Drawer>

      <PersonalizationEditModal
        isOpen={Boolean(editingItem)}
        item={editingItem}
        onClose={() => setEditingItem(null)}
        onSaved={(title) =>
          showToast({
            title: 'Personalization updated',
            description: `Saved gift details for ${title}.`,
            variant: 'success',
          })
        }
      />

      <WhatsAppEnquiryModal
        isOpen={isEnquiryOpen}
        onClose={() => setIsEnquiryOpen(false)}
        source="cart_drawer"
        items={enquiryItems}
        estimatedTotal={estimatedAfterDiscount}
        draftItemsToSync={items}
        initialNote={prefs.orderGiftNote}
      />
    </>
  );
}

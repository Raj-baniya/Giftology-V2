import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Coins,
  Gift,
  Lock,
  MapPin,
  MessageCircle,
  PackageCheck,
  ShieldCheck,
  Sparkles,
  Tag,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth, useBagActions, usePincode, useToast } from '@/app/providers';
import { Badge, Button, Input, Textarea } from '@/design-system';
import { CheckoutStepAccordion } from '@/features/cart-checkout/components/CheckoutStepAccordion';
import { GiftProofCard } from '@/features/cart-checkout/components/GiftProofCard';
import { PersonalizationEditModal } from '@/features/cart-checkout/components/PersonalizationEditModal';
import {
  buildWhatsAppClaimShareUrl,
  checkoutStep1Schema,
  estimateOrderBreakdown,
  getMinimumDeliveryDate,
  normalizeIndianPhone,
  type DeliveryMode,
} from '@/features/cart-checkout/lib/checkoutValidation';
import {
  openRazorpayCheckout,
  RazorpayCheckoutError,
} from '@/features/cart-checkout/lib/razorpaySdk';
import type { BagDraftItem } from '@/features/cart-checkout/store/bagDraftStore';
import { WhatsAppEnquiryModal } from '@/features/enquiry';
import { formatINR } from '@/lib/formatters';
import { computePincodeSla, isValidIndianPincode } from '@/lib/pincodeSla';
import { draftItemsToEnquirySnapshot } from '@/lib/whatsappEnquiry';
import { fetchStorefrontCheckoutConfig } from '@/services/enquiryService';
import {
  fetchActiveCartAddons,
  getOrCreateGuestToken,
  getStoredCartGiftingPrefs,
  saveStoredCartGiftingPrefs,
  syncDraftToSupabaseCart,
  validateCoupon,
  type CartAddonItem,
  type CartGiftingPreferences,
} from '@/services/cartService';
import {
  buildOrderItemsPayload,
  CheckoutServiceError,
  createRazorpayOrder,
  fetchCheckoutUserProfile,
  fetchProductSlaMaxDays,
  fetchSavedDeliveryAddresses,
  verifyRazorpayPayment,
  type SavedDeliveryAddress,
} from '@/services/checkoutService';

type CheckoutStep = 1 | 2 | 3;

const DELIVERY_MODE_OPTIONS: Array<{
  mode: DeliveryMode;
  title: string;
  subtitle: string;
  badge: string;
}> = [
  {
    mode: 'direct',
    title: 'Send directly to recipient',
    subtitle: 'Delivered straight to their door with prices hidden on the invoice.',
    badge: 'Most Popular',
  },
  {
    mode: 'self',
    title: 'Deliver to me',
    subtitle: 'Receive the gift yourself so you can hand-deliver it in person.',
    badge: 'Handover',
  },
  {
    mode: 'addressless',
    title: 'Send via WhatsApp Link',
    subtitle: 'Don’t know their address? Pay now & send a private /claim link.',
    badge: 'Zero Address Needed',
  },
];

const DELIVERY_SLOTS = [
  { id: 'standard_day', label: 'Standard Day Delivery (9 AM – 8 PM)' },
  { id: 'morning', label: 'Morning Window (9 AM – 1 PM)' },
  { id: 'evening', label: 'Evening Window (4 PM – 8 PM)' },
];

export function CheckoutPage() {
  const navigate = useNavigate();
  const { user, fullName: authFullName } = useAuth();
  const { pincode: globalPincode, setPincode: setGlobalPincode } = usePincode();
  const { items, clearDraftBag } = useBagActions();
  const { showToast } = useToast();

  const [activeStep, setActiveStep] = useState<CheckoutStep>(1);
  const [completedSteps, setCompletedSteps] = useState<{
    step1: boolean;
    step2: boolean;
  }>({ step1: false, step2: false });

  // Order-level gifting prefs shared with CartDrawer
  const [prefs, setPrefs] = useState<CartGiftingPreferences>(() =>
    getStoredCartGiftingPrefs(),
  );
  const [addons, setAddons] = useState<CartAddonItem[]>([]);

  // Step 1 state
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('direct');
  const [guestEmail, setGuestEmail] = useState(() => user?.email ?? '');
  const [guestPhone, setGuestPhone] = useState('');

  const [fullName, setFullName] = useState('');
  const [recipientOrBuyerPhone, setRecipientOrBuyerPhone] = useState('');
  const [streetLine1, setStreetLine1] = useState('');
  const [streetLine2, setStreetLine2] = useState('');
  const [landmark, setLandmark] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState(() => globalPincode || '400063');

  const [addresslessName, setAddresslessName] = useState('');
  const [addresslessPhone, setAddresslessPhone] = useState('');

  const [maxSlaDays, setMaxSlaDays] = useState(2);
  const minDeliveryDate = useMemo(
    () => getMinimumDeliveryDate(maxSlaDays),
    [maxSlaDays],
  );
  const [scheduledDeliveryDate, setScheduledDeliveryDate] = useState(() =>
    getMinimumDeliveryDate(2),
  );
  const [deliverySlot, setDeliverySlot] = useState('standard_day');
  const [hidePriceOnInvoice, setHidePriceOnInvoice] = useState(true);
  const [deliveryNote, setDeliveryNote] = useState('');
  const [step1Errors, setStep1Errors] = useState<Record<string, string>>({});

  // Signed-in helpers
  const [savedAddresses, setSavedAddresses] = useState<SavedDeliveryAddress[]>([]);
  const [loyaltyBalance, setLoyaltyBalance] = useState(0);
  const [redeemLoyalty, setRedeemLoyalty] = useState(false);

  // Step 2 proof modal
  const [editingItem, setEditingItem] = useState<BagDraftItem | null>(null);
  const [proofAcknowledged, setProofAcknowledged] = useState(true);

  // Step 3 coupon & payment state
  const [couponInput, setCouponInput] = useState(
    () => getStoredCartGiftingPrefs().appliedCoupon?.code ?? '',
  );
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponMessage, setCouponMessage] = useState<{
    valid: boolean;
    text: string;
  } | null>(() => {
    const saved = getStoredCartGiftingPrefs().appliedCoupon;
    return saved?.valid ? { valid: true, text: saved.message } : null;
  });

  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [paymentStageLabel, setPaymentStageLabel] = useState('');
  const [paymentError, setPaymentError] = useState<{
    title: string;
    message: string;
    isConfigMissing?: boolean;
  } | null>(null);
  const [isEnquiryOpen, setIsEnquiryOpen] = useState(false);

  const checkoutConfigQuery = useQuery({
    queryKey: ['storefront', 'checkout-config'],
    queryFn: fetchStorefrontCheckoutConfig,
    staleTime: 60_000,
  });

  const checkoutMode = checkoutConfigQuery.data?.checkoutMode ?? 'whatsapp_enquiry';
  const enquiryItems = useMemo(() => draftItemsToEnquirySnapshot(items), [items]);

  // Hydrate add-ons & product lead-time SLA
  useEffect(() => {
    let active = true;
    void fetchActiveCartAddons().then((loaded) => {
      if (active) setAddons(loaded);
    });
    void fetchProductSlaMaxDays(items).then((days) => {
      if (!active) return;
      setMaxSlaDays(days);
      const nextMin = getMinimumDeliveryDate(days);
      setScheduledDeliveryDate((prev) => (prev < nextMin ? nextMin : prev));
    });
    return () => {
      active = false;
    };
  }, [items]);

  // Pre-fill signed-in user profile, saved addresses, and loyalty points
  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setSavedAddresses([]);
      setLoyaltyBalance(0);
      return;
    }

    if (user.email) {
      setGuestEmail((prev) => prev || user.email || '');
    }

    void fetchCheckoutUserProfile(user.id).then((profile) => {
      if (!active || !profile) return;
      if (profile.email) setGuestEmail((prev) => prev || profile.email || '');
      if (profile.phone) {
        const normalized = normalizeIndianPhone(profile.phone);
        setGuestPhone((prev) => prev || normalized);
      }
      if (profile.fullName && deliveryMode === 'self') {
        setFullName((prev) => prev || profile.fullName || '');
      }
      if (
        profile.defaultShippingPincode &&
        isValidIndianPincode(profile.defaultShippingPincode)
      ) {
        setPincode((prev) => prev || profile.defaultShippingPincode || '400063');
      }
      setLoyaltyBalance(profile.loyaltyPointsBalance);
    });

    void fetchSavedDeliveryAddresses(user.id).then((addresses) => {
      if (!active) return;
      setSavedAddresses(addresses);
    });

    return () => {
      active = false;
    };
  }, [user?.id, user?.email, deliveryMode]);

  const updatePrefs = (updater: (prev: CartGiftingPreferences) => CartGiftingPreferences) => {
    setPrefs((prev) => {
      const next = updater(prev);
      saveStoredCartGiftingPrefs(next);
      return next;
    });
  };

  const handleModeChange = (nextMode: DeliveryMode) => {
    setDeliveryMode(nextMode);
    setStep1Errors({});
    if (nextMode === 'direct') {
      setHidePriceOnInvoice(true);
      updatePrefs((prev) => ({ ...prev, isGift: true }));
    } else if (nextMode === 'self') {
      setHidePriceOnInvoice(prefs.isGift);
      if (authFullName && !fullName) {
        setFullName(authFullName);
      }
    } else {
      setHidePriceOnInvoice(true);
      updatePrefs((prev) => ({ ...prev, isGift: true }));
    }
  };

  const applySavedAddress = (address: SavedDeliveryAddress) => {
    setFullName(address.recipientName);
    setRecipientOrBuyerPhone(normalizeIndianPhone(address.recipientPhone));
    setStreetLine1(address.streetLine1);
    setStreetLine2(address.streetLine2 ?? '');
    setLandmark(address.landmark ?? '');
    setCity(address.city);
    setStateName(address.state);
    setPincode(address.pincode);
    setStep1Errors({});
  };

  const selectedOrderAddons = useMemo(
    () => addons.filter((addon) => prefs.selectedOrderAddonIds.includes(addon.id)),
    [addons, prefs.selectedOrderAddonIds],
  );
  const orderAddonTotal = useMemo(
    () => selectedOrderAddons.reduce((sum, addon) => sum + addon.price, 0),
    [selectedOrderAddons],
  );

  const couponDiscount = prefs.appliedCoupon?.valid
    ? prefs.appliedCoupon.discount_amount
    : 0;
  const freeShippingCoupon =
    prefs.appliedCoupon?.valid &&
    prefs.appliedCoupon.discount_type === 'free_shipping';

  const maxRedeemablePoints = useMemo(() => {
    if (!user || loyaltyBalance <= 0) return 0;
    const baseEst = estimateOrderBreakdown(items, couponDiscount, deliveryMode, {
      orderAddonTotal,
      freeShippingCoupon,
    });
    const afterCoupon = Math.max(
      0,
      Math.floor(baseEst.merchandiseSubtotal - baseEst.couponDiscount),
    );
    return Math.min(loyaltyBalance, afterCoupon);
  }, [
    user,
    loyaltyBalance,
    items,
    couponDiscount,
    deliveryMode,
    orderAddonTotal,
    freeShippingCoupon,
  ]);

  const pointsToRedeem = redeemLoyalty ? maxRedeemablePoints : 0;

  const breakdown = useMemo(
    () =>
      estimateOrderBreakdown(items, couponDiscount, deliveryMode, {
        orderAddonTotal,
        loyaltyPointsToRedeem: pointsToRedeem,
        freeShippingCoupon,
      }),
    [items, couponDiscount, deliveryMode, orderAddonTotal, pointsToRedeem, freeShippingCoupon],
  );

  const livePincodeSla = useMemo(() => computePincodeSla(pincode), [pincode]);

  const whatsAppPreviewUrl = useMemo(
    () =>
      buildWhatsAppClaimShareUrl({
        recipientName: addresslessName || undefined,
        senderName: authFullName || undefined,
        giftTitle:
          items[0]?.item_type === 'custom_hamper'
            ? items[0].box_name
            : items[0]?.product_title,
        recipientPhone: addresslessPhone || undefined,
      }),
    [addresslessName, authFullName, items, addresslessPhone],
  );

  const handleStep1Submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStep1Errors({});

    const candidate = {
      deliveryMode,
      guestContact: {
        email: guestEmail,
        phone: guestPhone,
      },
      address:
        deliveryMode === 'addressless'
          ? undefined
          : {
              fullName,
              phone: recipientOrBuyerPhone,
              streetLine1,
              streetLine2,
              landmark,
              city,
              state: stateName,
              pincode,
            },
      addresslessRecipient:
        deliveryMode === 'addressless'
          ? {
              recipientName: addresslessName,
              recipientPhone: addresslessPhone,
            }
          : undefined,
      scheduledDeliveryDate,
      deliverySlot,
      hidePriceOnInvoice,
      isGift: prefs.isGift,
      deliveryNote,
    };

    const result = checkoutStep1Schema.safeParse(candidate);
    if (!result.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const key = issue.path.join('.');
        if (!nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setStep1Errors(nextErrors);
      showToast({
        title: 'Please check recipient details',
        description: 'Review the highlighted fields before continuing.',
        variant: 'error',
      });
      return;
    }

    if (scheduledDeliveryDate < minDeliveryDate) {
      setStep1Errors({
        scheduledDeliveryDate: `Earliest available delivery date is ${minDeliveryDate} based on crafting SLA.`,
      });
      return;
    }

    if (deliveryMode !== 'addressless' && isValidIndianPincode(pincode)) {
      void setGlobalPincode(pincode);
    }

    setCompletedSteps((prev) => ({ ...prev, step1: true }));
    setActiveStep(2);
  };

  const handleStep2Continue = () => {
    if (!proofAcknowledged) {
      showToast({
        title: 'Confirm gift proof',
        description: 'Please confirm your personalization details look good.',
        variant: 'default',
      });
      return;
    }
    setCompletedSteps((prev) => ({ ...prev, step2: true }));
    setActiveStep(3);
  };

  const handleApplyCoupon = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = couponInput.trim().toUpperCase();
    if (!trimmed) {
      setCouponMessage({ valid: false, text: 'Enter a promo code to validate.' });
      return;
    }
    setCouponLoading(true);
    const result = await validateCoupon(
      trimmed,
      breakdown.merchandiseSubtotal,
      user?.id ?? null,
    );
    setCouponLoading(false);

    if (result.valid) {
      updatePrefs((prev) => ({ ...prev, appliedCoupon: result }));
      setCouponMessage({ valid: true, text: result.message });
    } else {
      updatePrefs((prev) => ({ ...prev, appliedCoupon: null }));
      setCouponMessage({ valid: false, text: result.message });
    }
  };

  const handleClearCoupon = () => {
    setCouponInput('');
    setCouponMessage(null);
    updatePrefs((prev) => ({ ...prev, appliedCoupon: null }));
  };

  const handlePayWithRazorpay = async () => {
    if (!completedSteps.step1) {
      setActiveStep(1);
      return;
    }

    setPaymentError(null);
    setPaymentProcessing(true);

    const guestToken = getOrCreateGuestToken();
    const isAuthenticated = Boolean(user?.id);

    try {
      setPaymentStageLabel('Syncing your gift bag...');
      await syncDraftToSupabaseCart(user?.id ?? null, items, guestToken);

      setPaymentStageLabel('Reserving order & computing authoritative total...');
      const normalizedGuestPhone = normalizeIndianPhone(guestPhone);
      const orderPayload = {
        guest_token: guestToken,
        guest_email: guestEmail.trim(),
        guest_phone: normalizedGuestPhone,
        delivery_mode: deliveryMode,
        is_gift: prefs.isGift,
        send_to_recipient: deliveryMode === 'direct',
        hide_price_on_invoice:
          deliveryMode === 'direct' || deliveryMode === 'addressless'
            ? true
            : hidePriceOnInvoice,
        is_addressless_gift: deliveryMode === 'addressless',
        scheduled_delivery_date: scheduledDeliveryDate,
        delivery_slot: deliverySlot,
        shipping_address:
          deliveryMode === 'addressless'
            ? null
            : {
                full_name: fullName.trim(),
                phone: normalizeIndianPhone(recipientOrBuyerPhone),
                street_line_1: streetLine1.trim(),
                street_line_2: streetLine2.trim() || undefined,
                landmark: landmark.trim() || undefined,
                city: city.trim(),
                state: stateName.trim(),
                pincode: pincode.trim(),
                country: 'India' as const,
              },
        recipient_contact:
          deliveryMode === 'addressless'
            ? {
                name: addresslessName.trim(),
                phone: addresslessPhone
                  ? normalizeIndianPhone(addresslessPhone)
                  : null,
              }
            : {
                name: fullName.trim(),
                phone: normalizeIndianPhone(recipientOrBuyerPhone),
              },
        order_gift_note: prefs.orderGiftNote.trim() || undefined,
        order_addon_ids: prefs.selectedOrderAddonIds,
        coupon_code: prefs.appliedCoupon?.valid ? prefs.appliedCoupon.code ?? null : null,
        loyalty_points_to_redeem: pointsToRedeem,
        notes: deliveryNote.trim() || undefined,
        items: buildOrderItemsPayload(items),
      };

      const razorpayOrder = await createRazorpayOrder(orderPayload, isAuthenticated);

      setPaymentStageLabel('Opening UPI-prioritized Razorpay Checkout...');
      const paymentResult = await openRazorpayCheckout({
        razorpayOrderId: razorpayOrder.razorpay_order_id,
        amountPaise: razorpayOrder.amount_paise,
        currency: razorpayOrder.currency,
        orderNumber: razorpayOrder.order_number,
        customerName:
          deliveryMode === 'addressless'
            ? authFullName || addresslessName.trim()
            : fullName.trim(),
        customerEmail: guestEmail.trim(),
        customerPhone: normalizedGuestPhone,
      });

      setPaymentStageLabel('Verifying payment signature with Razorpay...');
      const verification = await verifyRazorpayPayment(
        {
          order_id: razorpayOrder.order_id,
          razorpay_order_id: paymentResult.razorpay_order_id,
          razorpay_payment_id: paymentResult.razorpay_payment_id,
          razorpay_signature: paymentResult.razorpay_signature,
          guest_token: guestToken,
        },
        isAuthenticated,
      );

      clearDraftBag();
      saveStoredCartGiftingPrefs({
        isGift: true,
        orderGiftNote: '',
        selectedOrderAddonIds: [],
        appliedCoupon: null,
      });

      showToast({
        title: 'Payment confirmed!',
        description: verification.order_number
          ? `Order ${verification.order_number} is now being crafted.`
          : 'Your gift order has been confirmed.',
        variant: 'success',
      });

      navigate(`/orders/${verification.order_id}/confirmation`);
    } catch (err) {
      if (err instanceof RazorpayCheckoutError) {
        setPaymentError({
          title:
            err.code === 'DISMISSED'
              ? 'Payment paused'
              : err.code === 'MISSING_KEY'
                ? 'Razorpay key required'
                : 'Payment could not be completed',
          message: err.message,
          isConfigMissing: err.code === 'MISSING_KEY',
        });
      } else if (err instanceof CheckoutServiceError) {
        setPaymentError({
          title: err.isConfigMissing
            ? 'Payment backend configuration pending'
            : 'Unable to initiate payment',
          message: err.message,
          isConfigMissing: err.isConfigMissing,
        });
      } else {
        setPaymentError({
          title: 'Unexpected checkout error',
          message:
            err instanceof Error
              ? err.message
              : 'Something went wrong while starting payment. Your bag draft is preserved.',
        });
      }
    } finally {
      setPaymentProcessing(false);
      setPaymentStageLabel('');
    }
  };

  if (items.length === 0) {
    return (
      <section className="mx-auto flex min-h-[calc(100dvh-12rem)] max-w-3xl items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full rounded-sm border border-hairline bg-surface p-8 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-hairline bg-subtle text-brand">
            <Gift className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-serif text-3xl font-medium tracking-tight text-ink">
            Your gift bag is empty
          </h1>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-muted">
            Select a personalized keepsake or build a custom hamper first, then return here for effortless guest-first checkout.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link to="/gift-finder">
              <Button variant="primary">Launch Gift Finder</Button>
            </Link>
            <Link to="/hampers/build">
              <Button variant="secondary">Build a Custom Hamper</Button>
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const step1Summary = (
    <span>
      {deliveryMode === 'addressless'
        ? `WhatsApp Claim for ${addresslessName || 'Recipient'}`
        : deliveryMode === 'direct'
          ? `Direct to ${fullName || 'Recipient'} · ${city || 'India'} ${pincode}`
          : `Deliver to ${fullName || 'You'} · ${city || 'India'} ${pincode}`}{' '}
      · Arrival from {scheduledDeliveryDate}
    </span>
  );

  const step2Summary = (
    <span>
      {items.length} personalized {items.length === 1 ? 'gift' : 'gifts'} reviewed &amp; proof approved
    </span>
  );

  return (
    <div className="min-h-dvh-safe bg-canvas pb-28 lg:pb-14">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-10 space-y-6">
        {/* Header */}
        <header className="flex flex-col gap-2 border-b border-hairline pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-widest text-brand">
              Guest-First Gifting Checkout
            </p>
            <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
              Craft &amp; Send Your Gift
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <Badge variant="trust">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Zero Forced Login
            </Badge>
            <Badge variant="subtle">
              {checkoutMode === 'whatsapp_enquiry' ? (
                <>
                  <MessageCircle className="h-3.5 w-3.5 text-trust" aria-hidden="true" />
                  WhatsApp Concierge Mode
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  Razorpay Verified UPI &amp; Cards
                </>
              )}
            </Badge>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left Column: 3-Step Collapsible Accordion */}
          <div className="space-y-4 lg:col-span-8">
            {/* STEP 1 */}
            <CheckoutStepAccordion
              stepNumber={1}
              title="Delivery Mode & Recipient Details"
              subtitle="Choose direct surprise delivery, personal handover, or addressless WhatsApp claim."
              isActive={activeStep === 1}
              isCompleted={completedSteps.step1}
              summary={step1Summary}
              onEdit={() => setActiveStep(1)}
            >
              <form onSubmit={handleStep1Submit} className="space-y-6" noValidate>
                {/* Delivery Mode Cards */}
                <fieldset className="space-y-2.5">
                  <legend className="text-sm font-medium text-ink">
                    How should this gift reach them?
                  </legend>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {DELIVERY_MODE_OPTIONS.map((option) => {
                      const selected = deliveryMode === option.mode;
                      return (
                        <button
                          key={option.mode}
                          type="button"
                          onClick={() => handleModeChange(option.mode)}
                          aria-pressed={selected}
                          className={[
                            'flex min-h-[88px] flex-col justify-between rounded-sm border p-3.5 text-left transition-colors duration-150 ease-editorial',
                            selected
                              ? 'border-brand bg-[#F8ECE8]/55 ring-1 ring-brand'
                              : 'border-hairline bg-canvas hover:bg-subtle/60',
                          ].join(' ')}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-serif text-sm font-medium text-ink">
                              {option.title}
                            </span>
                            <Badge variant={selected ? 'brand' : 'subtle'}>
                              {option.badge}
                            </Badge>
                          </div>
                          <p className="mt-2 text-xs leading-relaxed text-muted">
                            {option.subtitle}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {/* Buyer / Guest Contact Details (No login wall) */}
                <div className="rounded-sm border border-hairline bg-canvas p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <h3 className="text-sm font-medium text-ink">
                        Your Contact Details (Order Receipt &amp; Tracking)
                      </h3>
                      <p className="text-xs text-muted">
                        {user
                          ? 'Pre-filled from your Giftology account.'
                          : 'Checkout as a guest — no account required.'}
                      </p>
                    </div>
                    {user && (
                      <Badge variant="trust">
                        <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Signed In
                      </Badge>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <Input
                      label="Your Email Address"
                      name="guestEmail"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={guestEmail}
                      error={step1Errors['guestContact.email']}
                      onChange={(e) => setGuestEmail(e.target.value)}
                    />
                    <Input
                      label="Your 10-Digit Mobile Number"
                      name="guestPhone"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      maxLength={14}
                      placeholder="9876543210"
                      value={guestPhone}
                      error={step1Errors['guestContact.phone']}
                      onChange={(e) =>
                        setGuestPhone(normalizeIndianPhone(e.target.value))
                      }
                      hint="For SMS/WhatsApp order & tracking alerts."
                    />
                  </div>
                </div>

                {/* Mode-Specific Recipient / Address Section */}
                {deliveryMode === 'addressless' ? (
                  <div className="rounded-sm border border-trust/30 bg-[#EBF2EF]/40 p-4 space-y-4">
                    <div className="flex items-start gap-3">
                      <MessageCircle
                        className="mt-0.5 h-5 w-5 shrink-0 text-trust"
                        aria-hidden="true"
                      />
                      <div className="space-y-1">
                        <h3 className="font-serif text-base font-medium text-ink">
                          Addressless “Send via WhatsApp Link” Gifting
                        </h3>
                        <p className="text-xs leading-relaxed text-muted">
                          Street address fields are hidden. Once you complete payment, we generate a private{' '}
                          <code className="rounded bg-surface px-1 py-0.5 text-ink">
                            /claim/:token
                          </code>{' '}
                          link. Share it on WhatsApp so your recipient enters their own address and preferred delivery date—prices are never shown.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                      <Input
                        label="Recipient’s Name"
                        name="addresslessRecipientName"
                        type="text"
                        placeholder="e.g. Meera Kapoor"
                        value={addresslessName}
                        error={step1Errors['addresslessRecipient.recipientName']}
                        onChange={(e) => setAddresslessName(e.target.value)}
                      />
                      <Input
                        label="Recipient’s WhatsApp / Phone (Optional)"
                        name="addresslessRecipientPhone"
                        type="tel"
                        inputMode="numeric"
                        maxLength={14}
                        placeholder="9876543210"
                        value={addresslessPhone}
                        error={step1Errors['addresslessRecipient.recipientPhone']}
                        onChange={(e) =>
                          setAddresslessPhone(normalizeIndianPhone(e.target.value))
                        }
                        hint="Optional — pre-fills your WhatsApp share link."
                      />
                    </div>

                    <div className="rounded-sm border border-hairline bg-surface p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-muted">
                        WhatsApp invite preview ready after payment.
                      </span>
                      <a
                        href={whatsAppPreviewUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-trust underline underline-offset-4"
                      >
                        Preview WhatsApp Message Format
                      </a>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Saved addresses quick pick for signed-in users */}
                    {savedAddresses.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-medium uppercase tracking-wider text-muted">
                          Saved Addresses
                        </p>
                        <div className="flex gap-2.5 overflow-x-auto pb-1">
                          {savedAddresses.map((addr) => (
                            <button
                              key={addr.id}
                              type="button"
                              onClick={() => applySavedAddress(addr)}
                              className="min-h-[44px] w-56 shrink-0 rounded-sm border border-hairline bg-canvas p-2.5 text-left hover:bg-subtle transition-colors"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-semibold text-ink">
                                  {addr.label}
                                </span>
                                <span className="text-[11px] text-muted tabular-nums">
                                  {addr.pincode}
                                </span>
                              </div>
                              <p className="mt-1 truncate text-xs text-muted">
                                {addr.recipientName} · {addr.city}
                              </p>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                      <Input
                        label={
                          deliveryMode === 'direct'
                            ? 'Recipient’s Full Name'
                            : 'Your Full Name'
                        }
                        name="addressFullName"
                        type="text"
                        autoComplete="name"
                        placeholder={
                          deliveryMode === 'direct'
                            ? 'e.g. Riya Deshmukh'
                            : 'Your full name'
                        }
                        value={fullName}
                        error={step1Errors['address.fullName']}
                        onChange={(e) => setFullName(e.target.value)}
                      />
                      <Input
                        label={
                          deliveryMode === 'direct'
                            ? 'Recipient’s Phone (courier coordination only — price is never shared)'
                            : 'Delivery Mobile Number'
                        }
                        name="addressPhone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel-national"
                        maxLength={14}
                        placeholder="9876543210"
                        value={recipientOrBuyerPhone}
                        error={step1Errors['address.phone']}
                        onChange={(e) =>
                          setRecipientOrBuyerPhone(normalizeIndianPhone(e.target.value))
                        }
                      />
                    </div>

                    <Input
                      label={
                        deliveryMode === 'direct'
                          ? 'Recipient’s Delivery Address'
                          : 'Your Delivery Address'
                      }
                      name="streetLine1"
                      type="text"
                      autoComplete="address-line1"
                      placeholder="Flat / House No., Building, Street"
                      value={streetLine1}
                      error={step1Errors['address.streetLine1']}
                      onChange={(e) => setStreetLine1(e.target.value)}
                    />

                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                      <Input
                        label="Area / Locality (Optional)"
                        name="streetLine2"
                        type="text"
                        autoComplete="address-line2"
                        placeholder="Apartment, Sector, Road"
                        value={streetLine2}
                        onChange={(e) => setStreetLine2(e.target.value)}
                      />
                      <Input
                        label="Landmark (Optional)"
                        name="landmark"
                        type="text"
                        placeholder="Near park, metro station..."
                        value={landmark}
                        onChange={(e) => setLandmark(e.target.value)}
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                      <Input
                        label="City"
                        name="city"
                        type="text"
                        autoComplete="address-level2"
                        placeholder="Mumbai"
                        value={city}
                        error={step1Errors['address.city']}
                        onChange={(e) => setCity(e.target.value)}
                      />
                      <Input
                        label="State"
                        name="state"
                        type="text"
                        autoComplete="address-level1"
                        placeholder="Maharashtra"
                        value={stateName}
                        error={step1Errors['address.state']}
                        onChange={(e) => setStateName(e.target.value)}
                      />
                      <Input
                        label="6-Digit Pincode"
                        name="pincode"
                        type="text"
                        inputMode="numeric"
                        autoComplete="postal-code"
                        maxLength={6}
                        placeholder="400063"
                        value={pincode}
                        error={step1Errors['address.pincode']}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                          setPincode(digits);
                        }}
                      />
                    </div>

                    {/* Live Pincode SLA Readout */}
                    <div className="rounded-sm border border-hairline bg-subtle/50 p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-ink">
                        <MapPin className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                        <span>
                          {livePincodeSla.isValid
                            ? `${livePincodeSla.cityHint} (${livePincodeSla.pincode}) · ${livePincodeSla.dispatchTargetLabel}`
                            : 'Enter a valid 6-digit Indian pincode to check courier SLA.'}
                        </span>
                      </div>
                      {livePincodeSla.isValid && (
                        <Badge
                          variant={
                            livePincodeSla.tier === 'standard_express'
                              ? 'subtle'
                              : 'trust'
                          }
                        >
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {livePincodeSla.tierLabel}
                        </Badge>
                      )}
                    </div>
                  </div>
                )}

                {/* Scheduled Delivery Date Picker & Slot */}
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="scheduledDeliveryDate"
                      className="block text-sm font-medium text-ink"
                    >
                      Scheduled Delivery Date
                    </label>
                    <div className="relative">
                      <input
                        id="scheduledDeliveryDate"
                        name="scheduledDeliveryDate"
                        type="date"
                        min={minDeliveryDate}
                        value={scheduledDeliveryDate}
                        onChange={(e) => setScheduledDeliveryDate(e.target.value)}
                        className="min-h-[44px] w-full rounded-sm border border-hairline bg-surface px-3.5 py-2.5 text-[16px] text-ink focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink"
                      />
                    </div>
                    {step1Errors.scheduledDeliveryDate ? (
                      <p role="alert" className="text-xs font-medium text-brand">
                        {step1Errors.scheduledDeliveryDate}
                      </p>
                    ) : (
                      <p className="inline-flex items-center gap-1 text-xs text-muted">
                        <Calendar className="h-3.5 w-3.5 text-trust" aria-hidden="true" />
                        Earliest arrival {minDeliveryDate} (includes {maxSlaDays}-day crafting &amp; dispatch SLA).
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="deliverySlot"
                      className="block text-sm font-medium text-ink"
                    >
                      Preferred Delivery Window
                    </label>
                    <select
                      id="deliverySlot"
                      name="deliverySlot"
                      value={deliverySlot}
                      onChange={(e) => setDeliverySlot(e.target.value)}
                      className="min-h-[44px] w-full rounded-sm border border-hairline bg-surface px-3.5 py-2.5 text-[16px] text-ink focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink"
                    >
                      {DELIVERY_SLOTS.map((slot) => (
                        <option key={slot.id} value={slot.id}>
                          {slot.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Price hiding + Delivery note */}
                <div className="space-y-3 rounded-sm border border-hairline bg-canvas p-3.5">
                  <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={
                        deliveryMode === 'direct' || deliveryMode === 'addressless'
                          ? true
                          : hidePriceOnInvoice
                      }
                      disabled={deliveryMode === 'direct' || deliveryMode === 'addressless'}
                      onChange={(e) => setHidePriceOnInvoice(e.target.checked)}
                      className="mt-1 h-5 w-5 shrink-0 rounded-sm border-hairline accent-brand"
                    />
                    <div className="space-y-0.5">
                      <span className="block text-sm font-medium text-ink">
                        Hide prices on printed packing slip / gift invoice
                      </span>
                      <span className="block text-xs text-muted">
                        {deliveryMode === 'direct' || deliveryMode === 'addressless'
                          ? 'Automatically locked ON for surprise recipient gifting.'
                          : 'Toggle on if you plan to hand over the sealed box directly.'}
                      </span>
                    </div>
                  </label>

                  <Textarea
                    label="Courier or Concierge Instructions (Optional)"
                    name="deliveryNote"
                    rows={2}
                    maxLength={240}
                    placeholder="Gate code, concierge instructions, or call-before-delivery preference..."
                    value={deliveryNote}
                    onChange={(e) => setDeliveryNote(e.target.value)}
                  />
                </div>

                <div className="flex justify-end">
                  <Button type="submit" variant="primary" size="lg">
                    Continue to Proof Review
                  </Button>
                </div>
              </form>
            </CheckoutStepAccordion>

            {/* STEP 2 */}
            <CheckoutStepAccordion
              stepNumber={2}
              title="Gift Touch & Proof Review"
              subtitle="Verify your personalization notes, cropped photos, wraps, and QR video cards before payment."
              isActive={activeStep === 2}
              isCompleted={completedSteps.step2}
              summary={step2Summary}
              onEdit={() => setActiveStep(2)}
            >
              <div className="space-y-4">
                <div className="space-y-3">
                  {items.map((item) => (
                    <GiftProofCard
                      key={item.id}
                      item={item}
                      onEditPersonalization={(target) => setEditingItem(target)}
                    />
                  ))}
                </div>

                {(prefs.orderGiftNote.trim() || selectedOrderAddons.length > 0) && (
                  <div className="rounded-sm border border-hairline bg-subtle/40 p-4 space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                      Order-Level Gift Touches
                    </p>
                    {selectedOrderAddons.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedOrderAddons.map((addon) => (
                          <Badge key={addon.id} variant="brand">
                            {addon.title} (+{formatINR(addon.price)})
                          </Badge>
                        ))}
                      </div>
                    )}
                    {prefs.orderGiftNote.trim() && (
                      <p className="font-serif text-sm italic text-ink">
                        “{prefs.orderGiftNote}”
                      </p>
                    )}
                  </div>
                )}

                <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-sm border border-hairline bg-canvas p-3.5">
                  <input
                    type="checkbox"
                    checked={proofAcknowledged}
                    onChange={(e) => setProofAcknowledged(e.target.checked)}
                    className="mt-1 h-5 w-5 shrink-0 rounded-sm border-hairline accent-brand"
                  />
                  <span className="text-xs leading-relaxed text-ink">
                    I have reviewed the spelling of recipient names, gift messages, and cropped photo proofs above.
                  </span>
                </label>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setActiveStep(1)}
                  >
                    Back to Delivery
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    onClick={handleStep2Continue}
                  >
                    Approve Proof &amp; Continue to Payment
                  </Button>
                </div>
              </div>
            </CheckoutStepAccordion>

            {/* STEP 3 */}
            <CheckoutStepAccordion
              stepNumber={3}
              title={
                checkoutMode === 'whatsapp_enquiry'
                  ? 'Summary & WhatsApp Enquiry'
                  : 'Payment & Discounts'
              }
              subtitle={
                checkoutMode === 'whatsapp_enquiry'
                  ? 'Review itemized totals and send your curated gift selection directly on WhatsApp.'
                  : 'Apply promo codes or loyalty points and pay via UPI, Card, or Netbanking.'
              }
              isActive={activeStep === 3}
              isCompleted={false}
            >
              <div className="space-y-5">
                {/* Coupon form */}
                <form onSubmit={handleApplyCoupon} className="space-y-2">
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <Input
                        label="Promo or Gift Code"
                        name="checkoutCoupon"
                        type="text"
                        placeholder="Enter coupon code"
                        value={couponInput}
                        onChange={(e) => {
                          setCouponInput(e.target.value.toUpperCase());
                          if (couponMessage && !couponMessage.valid) {
                            setCouponMessage(null);
                          }
                        }}
                      />
                    </div>
                    {prefs.appliedCoupon?.valid ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={handleClearCoupon}
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                        <span>Remove</span>
                      </Button>
                    ) : (
                      <Button
                        type="submit"
                        variant="secondary"
                        isLoading={couponLoading}
                      >
                        <Tag className="h-4 w-4" aria-hidden="true" />
                        <span>Apply</span>
                      </Button>
                    )}
                  </div>
                  {couponMessage && (
                    <p
                      role="status"
                      className={[
                        'text-xs font-medium',
                        couponMessage.valid ? 'text-trust' : 'text-brand',
                      ].join(' ')}
                    >
                      {couponMessage.text}
                    </p>
                  )}
                </form>

                {/* Spendable Loyalty Points Toggle */}
                {user ? (
                  <div className="rounded-sm border border-hairline bg-canvas p-3.5">
                    <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={redeemLoyalty}
                        disabled={maxRedeemablePoints <= 0}
                        onChange={(e) => setRedeemLoyalty(e.target.checked)}
                        className="mt-1 h-5 w-5 shrink-0 rounded-sm border-hairline accent-brand"
                      />
                      <div className="flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-ink">
                            <Coins className="h-4 w-4 text-brand" aria-hidden="true" />
                            Redeem Giftology Loyalty Points
                          </span>
                          <Badge variant="subtle" className="tabular-nums">
                            {loyaltyBalance} pts available
                          </Badge>
                        </div>
                        <p className="text-xs text-muted">
                          {maxRedeemablePoints > 0
                            ? `Use ${maxRedeemablePoints} pts to save ${formatINR(maxRedeemablePoints)} (verified server-side).`
                            : 'Earn 5% back in points on every gift order.'}
                        </p>
                      </div>
                    </label>
                  </div>
                ) : (
                  <div className="rounded-sm border border-hairline bg-subtle/50 p-3 text-xs text-muted flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                    <span>
                      Checking out as guest — you can claim loyalty points for this order in 1 tap on your confirmation page.
                    </span>
                  </div>
                )}

                {/* Itemized Price Preview */}
                <div className="rounded-sm border border-hairline bg-canvas p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-serif text-base font-medium text-ink">
                      Estimated Price Breakdown
                    </h3>
                    <Badge variant="subtle">Client Preview</Badge>
                  </div>

                  <dl className="space-y-2 text-sm">
                    <div className="flex items-center justify-between">
                      <dt className="text-muted">Items Subtotal</dt>
                      <dd className="font-medium text-ink tabular-nums">
                        {formatINR(breakdown.itemsSubtotal)}
                      </dd>
                    </div>
                    {breakdown.addonsTotal > 0 && (
                      <div className="flex items-center justify-between">
                        <dt className="text-muted">Gift Add-ons &amp; Personalization</dt>
                        <dd className="font-medium text-ink tabular-nums">
                          {formatINR(breakdown.addonsTotal)}
                        </dd>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <dt className="text-muted">Gift-Boxed Shipping</dt>
                      <dd className="font-medium text-trust tabular-nums">
                        {breakdown.shippingAmount === 0
                          ? 'Free'
                          : formatINR(breakdown.shippingAmount)}
                      </dd>
                    </div>
                    {breakdown.totalDiscount > 0 && (
                      <div className="flex items-center justify-between text-trust">
                        <dt>Discounts &amp; Loyalty</dt>
                        <dd className="font-medium tabular-nums">
                          -{formatINR(breakdown.totalDiscount)}
                        </dd>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-xs text-muted">
                      <dt>Included GST (est. 18%)</dt>
                      <dd className="tabular-nums">
                        {formatINR(breakdown.estimatedGstAmount)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between border-t border-hairline pt-2.5 text-base font-semibold text-ink">
                      <dt>Estimated Total</dt>
                      <dd className="tabular-nums">{formatINR(breakdown.estimatedTotal)}</dd>
                    </div>
                  </dl>

                  <p className="text-[11px] leading-relaxed text-muted">
                    {checkoutMode === 'whatsapp_enquiry'
                      ? 'Send your gift selection directly to our studio concierge on WhatsApp to confirm customization, shipping, and payment.'
                      : 'Authoritative pricing, add-ons, coupons, loyalty points, GST, and shipping are computed strictly server-side before charging via Razorpay.'}
                  </p>
                </div>

                {paymentError && (
                  <div
                    role="alert"
                    className="rounded-sm border border-brand/40 bg-[#F8ECE8] p-3.5 text-xs text-ink space-y-1"
                  >
                    <div className="flex items-center gap-2 font-semibold text-brand">
                      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{paymentError.title}</span>
                    </div>
                    <p className="leading-relaxed text-muted">{paymentError.message}</p>
                  </div>
                )}

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={paymentProcessing}
                    onClick={() => setActiveStep(2)}
                  >
                    Back to Proof Review
                  </Button>
                  {checkoutMode === 'whatsapp_enquiry' ? (
                    <Button
                      type="button"
                      variant="primary"
                      size="lg"
                      onClick={() => setIsEnquiryOpen(true)}
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden="true" />
                      <span>
                        Enquire on WhatsApp for These Items · {formatINR(breakdown.estimatedTotal)}
                      </span>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="primary"
                      size="lg"
                      isLoading={paymentProcessing}
                      onClick={handlePayWithRazorpay}
                    >
                      <Lock className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {paymentProcessing
                          ? paymentStageLabel || 'Processing...'
                          : `Pay Securely with UPI / Card · ${formatINR(breakdown.estimatedTotal)}`}
                      </span>
                    </Button>
                  )}
                </div>
              </div>
            </CheckoutStepAccordion>
          </div>

          {/* Right Column: Desktop Sticky Order Summary */}
          <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-24">
            <div className="rounded-sm border border-hairline bg-surface p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-hairline pb-3">
                <h2 className="font-serif text-lg font-medium text-ink">
                  Order Summary
                </h2>
                <span className="text-xs text-muted tabular-nums">
                  {items.reduce((sum, item) => sum + item.quantity, 0)} items
                </span>
              </div>

              <ul className="space-y-3 max-h-64 overflow-y-auto pr-1">
                {items.map((item) => {
                  const title =
                    item.item_type === 'custom_hamper'
                      ? item.box_name
                      : item.product_title;
                  return (
                    <li key={item.id} className="flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-ink line-clamp-1">{title}</p>
                        <p className="text-muted">Qty {item.quantity}</p>
                      </div>
                      <span className="font-medium text-ink tabular-nums shrink-0">
                        {formatINR(item.line_total)}
                      </span>
                    </li>
                  );
                })}
              </ul>

              <dl className="space-y-2 border-t border-hairline pt-3 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-muted">Subtotal</dt>
                  <dd className="font-medium text-ink tabular-nums">
                    {formatINR(breakdown.itemsSubtotal)}
                  </dd>
                </div>
                {breakdown.addonsTotal > 0 && (
                  <div className="flex items-center justify-between">
                    <dt className="text-muted">Gift Add-ons</dt>
                    <dd className="font-medium text-ink tabular-nums">
                      {formatINR(breakdown.addonsTotal)}
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <dt className="text-muted">Shipping</dt>
                  <dd className="font-medium text-trust tabular-nums">
                    {breakdown.shippingAmount === 0
                      ? 'Free'
                      : formatINR(breakdown.shippingAmount)}
                  </dd>
                </div>
                {breakdown.totalDiscount > 0 && (
                  <div className="flex items-center justify-between text-trust">
                    <dt>Discount</dt>
                    <dd className="font-medium tabular-nums">
                      -{formatINR(breakdown.totalDiscount)}
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between text-xs text-muted">
                  <dt>GST (est. included)</dt>
                  <dd className="tabular-nums">
                    {formatINR(breakdown.estimatedGstAmount)}
                  </dd>
                </div>
                <div className="flex items-center justify-between border-t border-hairline pt-2.5 text-base font-semibold text-ink">
                  <dt>Estimated Total</dt>
                  <dd className="tabular-nums">{formatINR(breakdown.estimatedTotal)}</dd>
                </div>
              </dl>

              <div className="space-y-2 rounded-sm border border-hairline bg-canvas p-3 text-xs text-muted">
                <p className="flex items-center gap-2 text-ink font-medium">
                  <Truck className="h-4 w-4 text-trust shrink-0" aria-hidden="true" />
                  <span>Always-Available Craft &amp; Dispatch Guarantee</span>
                </p>
                <p className="flex items-center gap-2">
                  <PackageCheck className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                  <span>Signature Giftology keepsake box &amp; price-free slip</span>
                </p>
                <p className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-trust shrink-0" aria-hidden="true" />
                  <span>UPI (GPay, PhonePe, Paytm), Cards &amp; Netbanking</span>
                </p>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Mobile Sticky Safe-Bottom Summary Footer */}
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-surface/95 px-4 pt-3 backdrop-blur-sm lg:hidden">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-muted">
              Estimated Total
            </span>
            <span className="text-lg font-semibold text-ink tabular-nums">
              {formatINR(breakdown.estimatedTotal)}
            </span>
          </div>

          {activeStep === 1 && (
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                const formEl = document.querySelector<HTMLFormElement>(
                  'section[aria-label^="Step 1"] form',
                );
                formEl?.requestSubmit();
              }}
            >
              Continue to Proof
            </Button>
          )}
          {activeStep === 2 && (
            <Button type="button" variant="primary" onClick={handleStep2Continue}>
              Continue to Payment
            </Button>
          )}
          {activeStep === 3 && (
            checkoutMode === 'whatsapp_enquiry' ? (
              <Button
                type="button"
                variant="primary"
                onClick={() => setIsEnquiryOpen(true)}
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                <span>Enquire on WhatsApp</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                isLoading={paymentProcessing}
                onClick={handlePayWithRazorpay}
              >
                Pay with UPI / Card
              </Button>
            )
          )}
        </div>
      </div>

      <PersonalizationEditModal
        isOpen={Boolean(editingItem)}
        item={editingItem}
        onClose={() => setEditingItem(null)}
        onSaved={(title) =>
          showToast({
            title: 'Gift note updated',
            description: `Proof refreshed for ${title}.`,
            variant: 'success',
          })
        }
      />

      <WhatsAppEnquiryModal
        isOpen={isEnquiryOpen}
        onClose={() => setIsEnquiryOpen(false)}
        source="checkout"
        items={enquiryItems}
        estimatedTotal={breakdown.estimatedTotal}
        draftItemsToSync={items}
        initialName={fullName || addresslessName || authFullName || ''}
        initialPhone={guestPhone || recipientOrBuyerPhone || addresslessPhone || ''}
        initialNote={[prefs.orderGiftNote, deliveryNote].filter(Boolean).join(' · ')}
      />
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Gift,
  MapPin,
  Package,
  ShieldCheck,
} from 'lucide-react';
import { Badge, Button, Input, Skeleton } from '@/design-system';
import { useToast } from '@/app/providers';
import { computePincodeSla, isValidIndianPincode } from '@/lib/pincodeSla';
import {
  getGiftClaimByToken,
  submitGiftClaim,
} from '@/services/claimService';

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(0, days));
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatReadableDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function ClaimGiftPage() {
  const { token = '' } = useParams<{ token: string }>();
  const { showToast } = useToast();

  const {
    data: claim,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['gift-claim', token],
    queryFn: () => getGiftClaimByToken(token),
    enabled: Boolean(token),
    retry: 1,
  });

  const [recipientName, setRecipientName] = useState('');
  const [phone, setPhone] = useState('');
  const [pincode, setPincode] = useState('');
  const [streetLine1, setStreetLine1] = useState('');
  const [streetLine2, setStreetLine2] = useState('');
  const [landmark, setLandmark] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [preferredDate, setPreferredDate] = useState('');
  const [claimedResult, setClaimedResult] = useState<{
    preferred_delivery_date: string;
    claimed_at: string;
  } | null>(null);

  const minDeliveryDate = useMemo(
    () => addDaysIso(claim?.max_sla_days ?? 2),
    [claim?.max_sla_days],
  );

  useEffect(() => {
    if (!claim) return;
    if (claim.recipient_name && !recipientName) {
      setRecipientName(claim.recipient_name);
    }
    if (!preferredDate) {
      setPreferredDate(minDeliveryDate);
    }
  }, [claim, recipientName, preferredDate, minDeliveryDate]);

  const pincodeValid = isValidIndianPincode(pincode);
  const slaResult = useMemo(
    () => (pincode.trim().length >= 6 ? computePincodeSla(pincode) : null),
    [pincode],
  );

  useEffect(() => {
    if (slaResult?.isValid && slaResult.cityHint !== 'India' && !city) {
      setCity(slaResult.cityHint);
    }
  }, [slaResult, city]);

  const claimMutation = useMutation({
    mutationFn: () =>
      submitGiftClaim({
        token,
        address: {
          recipient_name: recipientName,
          street_line_1: streetLine1,
          street_line_2: streetLine2,
          landmark,
          city,
          state: stateName,
          pincode,
          country: 'India',
        },
        phone,
        preferredDate,
      }),
    onSuccess: (res) => {
      setClaimedResult({
        preferred_delivery_date: res.preferred_delivery_date,
        claimed_at: res.claimed_at,
      });
      showToast({
        title: 'Gift accepted!',
        description: `We scheduled delivery for ${formatReadableDate(res.preferred_delivery_date)}.`,
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      showToast({
        title: 'Could not claim gift',
        description: err.message,
        variant: 'error',
      });
    },
  });

  if (isLoading) {
    return (
      <section className="mx-auto max-w-2xl px-4 py-12 sm:px-6 space-y-5">
        <Skeleton className="h-10 w-64 mx-auto" />
        <Skeleton className="h-72 w-full" />
      </section>
    );
  }

  if (error || !claim) {
    return (
      <section className="mx-auto flex min-h-dvh-safe max-w-xl items-center justify-center px-4 py-12">
        <div className="w-full rounded-sm border border-hairline bg-surface p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-subtle text-brand">
            <Gift className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-serif text-2xl font-medium text-ink">
            Gift claim link not found
          </h1>
          <p className="text-sm text-muted">
            Please double-check the WhatsApp link you received from the sender.
          </p>
          <Link to="/" className="inline-block pt-2">
            <Button variant="primary">Visit Giftology</Button>
          </Link>
        </div>
      </section>
    );
  }

  if (claim.status === 'expired') {
    return (
      <section className="mx-auto flex min-h-dvh-safe max-w-xl items-center justify-center px-4 py-12">
        <div className="w-full rounded-sm border border-hairline bg-surface p-8 text-center space-y-4">
          <Badge variant="subtle">Claim Window Closed</Badge>
          <h1 className="font-serif text-2xl font-medium text-ink sm:text-3xl">
            This gift claim link has expired
          </h1>
          <p className="text-sm leading-relaxed text-muted">
            The claim window for this surprise from {claim.sender_name} closed on{' '}
            {formatReadableDate(claim.expires_at)}. Ask them to reach out to Giftology support if they’d like to reissue it.
          </p>
          <Link to="/" className="inline-block pt-2">
            <Button variant="secondary">Explore Giftology</Button>
          </Link>
        </div>
      </section>
    );
  }

  const effectiveClaimedDate =
    claimedResult?.preferred_delivery_date ?? claim.preferred_delivery_date;

  if (claim.status === 'claimed' || claimedResult) {
    return (
      <section className="mx-auto flex min-h-dvh-safe max-w-xl items-center justify-center px-4 py-12 safe-bottom">
        <div className="w-full rounded-sm border border-trust/35 bg-surface p-6 sm:p-10 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#EBF2EF] text-trust">
            <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <Badge variant="trust">Gift Claimed</Badge>
            <h1 className="font-serif text-3xl font-medium text-ink">
              Your surprise is on its way!
            </h1>
            <p className="text-sm leading-relaxed text-muted">
              Thank you, {recipientName || claim.recipient_name || 'friend'}. We’ve locked in your address and notified {claim.sender_name} that their gift is moving into packing.
            </p>
          </div>

          <div className="rounded-sm border border-hairline bg-canvas p-4 text-left space-y-2">
            <p className="text-xs font-medium uppercase tracking-wider text-muted">
              Preferred Delivery Window
            </p>
            <p className="font-serif text-lg font-medium text-ink">
              {formatReadableDate(effectiveClaimedDate)}
            </p>
            <p className="text-xs text-muted">
              Courier updates will be coordinated via SMS/WhatsApp on your contact number.
            </p>
          </div>

          <Link to="/" className="inline-block">
            <Button variant="secondary">Discover Giftology</Button>
          </Link>
        </div>
      </section>
    );
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pincodeValid) {
      showToast({
        title: 'Enter a valid 6-digit Indian pincode',
        variant: 'error',
      });
      return;
    }
    if (phone.replace(/\D/g, '').length < 10) {
      showToast({
        title: 'Enter a valid 10-digit mobile number',
        variant: 'error',
      });
      return;
    }
    claimMutation.mutate();
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12 space-y-6 safe-bottom">
      {/* Zero-Price Surprise Header */}
      <header className="rounded-sm border border-hairline bg-surface p-6 sm:p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F8ECE8] text-brand">
          <Gift className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-widest text-brand">
            Private Gift Invitation
          </p>
          <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
            {claim.sender_name} sent you a surprise gift from Giftology!
          </h1>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-muted">
            Confirm where and when you’d love to receive it. All prices are kept private.
          </p>
        </div>

        {/* Non-monetary gift preview list */}
        {claim.item_titles.length > 0 && (
          <div className="rounded-sm border border-hairline bg-canvas p-4 text-left space-y-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted">
              <Package className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              <span>Waiting Inside Your Box</span>
            </p>
            <ul className="space-y-1.5 text-sm text-ink">
              {claim.item_titles.map((item, idx) => (
                <li key={`${item.title}-${idx}`} className="flex items-center justify-between gap-2">
                  <span className="font-medium">{item.title}</span>
                  <span className="text-xs text-muted shrink-0">
                    {item.variant_label} × {item.quantity}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="inline-flex items-center gap-1.5 text-xs text-muted">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Claim link valid until {formatReadableDate(claim.expires_at)}</span>
        </p>
      </header>

      {/* Delivery Pincode + Address Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-sm border border-hairline bg-surface p-6 sm:p-8 space-y-6"
      >
        {/* Step 1: Pincode SLA Check */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-brand" aria-hidden="true" />
            <h2 className="font-serif text-xl font-medium text-ink">
              1. Check Your Delivery Pincode
            </h2>
          </div>

          <Input
            label="6-Digit Indian Pincode"
            inputMode="numeric"
            maxLength={6}
            value={pincode}
            onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="e.g. 400063"
            error={
              pincode.length === 6 && !pincodeValid
                ? 'Please enter a valid 6-digit Indian pincode.'
                : undefined
            }
            required
          />

          {slaResult && slaResult.isValid && (
            <div className="rounded-sm border border-trust/35 bg-[#EBF2EF]/70 p-3.5 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="trust">{slaResult.tierLabel}</Badge>
                <span className="text-xs font-medium text-ink">
                  {slaResult.cityHint} · {slaResult.dispatchTargetLabel}
                </span>
              </div>
              <p className="text-xs text-muted">{slaResult.cutoffHeadline}</p>
            </div>
          )}
        </div>

        {/* Step 2: Address & Contact */}
        <div className="space-y-4 border-t border-hairline pt-6">
          <h2 className="font-serif text-xl font-medium text-ink">
            2. Where Should We Deliver?
          </h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Recipient Full Name"
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              placeholder="Your full name"
              required
            />
            <Input
              type="tel"
              inputMode="tel"
              label="Mobile Number (Courier Coordination)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10-digit mobile number"
              hint="Used only by courier partner — prices are never shared."
              required
            />
          </div>

          <Input
            label="House / Flat / Street Address"
            value={streetLine1}
            onChange={(e) => setStreetLine1(e.target.value)}
            placeholder="Flat 402, Rosewood Residency, MG Road"
            required
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Apartment / Area (Optional)"
              value={streetLine2}
              onChange={(e) => setStreetLine2(e.target.value)}
              placeholder="Locality or sector"
            />
            <Input
              label="Landmark (Optional)"
              value={landmark}
              onChange={(e) => setLandmark(e.target.value)}
              placeholder="Near City Park"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Mumbai"
              required
            />
            <Input
              label="State"
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              placeholder="Maharashtra"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="claim-preferred-date"
              className="flex items-center gap-1.5 text-sm font-medium text-ink"
            >
              <Calendar className="h-4 w-4 text-brand" aria-hidden="true" />
              <span>Preferred Delivery Date</span>
            </label>
            <input
              id="claim-preferred-date"
              type="date"
              min={minDeliveryDate}
              value={preferredDate}
              onChange={(e) => setPreferredDate(e.target.value)}
              required
              className="min-h-[44px] w-full rounded-sm border border-hairline bg-surface px-3.5 py-2.5 text-[16px] text-ink focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink"
            />
            <p className="text-xs text-muted">
              Earliest dispatch date includes {claim.max_sla_days} day(s) of handcrafting & wrapping.
            </p>
          </div>
        </div>

        <div className="space-y-3 border-t border-hairline pt-5">
          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            isLoading={claimMutation.isPending}
          >
            Confirm Address & Accept Gift
          </Button>
          <p className="flex items-center justify-center gap-1.5 text-xs text-muted">
            <ShieldCheck className="h-3.5 w-3.5 text-trust" aria-hidden="true" />
            <span>Your address stays private with Giftology fulfillment only.</span>
          </p>
        </div>
      </form>
    </div>
  );
}

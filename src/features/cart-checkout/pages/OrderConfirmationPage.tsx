import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Gift,
  Heart,
  Mail,
  MessageCircle,
  Mic,
  Package,
  QrCode,
  Sparkles,
  Square,
  Upload,
  Video,
} from 'lucide-react';
import { Badge, Button, Input, Skeleton, Textarea } from '@/design-system';
import { useAuth, useToast } from '@/app/providers';
import { formatINR } from '@/lib/formatters';
import {
  createGuestQuickAccount,
  fetchOrderConfirmation,
  linkGuestOrderToAuthenticatedUser,
  readStoredGuestToken,
  type OrderConfirmationDetail,
} from '@/services/orderService';
import {
  MAX_UNWRAP_MEDIA_BYTES,
  saveOrderUnwrapCard,
  uploadUnwrapMedia,
  validateUnwrapMediaFile,
  type UnwrapMediaType,
  type UnwrapTheme,
} from '@/services/unwrapService';

const THEME_OPTIONS: Array<{
  id: UnwrapTheme;
  label: string;
  swatchClass: string;
}> = [
  { id: 'editorial_warm', label: 'Warm Alabaster', swatchClass: 'bg-[#FAF8F5] border-hairline' },
  { id: 'terracotta_celebration', label: 'Terracotta Seal', swatchClass: 'bg-[#B45B3E] border-[#B45B3E]' },
  { id: 'pine_keepsake', label: 'Deep Pine', swatchClass: 'bg-[#214E3E] border-[#214E3E]' },
  { id: 'midnight_gold', label: 'Charcoal & Brass', swatchClass: 'bg-[#191817] border-[#191817]' },
];

const MILESTONE_STEPS = [
  { key: 'paid', label: 'Order Confirmed' },
  { key: 'processing_fulfillment', label: 'Crafting & Personalizing' },
  { key: 'ready_to_pack', label: 'Packed in Gift Box' },
  { key: 'dispatched', label: 'On the Way' },
  { key: 'delivered', label: 'Delivered' },
] as const;

function getMilestoneIndex(status: string, fulfillmentStatus: string): number {
  if (status === 'delivered' || fulfillmentStatus === 'delivered') return 4;
  if (status === 'dispatched' || fulfillmentStatus === 'dispatched') return 3;
  if (status === 'ready_to_pack' || fulfillmentStatus === 'ready_to_pack') return 2;
  if (status === 'processing_fulfillment' || fulfillmentStatus === 'proof_review') return 1;
  if (status === 'paid') return 0;
  return 0;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

function formatDateOnly(iso: string | null): string {
  if (!iso) return 'Flexible';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

function getPreferredRecorderMime(kind: 'video' | 'audio'): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates =
    kind === 'video'
      ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
      : ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime));
}

export function OrderConfirmationPage() {
  const { id: orderId = '' } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { showToast } = useToast();

  const guestToken = useMemo(
    () => searchParams.get('guest_token')?.trim() || readStoredGuestToken(),
    [searchParams],
  );

  const {
    data: order,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['order-confirmation', orderId, user?.id ?? 'guest', guestToken ?? 'none'],
    queryFn: () => fetchOrderConfirmation(orderId, guestToken),
    enabled: Boolean(orderId),
  });

  // Automatically link guest order if the user returned after clicking their 1-tap email link
  useEffect(() => {
    if (!user || !orderId || !guestToken) return;
    if (order && order.user_id === user.id) return;
    void linkGuestOrderToAuthenticatedUser(orderId, guestToken)
      .then((linked) => {
        if (linked) {
          void refetch();
        }
      })
      .catch(() => {
        // Non-blocking
      });
  }, [user, orderId, guestToken, order, refetch]);

  // 1-Tap Guest Account Creation state
  const [accountEmail, setAccountEmail] = useState('');
  const [accountSentMessage, setAccountSentMessage] = useState<string | null>(null);

  useEffect(() => {
    if (order?.guest_email && !accountEmail) {
      setAccountEmail(order.guest_email);
    }
  }, [order?.guest_email, accountEmail]);

  const quickAccountMutation = useMutation({
    mutationFn: () =>
      createGuestQuickAccount({
        email: accountEmail,
        orderId,
        guestToken,
      }),
    onSuccess: (result) => {
      setAccountSentMessage(result.message);
      showToast({
        title: result.mode === 'linked' ? 'Order saved to account' : '1-Tap sign-in link sent',
        description: result.message,
        variant: 'success',
      });
      if (result.mode === 'linked') {
        void refetch();
      }
    },
    onError: (err: Error) => {
      showToast({
        title: 'Could not send account link',
        description: err.message,
        variant: 'error',
      });
    },
  });

  // QR Unwrap Studio state
  const [studioMode, setStudioMode] = useState<'record_video' | 'record_audio' | 'upload' | 'note'>(
    'record_video',
  );
  const [selectedTheme, setSelectedTheme] = useState<UnwrapTheme>('editorial_warm');
  const [senderName, setSenderName] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [noteMessage, setNoteMessage] = useState('');
  const [pendingMediaBlob, setPendingMediaBlob] = useState<File | Blob | null>(null);
  const [pendingMediaType, setPendingMediaType] = useState<'video' | 'audio' | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recorderError, setRecorderError] = useState<string | null>(null);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  // Seed studio form from existing unwrap card / order recipient details
  useEffect(() => {
    if (!order) return;
    const card = order.unwrapCard;
    if (card) {
      if (card.theme) setSelectedTheme(card.theme as UnwrapTheme);
      if (card.sender_name && !senderName) setSenderName(card.sender_name);
      if (card.recipient_name && !recipientName) setRecipientName(card.recipient_name);
      if (card.message_text && !noteMessage) setNoteMessage(card.message_text);
    } else {
      const contactRecipient =
        typeof order.recipient_contact?.name === 'string'
          ? order.recipient_contact.name
          : order.giftClaim?.recipient_name ?? '';
      if (contactRecipient && !recipientName) setRecipientName(contactRecipient);
    }
  }, [order, senderName, recipientName, noteMessage]);

  const stopMediaTracks = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopMediaTracks();
      if (pendingPreviewUrl) {
        URL.revokeObjectURL(pendingPreviewUrl);
      }
    };
  }, [stopMediaTracks, pendingPreviewUrl]);

  const startRecording = async (kind: 'video' | 'audio') => {
    setRecorderError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setRecorderError(
        'Live recording is unavailable in this browser. Switch to Upload Media or Animated Note.',
      );
      return;
    }

    try {
      stopMediaTracks();
      const stream = await navigator.mediaDevices.getUserMedia(
        kind === 'video'
          ? { video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 960 } }, audio: true }
          : { audio: true, video: false },
      );

      mediaStreamRef.current = stream;
      if (kind === 'video' && liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        void liveVideoRef.current.play().catch(() => {});
      }

      const preferredMime = getPreferredRecorderMime(kind);
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || preferredMime || (kind === 'video' ? 'video/webm' : 'audio/mp4');
        const blob = new Blob(chunksRef.current, { type: mime });
        stopMediaTracks();
        setIsRecording(false);

        if (blob.size > MAX_UNWRAP_MEDIA_BYTES) {
          setRecorderError('Recording exceeded 25 MB. Please record a shorter clip.');
          return;
        }

        if (pendingPreviewUrl) {
          URL.revokeObjectURL(pendingPreviewUrl);
        }
        const url = URL.createObjectURL(blob);
        setPendingMediaBlob(blob);
        setPendingMediaType(kind);
        setPendingPreviewUrl(url);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => {
          if (prev >= 89) {
            recorder.stop();
            return 90;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      stopMediaTracks();
      setIsRecording(false);
      setRecorderError(
        'Camera or microphone permission was declined. You can still upload a clip or send an animated note.',
      );
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleFileSelect = (file: File | undefined) => {
    setRecorderError(null);
    if (!file) return;
    const validation = validateUnwrapMediaFile(file);
    if (!validation.valid) {
      setRecorderError(validation.error ?? 'Unsupported file');
      return;
    }
    if (pendingPreviewUrl) {
      URL.revokeObjectURL(pendingPreviewUrl);
    }
    setPendingMediaBlob(file);
    setPendingMediaType(validation.mediaType);
    setPendingPreviewUrl(URL.createObjectURL(file));
  };

  const clearPendingMedia = () => {
    if (pendingPreviewUrl) {
      URL.revokeObjectURL(pendingPreviewUrl);
    }
    setPendingMediaBlob(null);
    setPendingMediaType(null);
    setPendingPreviewUrl(null);
  };

  const saveUnwrapMutation = useMutation({
    mutationFn: async (currentOrder: OrderConfirmationDetail) => {
      let mediaStoragePath = currentOrder.unwrapCard?.media_storage_path ?? null;
      let resolvedMediaType: UnwrapMediaType =
        studioMode === 'note'
          ? 'animated_note'
          : pendingMediaType ??
            currentOrder.unwrapCard?.media_type ??
            'animated_note';

      if (studioMode !== 'note' && pendingMediaBlob) {
        const uploaded = await uploadUnwrapMedia(
          pendingMediaBlob,
          currentOrder.id,
          guestToken,
        );
        mediaStoragePath = uploaded.storagePath;
        resolvedMediaType = uploaded.mediaType;
        if (uploaded.warning) {
          showToast({
            title: 'Saved with local preview fallback',
            description: uploaded.warning,
            variant: 'default',
          });
        }
      }

      if (studioMode === 'note') {
        resolvedMediaType = 'animated_note';
      }

      return saveOrderUnwrapCard({
        orderId: currentOrder.id,
        mediaType: resolvedMediaType,
        mediaStoragePath,
        theme: selectedTheme,
        messageText: noteMessage,
        senderName,
        recipientName,
        guestToken,
      });
    },
    onSuccess: (savedCard) => {
      void queryClient.invalidateQueries({
        queryKey: ['order-confirmation', orderId],
      });
      showToast({
        title: 'QR Digital Unwrap Card Ready',
        description: `Shareable unwrap link generated (${savedCard.media_type.replace('_', ' ')}).`,
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      showToast({
        title: 'Could not save unwrap card',
        description: err.message,
        variant: 'error',
      });
    },
  });

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast({
        title: `${label} copied`,
        description: 'Ready to paste and share.',
        variant: 'success',
      });
    } catch {
      showToast({
        title: 'Copy unavailable',
        description: text,
        variant: 'default',
      });
    }
  };

  if (isLoading) {
    return (
      <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-6">
        <Skeleton className="h-10 w-72" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Skeleton className="h-72 lg:col-span-2" />
          <Skeleton className="h-72" />
        </div>
      </section>
    );
  }

  if (error || !order) {
    return (
      <section className="mx-auto flex min-h-[calc(100dvh-14rem)] max-w-3xl items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full rounded-sm border border-hairline bg-surface p-6 text-center sm:p-10 space-y-4">
          <p className="text-xs font-medium uppercase tracking-widest text-brand">
            Order Lookup
          </p>
          <h1 className="font-serif text-2xl font-medium text-ink sm:text-3xl">
            We couldn’t access this order confirmation
          </h1>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-muted">
            {error instanceof Error
              ? error.message
              : 'If you checked out on another browser or signed out, sign in with your order email to view full details.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link to="/account">
              <Button variant="primary">Sign In to Account</Button>
            </Link>
            <Link to="/shop">
              <Button variant="secondary">Continue Browsing</Button>
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://giftology.in';
  const claimUrl = order.giftClaim
    ? `${origin}/claim/${order.giftClaim.claim_token}`
    : null;
  const unwrapUrl = order.unwrapCard
    ? `${origin}/unwrap/${order.unwrapCard.token}`
    : null;

  const whatsappShareHref = claimUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        `Hi${order.giftClaim?.recipient_name ? ` ${order.giftClaim.recipient_name}` : ''}! Someone sent you a surprise gift from Giftology. Tap this private link to enter your delivery address & preferred date (no prices shown): ${claimUrl}`,
      )}`
    : null;

  const milestoneIdx = getMilestoneIndex(order.status, order.fulfillment_status);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10 space-y-8 safe-bottom">
      {/* Top Celebration Banner */}
      <header className="rounded-sm border border-hairline bg-surface p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="trust">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Order Confirmed</span>
              </Badge>
              {order.is_gift && (
                <Badge variant="brand">
                  <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Wrapped as a Gift</span>
                </Badge>
              )}
              {order.is_addressless_gift && (
                <Badge variant="subtle">Addressless WhatsApp Claim</Badge>
              )}
            </div>
            <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
              Thank you — Order #{order.order_number}
            </h1>
            <p className="text-sm text-muted">
              Placed on {formatDateTime(order.created_at)}
              {order.scheduled_delivery_date
                ? ` · Target delivery ${formatDateOnly(order.scheduled_delivery_date)}`
                : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link to="/account">
              <Button variant="secondary" size="sm">
                View All Orders
              </Button>
            </Link>
            <Link to="/shop">
              <Button variant="subtle" size="sm">
                Keep Gifting
              </Button>
            </Link>
          </div>
        </div>

        {/* Milestone Stepper */}
        <div className="mt-6 border-t border-hairline pt-6">
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-5" aria-label="Order milestones">
            {MILESTONE_STEPS.map((step, index) => {
              const reached = index <= milestoneIdx;
              return (
                <li
                  key={step.key}
                  className={[
                    'rounded-sm border px-3 py-2.5 transition-colors',
                    reached
                      ? 'border-trust/40 bg-[#EBF2EF]/60 text-ink'
                      : 'border-hairline bg-canvas text-muted',
                  ].join(' ')}
                >
                  <p className="text-[11px] font-medium uppercase tracking-wider">
                    Step {index + 1}
                  </p>
                  <p className="mt-0.5 text-xs font-semibold">{step.label}</p>
                </li>
              );
            })}
          </ol>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left Column: Actionable Gifting Studios */}
        <div className="space-y-6 lg:col-span-7">
          {/* 1-Tap Guest Account Creation Card */}
          {!user && (
            <section className="rounded-sm border border-brand/30 bg-[#F8ECE8]/55 p-5 sm:p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-brand/25 bg-surface text-brand">
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-serif text-xl font-medium text-ink">
                    Save your order & claim loyalty points
                  </h2>
                  <p className="text-sm text-muted">
                    Create an instant 1-tap account with your email to track delivery, save your gifting calendar, and earn rewards on every order.
                  </p>
                </div>
              </div>

              {accountSentMessage ? (
                <div className="rounded-sm border border-trust/30 bg-surface p-4 text-sm text-trust">
                  {accountSentMessage}
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    quickAccountMutation.mutate();
                  }}
                  className="flex flex-col gap-3 sm:flex-row sm:items-end"
                >
                  <div className="flex-1">
                    <Input
                      type="email"
                      label="Your Email"
                      value={accountEmail}
                      onChange={(e) => setAccountEmail(e.target.value)}
                      placeholder="you@example.com"
                      required
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="primary"
                    isLoading={quickAccountMutation.isPending}
                    className="sm:shrink-0"
                  >
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    <span>1-Tap Save Order</span>
                  </Button>
                </form>
              )}
            </section>
          )}

          {/* Addressless WhatsApp Share Card */}
          {(order.is_addressless_gift || order.giftClaim) && (
            <section className="rounded-sm border border-hairline bg-surface p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <p className="text-xs font-medium uppercase tracking-widest text-brand">
                    Addressless Gift Link
                  </p>
                  <h2 className="font-serif text-xl font-medium text-ink">
                    Let {order.giftClaim?.recipient_name || 'your recipient'} choose where & when it arrives
                  </h2>
                </div>
                <Badge
                  variant={
                    order.giftClaim?.status === 'claimed'
                      ? 'trust'
                      : order.giftClaim?.status === 'expired'
                        ? 'subtle'
                        : 'brand'
                  }
                >
                  {order.giftClaim?.status === 'claimed'
                    ? 'Claimed'
                    : order.giftClaim?.status === 'expired'
                      ? 'Expired'
                      : 'Awaiting Claim'}
                </Badge>
              </div>

              <p className="text-sm leading-relaxed text-muted">
                Prices are completely hidden on the claim portal. Once they submit their delivery address, packing begins automatically.
              </p>

              {order.giftClaim ? (
                <div className="space-y-3">
                  <div className="rounded-sm border border-hairline bg-canvas px-3.5 py-2.5 text-xs text-muted break-all">
                    {claimUrl}
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    {whatsappShareHref && (
                      <a
                        href={whatsappShareHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-trust px-4 text-sm font-medium text-surface transition-opacity hover:opacity-90"
                      >
                        <MessageCircle className="h-4 w-4" aria-hidden="true" />
                        <span>Share Gift Claim Link on WhatsApp</span>
                      </a>
                    )}
                    {claimUrl && (
                      <Button
                        variant="secondary"
                        onClick={() => void handleCopy(claimUrl, 'Claim link')}
                      >
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        <span>Copy Link</span>
                      </Button>
                    )}
                    <Link to={`/claim/${order.giftClaim.claim_token}`}>
                      <Button variant="ghost">
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                        <span>Preview Claim Page</span>
                      </Button>
                    </Link>
                  </div>
                  {order.giftClaim.status === 'claimed' && (
                    <p className="text-xs font-medium text-trust">
                      Claimed on {formatDateTime(order.giftClaim.claimed_at)} · Scheduled for{' '}
                      {formatDateOnly(order.giftClaim.preferred_delivery_date)}
                    </p>
                  )}
                </div>
              ) : (
                <p className="rounded-sm border border-hairline bg-subtle p-3 text-xs text-muted">
                  Claim link will appear automatically once payment verification completes.
                </p>
              )}
            </section>
          )}

          {/* Integrated QR Video / Voice / Note Studio */}
          <section className="rounded-sm border border-hairline bg-surface p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-medium uppercase tracking-widest text-brand">
                  QR Digital Unwrap Studio
                </p>
                <h2 className="font-serif text-xl font-medium text-ink">
                  Attach a personal video, voice note, or keepsake card
                </h2>
                <p className="text-sm text-muted">
                  We print this dynamic QR code on your greeting card. Your recipient scans it for an instant, zero-login unboxing reveal.
                </p>
              </div>
              {order.unwrapCard && (
                <Badge variant="trust">
                  <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>QR Active ({order.unwrapCard.scan_count} scans)</span>
                </Badge>
              )}
            </div>

            {/* Recipient thank-you reply banner if received */}
            {order.unwrapCard?.thank_you_reply && (
              <div className="rounded-sm border border-trust/35 bg-[#EBF2EF] p-4 space-y-1">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-trust">
                  <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Thank-You Note from {order.unwrapCard.recipient_name || 'Recipient'}</span>
                </p>
                <p className="font-serif text-base text-ink italic">
                  “{order.unwrapCard.thank_you_reply}”
                </p>
              </div>
            )}

            {/* Studio Capture Mode Tabs */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="tablist" aria-label="Unwrap media mode">
              {[
                { id: 'record_video', label: 'Record Video', icon: Video },
                { id: 'record_audio', label: 'Voice Note', icon: Mic },
                { id: 'upload', label: 'Upload (≤25 MB)', icon: Upload },
                { id: 'note', label: 'Animated Note', icon: Sparkles },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = studioMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      if (isRecording) stopRecording();
                      setRecorderError(null);
                      setStudioMode(tab.id as typeof studioMode);
                    }}
                    className={[
                      'flex min-h-[44px] items-center justify-center gap-1.5 rounded-sm border px-2.5 text-xs font-medium transition-colors',
                      active
                        ? 'border-ink bg-ink text-surface'
                        : 'border-hairline bg-canvas text-ink hover:bg-subtle',
                    ].join(' ')}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {recorderError && (
              <div className="rounded-sm border border-brand/40 bg-[#F8ECE8] p-3 text-xs font-medium text-brand">
                {recorderError}
              </div>
            )}

            {/* Video / Audio Capture or Upload Area */}
            {studioMode === 'record_video' && (
              <div className="space-y-3 rounded-sm border border-hairline bg-canvas p-4">
                {pendingPreviewUrl && pendingMediaType === 'video' ? (
                  <div className="space-y-3">
                    <video
                      src={pendingPreviewUrl}
                      controls
                      playsInline
                      className="max-h-72 w-full rounded-sm bg-ink object-contain"
                    />
                    <Button variant="secondary" size="sm" onClick={clearPendingMedia}>
                      Retake Video
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <video
                      ref={liveVideoRef}
                      muted
                      playsInline
                      className={
                        isRecording
                          ? 'max-h-72 w-full rounded-sm bg-ink object-cover'
                          : 'hidden'
                      }
                    />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-muted">
                        {isRecording
                          ? `Recording video… ${recordingSeconds}s / 90s max`
                          : 'Record up to 90 seconds from your camera & mic (max 25 MB).'}
                      </div>
                      {isRecording ? (
                        <Button variant="primary" size="sm" onClick={stopRecording}>
                          <Square className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Stop Recording</span>
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void startRecording('video')}
                        >
                          <Camera className="h-4 w-4" aria-hidden="true" />
                          <span>Start Camera</span>
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {studioMode === 'record_audio' && (
              <div className="space-y-3 rounded-sm border border-hairline bg-canvas p-4">
                {pendingPreviewUrl && pendingMediaType === 'audio' ? (
                  <div className="space-y-3">
                    <audio src={pendingPreviewUrl} controls className="w-full" />
                    <Button variant="secondary" size="sm" onClick={clearPendingMedia}>
                      Re-record Voice Note
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-muted">
                      {isRecording
                        ? `Recording voice message… ${recordingSeconds}s / 90s`
                        : 'Capture a warm voice greeting from your microphone.'}
                    </div>
                    {isRecording ? (
                      <Button variant="primary" size="sm" onClick={stopRecording}>
                        <Square className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Stop Voice Note</span>
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void startRecording('audio')}
                      >
                        <Mic className="h-4 w-4" aria-hidden="true" />
                        <span>Start Mic</span>
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}

            {studioMode === 'upload' && (
              <div className="space-y-3 rounded-sm border border-dashed border-hairline bg-canvas p-4">
                <label className="block space-y-2 text-sm">
                  <span className="font-medium text-ink">
                    Select MP4/WebM video or MP3/M4A audio (max 25 MB)
                  </span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,audio/mp4,audio/mpeg"
                    onChange={(e) => handleFileSelect(e.target.files?.[0])}
                    className="block w-full text-sm text-muted file:mr-3 file:min-h-[44px] file:rounded-sm file:border file:border-hairline file:bg-surface file:px-4 file:text-sm file:font-medium file:text-ink"
                  />
                </label>
                {pendingPreviewUrl && pendingMediaType === 'video' && (
                  <video src={pendingPreviewUrl} controls playsInline className="max-h-64 w-full rounded-sm bg-ink" />
                )}
                {pendingPreviewUrl && pendingMediaType === 'audio' && (
                  <audio src={pendingPreviewUrl} controls className="w-full" />
                )}
              </div>
            )}

            {/* Theme, Names & Note */}
            <div className="space-y-4">
              <div className="space-y-2">
                <span className="block text-sm font-medium text-ink">Card Theme</span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {THEME_OPTIONS.map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => setSelectedTheme(theme.id)}
                      className={[
                        'flex min-h-[44px] items-center gap-2 rounded-sm border px-2.5 text-xs font-medium transition-colors',
                        selectedTheme === theme.id
                          ? 'border-brand bg-[#F8ECE8]/50 text-ink'
                          : 'border-hairline bg-surface text-muted hover:text-ink',
                      ].join(' ')}
                    >
                      <span
                        className={`h-3.5 w-3.5 shrink-0 rounded-full border ${theme.swatchClass}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{theme.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="From (Your Name)"
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="e.g. Aarav"
                />
                <Input
                  label="To (Recipient Name)"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="e.g. Meera"
                />
              </div>

              <Textarea
                label="Written Greeting Note"
                value={noteMessage}
                onChange={(e) => setNoteMessage(e.target.value)}
                placeholder="Write something heartfelt that appears as they unwrap..."
                rows={3}
              />

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="primary"
                  isLoading={saveUnwrapMutation.isPending}
                  onClick={() => saveUnwrapMutation.mutate(order)}
                >
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {order.unwrapCard ? 'Update QR Unwrap Card' : 'Generate QR Unwrap Card'}
                  </span>
                </Button>

                {unwrapUrl && order.unwrapCard && (
                  <>
                    <Link to={`/unwrap/${order.unwrapCard.token}`}>
                      <Button variant="secondary">
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                        <span>Preview Unwrap Reveal</span>
                      </Button>
                    </Link>
                    <Button
                      variant="ghost"
                      onClick={() => void handleCopy(unwrapUrl, 'Unwrap link')}
                    >
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      <span>Copy Unwrap Link</span>
                    </Button>
                  </>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Right Column: Order Summary & Timeline Log */}
        <aside className="space-y-6 lg:col-span-5">
          <section className="rounded-sm border border-hairline bg-surface p-5 sm:p-6 space-y-4">
            <h2 className="font-serif text-xl font-medium text-ink">
              Gift Summary ({order.items.length})
            </h2>

            <ul className="divide-y divide-hairline">
              {order.items.map((item) => {
                const variantLabel =
                  typeof item.variant_snapshot?.label === 'string'
                    ? item.variant_snapshot.label
                    : 'Standard';
                return (
                  <li key={item.id} className="py-3 first:pt-0 last:pb-0 flex justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-medium text-sm text-ink">
                        {item.product_title_snapshot}
                      </p>
                      <p className="text-xs text-muted">
                        {variantLabel} · Qty {item.quantity}
                      </p>
                      {item.personalization_snapshot && (
                        <p className="text-xs text-trust">Includes custom personalization</p>
                      )}
                      {item.hamper_config && (
                        <p className="text-xs text-brand">Custom curated hamper</p>
                      )}
                    </div>
                    <span className="shrink-0 text-sm font-medium text-ink tabular-nums">
                      {formatINR(item.unit_price_snapshot * item.quantity)}
                    </span>
                  </li>
                );
              })}
            </ul>

            <div className="border-t border-hairline pt-4 space-y-2 text-sm">
              <div className="flex justify-between text-muted">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatINR(order.subtotal_amount)}</span>
              </div>
              {order.discount_amount > 0 && (
                <div className="flex justify-between text-trust">
                  <span>Discounts & Loyalty</span>
                  <span className="tabular-nums">-{formatINR(order.discount_amount)}</span>
                </div>
              )}
              <div className="flex justify-between text-muted">
                <span>Shipping</span>
                <span className="tabular-nums">
                  {order.shipping_amount === 0 ? 'Free' : formatINR(order.shipping_amount)}
                </span>
              </div>
              <div className="flex justify-between text-muted">
                <span>GST</span>
                <span className="tabular-nums">{formatINR(order.tax_amount)}</span>
              </div>
              <div className="flex justify-between border-t border-hairline pt-2.5 text-base font-semibold text-ink">
                <span>Total Paid</span>
                <span className="tabular-nums">{formatINR(order.total_amount)}</span>
              </div>
            </div>
          </section>

          {/* Activity Timeline */}
          <section className="rounded-sm border border-hairline bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-brand" aria-hidden="true" />
              <h2 className="font-serif text-lg font-medium text-ink">Live Order Timeline</h2>
            </div>

            {order.statusHistory.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-muted">
                <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Order recorded — fulfillment updates will appear here.</span>
              </div>
            ) : (
              <ol className="space-y-3 border-l border-hairline pl-4">
                {order.statusHistory.map((entry) => (
                  <li key={entry.id} className="relative space-y-0.5">
                    <span
                      className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-brand"
                      aria-hidden="true"
                    />
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink">
                      {entry.to_status.replace(/_/g, ' ')}
                    </p>
                    {entry.notes && (
                      <p className="text-xs text-muted">{entry.notes}</p>
                    )}
                    <p className="text-[11px] text-muted/80">
                      {formatDateTime(entry.created_at)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

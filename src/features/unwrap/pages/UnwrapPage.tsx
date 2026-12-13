import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  Gift,
  Heart,
  Mic,
  Send,
  Sparkles,
  Video,
} from 'lucide-react';
import { Badge, Button, Skeleton, Textarea } from '@/design-system';
import { useToast } from '@/app/providers';
import {
  getUnwrapCardByToken,
  submitUnwrapThankYou,
} from '@/services/unwrapService';

interface ThemePalette {
  pageBg: string;
  cardBg: string;
  cardText: string;
  mutedText: string;
  accentBg: string;
  borderClass: string;
}

const THEME_PALETTES: Record<string, ThemePalette> = {
  editorial_warm: {
    pageBg: 'bg-canvas text-ink',
    cardBg: 'bg-surface',
    cardText: 'text-ink',
    mutedText: 'text-muted',
    accentBg: 'bg-brand text-surface',
    borderClass: 'border-hairline',
  },
  terracotta_celebration: {
    pageBg: 'bg-[#F8ECE8] text-ink',
    cardBg: 'bg-surface',
    cardText: 'text-ink',
    mutedText: 'text-muted',
    accentBg: 'bg-brand text-surface',
    borderClass: 'border-[#E7C8BE]',
  },
  pine_keepsake: {
    pageBg: 'bg-[#EBF2EF] text-ink',
    cardBg: 'bg-surface',
    cardText: 'text-ink',
    mutedText: 'text-muted',
    accentBg: 'bg-trust text-surface',
    borderClass: 'border-[#C4D7CE]',
  },
  midnight_gold: {
    pageBg: 'bg-[#191817] text-[#FAF8F5]',
    cardBg: 'bg-[#242220]',
    cardText: 'text-[#FAF8F5]',
    mutedText: 'text-[#C8BFB6]',
    accentBg: 'bg-brand text-surface',
    borderClass: 'border-[#3A3632]',
  },
};

const QUICK_THANK_YOU_CHIPS = [
  'Made my day! Thank you so much.',
  'Such a thoughtful surprise — I love it!',
  'Thank you from the bottom of my heart!',
];

export function UnwrapPage() {
  const { token = '' } = useParams<{ token: string }>();
  const { showToast } = useToast();

  const [isUnwrapped, setIsUnwrapped] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [submittedReply, setSubmittedReply] = useState<string | null>(null);

  const {
    data: card,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['unwrap-card', token],
    queryFn: () => getUnwrapCardByToken(token),
    enabled: Boolean(token),
    retry: 1,
    refetchOnWindowFocus: false,
  });

  const thankYouMutation = useMutation({
    mutationFn: (message: string) => submitUnwrapThankYou(token, message),
    onSuccess: (result) => {
      setSubmittedReply(result.thank_you_reply);
      setReplyText('');
      showToast({
        title: 'Thank-you note delivered',
        description: 'We have notified the gift sender right away.',
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      showToast({
        title: 'Could not send thank-you note',
        description: err.message,
        variant: 'error',
      });
    },
  });

  if (isLoading) {
    return (
      <div className="min-h-dvh-safe bg-canvas px-4 py-12 flex items-center justify-center">
        <div className="w-full max-w-lg space-y-4">
          <Skeleton className="h-8 w-48 mx-auto" />
          <Skeleton className="h-80 w-full" />
        </div>
      </div>
    );
  }

  if (error || !card) {
    return (
      <section className="min-h-dvh-safe bg-canvas flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-lg rounded-sm border border-hairline bg-surface p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-subtle text-brand">
            <Gift className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-serif text-2xl font-medium text-ink">
            Unwrap card not found
          </h1>
          <p className="text-sm text-muted">
            This QR gift link may be incomplete or expired. Double-check the card link printed inside your gift box.
          </p>
          <Link to="/" className="inline-block pt-2">
            <Button variant="primary">Explore Giftology</Button>
          </Link>
        </div>
      </section>
    );
  }

  const palette = THEME_PALETTES[card.theme] ?? THEME_PALETTES.editorial_warm!;
  const existingThankYou = submittedReply ?? card.thank_you_reply;
  const senderDisplay = card.sender_name?.trim() || 'Someone special';
  const recipientDisplay = card.recipient_name?.trim() || 'You';

  return (
    <div
      className={[
        'min-h-dvh-safe safe-bottom transition-colors duration-500 ease-editorial px-4 py-8 sm:px-6 sm:py-12 flex flex-col items-center justify-center',
        palette.pageBg,
      ].join(' ')}
    >
      <div className="w-full max-w-xl space-y-6">
        <div className="text-center space-y-2">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-brand">
            Giftology Digital Unwrap
          </p>
          <h1 className="font-serif text-3xl font-medium tracking-tight sm:text-4xl">
            {isUnwrapped
              ? `For ${recipientDisplay}`
              : `${senderDisplay} sent you a moment`}
          </h1>
        </div>

        {/* Interactive Envelope -> Revealed Keepsake */}
        {!isUnwrapped ? (
          <div
            className={[
              'relative overflow-hidden rounded-sm border p-8 text-center sm:p-12 space-y-6 transition-all duration-500 ease-editorial motion-reduce:transition-none',
              palette.cardBg,
              palette.borderClass,
            ].join(' ')}
          >
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-brand/30 bg-[#F8ECE8] text-brand">
              <Gift className="h-9 w-9" aria-hidden="true" />
            </div>

            <div className="space-y-2">
              <p className={`text-sm font-medium ${palette.mutedText}`}>
                Sealed with care by {senderDisplay}
              </p>
              <p className="font-serif text-2xl font-medium">
                Ready to open your personal message?
              </p>
            </div>

            <div className="pt-2">
              <Button
                variant="primary"
                size="lg"
                onClick={() => setIsUnwrapped(true)}
                className="min-w-[220px]"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>Tap to Unwrap</span>
              </Button>
            </div>

            <p className={`text-xs ${palette.mutedText}`}>
              Zero login required · Tap to reveal
            </p>
          </div>
        ) : (
          <div className="space-y-6 animate-[fadeIn_360ms_ease-out] motion-reduce:animate-none">
            <article
              className={[
                'rounded-sm border p-6 sm:p-8 space-y-5',
                palette.cardBg,
                palette.borderClass,
              ].join(' ')}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="brand">
                  {card.media_type === 'video' ? (
                    <Video className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : card.media_type === 'audio' ? (
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {card.media_type === 'video'
                      ? 'Video Keepsake'
                      : card.media_type === 'audio'
                        ? 'Voice Greeting'
                        : 'Personal Letterpress Note'}
                  </span>
                </Badge>
                <span className={`text-xs ${palette.mutedText}`}>
                  From {senderDisplay}
                </span>
              </div>

              {/* Media Playback */}
              {card.media_type === 'video' && card.media_signed_url && (
                <div className="overflow-hidden rounded-sm bg-[#191817]">
                  <video
                    src={card.media_signed_url}
                    controls
                    playsInline
                    preload="metadata"
                    className="max-h-[420px] w-full object-contain"
                  />
                </div>
              )}

              {card.media_type === 'audio' && card.media_signed_url && (
                <div className="rounded-sm border border-hairline bg-subtle/60 p-4 space-y-3 text-ink">
                  <div className="flex items-center gap-2 text-xs font-medium text-brand">
                    <Mic className="h-4 w-4" aria-hidden="true" />
                    <span>Press play to hear {senderDisplay}’s voice note</span>
                  </div>
                  <audio src={card.media_signed_url} controls className="w-full" />
                </div>
              )}

              {/* Letterpress Message */}
              {card.message_text ? (
                <blockquote className="border-l-2 border-brand pl-4 py-1 space-y-2">
                  <p className="font-serif text-xl leading-relaxed sm:text-2xl whitespace-pre-line">
                    “{card.message_text}”
                  </p>
                  <footer className={`text-sm font-medium ${palette.mutedText}`}>
                    — Warmly, {senderDisplay}
                  </footer>
                </blockquote>
              ) : (
                !card.media_signed_url && (
                  <p className={`font-serif text-lg italic ${palette.mutedText}`}>
                    “Wishing you joy and unforgettable moments today.” — {senderDisplay}
                  </p>
                )
              )}
            </article>

            {/* 1-Tap Thank-You Note */}
            <section
              className={[
                'rounded-sm border p-6 sm:p-7 space-y-4',
                palette.cardBg,
                palette.borderClass,
              ].join(' ')}
            >
              <div className="space-y-1">
                <h2 className="font-serif text-xl font-medium inline-flex items-center gap-2">
                  <Heart className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span>Send a Thank-You Note to {senderDisplay}</span>
                </h2>
                <p className={`text-xs ${palette.mutedText}`}>
                  Your reply goes straight to their Giftology order confirmation & notifications.
                </p>
              </div>

              {existingThankYou ? (
                <div className="rounded-sm border border-trust/40 bg-[#EBF2EF] p-4 text-ink space-y-1.5">
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-trust">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>Thank-you note sent</span>
                  </p>
                  <p className="font-serif text-base italic">“{existingThankYou}”</p>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    thankYouMutation.mutate(replyText);
                  }}
                  className="space-y-3"
                >
                  <div className="flex flex-wrap gap-2">
                    {QUICK_THANK_YOU_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setReplyText(chip)}
                        className="min-h-[36px] rounded-sm border border-hairline bg-subtle px-3 py-1.5 text-xs font-medium text-ink hover:border-brand transition-colors"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>

                  <div className="text-ink">
                    <Textarea
                      label="Your Thank-You Message"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Write a quick note back..."
                      rows={3}
                      maxLength={1000}
                      required
                    />
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    fullWidth
                    isLoading={thankYouMutation.isPending}
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>Send Thank-You Note</span>
                  </Button>
                </form>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

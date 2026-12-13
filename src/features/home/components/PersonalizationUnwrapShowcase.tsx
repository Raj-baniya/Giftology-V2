import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Heart,
  Package,
  Pause,
  Play,
  QrCode,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { Badge, Button } from '@/design-system';

export function PersonalizationUnwrapShowcase() {
  const [engravingName, setEngravingName] = useState('Aarav');
  const [isUnwrapOpen, setIsUnwrapOpen] = useState(false);
  const [isPlayingDemo, setIsPlayingDemo] = useState(false);
  const [demoSeconds, setDemoSeconds] = useState(6);
  const [thankYouSent, setThankYouSent] = useState(false);

  useEffect(() => {
    if (!isUnwrapOpen || !isPlayingDemo) return;
    const timer = window.setInterval(() => {
      setDemoSeconds((prev) => (prev >= 24 ? 0 : prev + 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isUnwrapOpen, isPlayingDemo]);

  const displayMonogram = engravingName.trim() || 'Your Name';
  const formattedSeconds = `0:${String(demoSeconds).padStart(2, '0')} / 0:24`;

  return (
    <section
      aria-labelledby="personalization-unwrap-heading"
      className="border-b border-hairline bg-canvas"
    >
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Left Column: Live Engraving Preview & Keepsake Packaging */}
          <div className="space-y-6 lg:col-span-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
                Personalization &amp; Digital Unwrap
              </p>
              <h2
                id="personalization-unwrap-heading"
                className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl lg:text-4xl"
              >
                Crafted with their name. Paired with your voice.
              </h2>
              <p className="text-sm leading-relaxed text-muted sm:text-base">
                Preview live engraving before adding to bag, trust our signature keepsake gift
                box, and add a QR Video or Voice Greeting Card—you record right after
                checkout with zero rush or delivery delays.
              </p>
            </div>

            {/* Interactive Live Engraving / Monogram Preview */}
            <div className="rounded-sm border border-hairline bg-surface p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="home-engraving-preview-input"
                  className="text-xs font-semibold uppercase tracking-widest text-muted"
                >
                  Try Live Engraving Preview
                </label>
                <span className="text-xs text-muted tabular-nums">
                  {engravingName.length}/18 chars
                </span>
              </div>

              <input
                id="home-engraving-preview-input"
                type="text"
                maxLength={18}
                value={engravingName}
                onChange={(event) => setEngravingName(event.target.value)}
                placeholder="Type a recipient name..."
                className="min-h-[44px] w-full rounded-sm border border-hairline bg-canvas px-3.5 py-2 text-[16px] text-ink placeholder:text-muted/70 focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink"
              />

              {/* Walnut & Brass Monogram Plaque Preview */}
              <div className="rounded-sm border border-hairline bg-[#2A221D] px-5 py-6 text-center text-[#F5EFE6]">
                <p className="text-[10px] uppercase tracking-[0.26em] text-[#D2BFA9]">
                  Brushed Brass Inlay · Live Preview
                </p>
                <p className="mt-2 font-serif text-2xl italic tracking-wide sm:text-3xl">
                  {displayMonogram}
                </p>
              </div>
            </div>

            {/* Keepsake Packaging Callout */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-sm border border-hairline bg-subtle/60 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink">
                  <Package className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span>How It Arrives</span>
                </div>
                <p className="text-xs leading-relaxed text-muted">
                  Rigid keepsake box, protective honeycomb buffer, satin ribbon &amp; zero price
                  tags inside.
                </p>
              </div>

              <div className="rounded-sm border border-hairline bg-subtle/60 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink">
                  <QrCode className="h-4 w-4 text-trust" aria-hidden="true" />
                  <span>Zero-Rush QR Studio</span>
                </div>
                <p className="text-xs leading-relaxed text-muted">
                  Add QR Video/Audio at checkout—record anytime after paying while we craft your
                  box.
                </p>
              </div>
            </div>

            <div className="pt-1">
              <Link to="/shop?filter_personalizable=true">
                <Button variant="secondary" size="md">
                  <Sparkles className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span>Explore Personalizable Gifts</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Link>
            </div>
          </div>

          {/* Right Column: Interactive QR Video Greeting Card Preview Widget */}
          <div className="lg:col-span-6">
            <div className="rounded-sm border border-hairline bg-surface p-5 sm:p-7 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold uppercase tracking-widest text-brand">
                    Interactive Card Preview
                  </p>
                  <p className="font-serif text-lg font-medium text-ink">
                    QR Video &amp; Voice Unwrap Experience
                  </p>
                </div>

                <div className="flex items-center gap-1.5 rounded-sm border border-hairline bg-canvas p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsUnwrapOpen(false);
                      setIsPlayingDemo(false);
                    }}
                    className={[
                      'min-h-[44px] rounded-sm px-3 text-xs font-medium transition-colors',
                      !isUnwrapOpen
                        ? 'bg-surface text-ink shadow-sm border border-hairline'
                        : 'text-muted hover:text-ink',
                    ].join(' ')}
                  >
                    Printed Card
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsUnwrapOpen(true);
                      setIsPlayingDemo(true);
                    }}
                    className={[
                      'min-h-[44px] rounded-sm px-3 text-xs font-medium transition-colors',
                      isUnwrapOpen
                        ? 'bg-brand text-surface'
                        : 'text-muted hover:text-ink',
                    ].join(' ')}
                  >
                    Simulate Unwrap
                  </button>
                </div>
              </div>

              {!isUnwrapOpen ? (
                /* Printed Card View */
                <div className="rounded-sm border border-hairline bg-canvas p-6 sm:p-8 space-y-6">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
                        Included With Your Gift
                      </p>
                      <p className="mt-1 font-serif text-2xl font-medium text-ink">
                        For {displayMonogram}
                      </p>
                    </div>
                    <Badge variant="trust">No App Needed</Badge>
                  </div>

                  <p className="font-serif text-base italic leading-relaxed text-muted">
                    &ldquo;Open your camera, scan the seal below, and unwrap a personal note
                    recorded just for you.&rdquo;
                  </p>

                  <div className="flex flex-col items-start justify-between gap-4 border-t border-hairline pt-5 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-3.5">
                      <div
                        className="flex h-20 w-20 shrink-0 items-center justify-center rounded-sm border border-hairline bg-surface p-2"
                        aria-hidden="true"
                      >
                        <QrCode className="h-14 w-14 text-ink" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-ink">
                          Dynamic Giftology QR Seal
                        </p>
                        <p className="text-xs text-muted">
                          Opens zero-login video &amp; voice reveal in any phone browser.
                        </p>
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="primary"
                      size="md"
                      onClick={() => {
                        setIsUnwrapOpen(true);
                        setIsPlayingDemo(true);
                      }}
                    >
                      <Play className="h-4 w-4" aria-hidden="true" />
                      <span>Preview Unwrap</span>
                    </Button>
                  </div>
                </div>
              ) : (
                /* Simulated /unwrap/:token Recipient Experience */
                <div className="rounded-sm border border-brand/30 bg-[#191817] p-5 sm:p-6 text-[#FAF8F5] space-y-5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="trust">Digital Unwrap Preview</Badge>
                    <span className="text-[11px] text-[#D7CFC4] tabular-nums">
                      /unwrap/sample-card
                    </span>
                  </div>

                  <div className="space-y-1">
                    <p className="text-xs uppercase tracking-[0.18em] text-[#D2BFA9]">
                      A Personal Moment for {displayMonogram}
                    </p>
                    <p className="font-serif text-xl font-medium">
                      &ldquo;Happy Birthday! Here&apos;s to many more slow Sunday coffees.&rdquo;
                    </p>
                  </div>

                  {/* Simulated Video / Voice Waveform Player */}
                  <div className="rounded-sm border border-white/15 bg-white/5 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setIsPlayingDemo((prev) => !prev)}
                        aria-label={isPlayingDemo ? 'Pause preview message' : 'Play preview message'}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-sm bg-brand px-3.5 py-2 text-xs font-semibold text-surface transition-opacity hover:opacity-95"
                      >
                        {isPlayingDemo ? (
                          <>
                            <Pause className="h-4 w-4" aria-hidden="true" />
                            <span>Pause Greeting</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-4 w-4" aria-hidden="true" />
                            <span>Play Greeting</span>
                          </>
                        )}
                      </button>

                      <span className="inline-flex items-center gap-1.5 text-xs text-[#D7CFC4] tabular-nums">
                        <Volume2 className="h-4 w-4 text-brand" aria-hidden="true" />
                        <span>{formattedSeconds}</span>
                      </span>
                    </div>

                    {/* Visual Progress Bar */}
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                      <div
                        className="h-full bg-brand transition-all duration-300"
                        style={{ width: `${Math.min(100, (demoSeconds / 24) * 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* 1-Tap Thank-You Note Preview */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-4">
                    <span className="text-xs text-[#D7CFC4]">
                      Recipient can reply in 1 tap:
                    </span>
                    <button
                      type="button"
                      onClick={() => setThankYouSent(true)}
                      className={[
                        'inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border px-3.5 py-2 text-xs font-medium transition-colors',
                        thankYouSent
                          ? 'border-trust bg-trust text-surface'
                          : 'border-white/25 bg-white/10 text-surface hover:bg-white/20',
                      ].join(' ')}
                    >
                      {thankYouSent ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Thank-You Note Sent!</span>
                        </>
                      ) : (
                        <>
                          <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Send 1-Tap Thank-You Note</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

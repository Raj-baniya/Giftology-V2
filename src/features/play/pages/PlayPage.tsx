import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  Heart,
  MessageSquare,
  Share2,
  ShoppingBag,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Badge, Button, Skeleton } from '@/design-system';
import { useAuth, useBagActions, useToast } from '@/app/providers';
import { formatINR } from '@/lib/formatters';
import {
  fetchPlayFeed,
  fetchPlayLoyaltyBalance,
  recordPlayShare,
  togglePlayLike,
  type PlayLinkedProduct,
  type PlayVideoItem,
} from '@/services/playService';
import { PlayCommentsSheet } from '../components/PlayCommentsSheet';
import { PlayProductSheet } from '../components/PlayProductSheet';

export function PlayPage() {
  const { user } = useAuth();
  const { addDraftItem } = useBagActions();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [isMuted, setIsMuted] = useState(true);
  const [commentsVideo, setCommentsVideo] = useState<PlayVideoItem | null>(null);
  const [drawerProduct, setDrawerProduct] = useState<PlayLinkedProduct | null>(null);

  const feedQueryKey = ['play-feed', user?.id ?? 'anon'];

  const { data: videos = [], isLoading, error } = useQuery({
    queryKey: feedQueryKey,
    queryFn: () => fetchPlayFeed(user?.id ?? null),
  });

  const { data: loyaltyPoints = 0 } = useQuery({
    queryKey: ['play-loyalty-balance', user?.id],
    queryFn: () => fetchPlayLoyaltyBalance(user!.id),
    enabled: Boolean(user),
  });

  const likeMutation = useMutation({
    mutationFn: (videoId: string) => togglePlayLike(videoId),
    onSuccess: (updated) => {
      queryClient.setQueryData(
        feedQueryKey,
        (prev: PlayVideoItem[] | undefined) =>
          (prev ?? []).map((item) =>
            item.id === updated.video_id
              ? {
                  ...item,
                  liked_by_me: updated.liked,
                  likes_count: updated.likes_count,
                }
              : item,
          ),
      );
    },
    onError: (err: Error) => {
      showToast({
        title: 'Could not update like',
        description: err.message,
        variant: 'error',
      });
    },
  });

  const shareMutation = useMutation({
    mutationFn: (videoId: string) => recordPlayShare(videoId),
    onSuccess: (updated) => {
      queryClient.setQueryData(
        feedQueryKey,
        (prev: PlayVideoItem[] | undefined) =>
          (prev ?? []).map((item) =>
            item.id === updated.video_id
              ? { ...item, shares_count: updated.shares_count }
              : item,
          ),
      );
    },
  });

  const handleLike = (video: PlayVideoItem) => {
    if (!user) {
      showToast({
        title: 'Sign in to like stories',
        description: 'Open Account to save likes and earn Giftology rewards.',
        variant: 'default',
      });
      return;
    }
    likeMutation.mutate(video.id);
  };

  const handleShare = async (video: PlayVideoItem) => {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/play#${video.id}`
        : '/play';
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: video.title,
          text: 'Discover this curated gift on Giftology Play',
          url: shareUrl,
        });
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        showToast({
          title: 'Story link copied',
          description: 'Share this gift story anywhere.',
          variant: 'success',
        });
      }
    } catch {
      // User dismissed share sheet; still avoid crashing
    }
    shareMutation.mutate(video.id);
  };

  const handleQuickAdd = (product: PlayLinkedProduct) => {
    if (!product.default_variant_id) {
      setDrawerProduct(product);
      return;
    }
    addDraftItem({
      item_type: 'standard',
      product_id: product.id,
      product_title: product.title,
      product_slug: product.slug,
      variant_id: product.default_variant_id,
      variant_label: product.default_variant_label,
      unit_price: product.price,
      quantity: 1,
      image_url: product.image_url,
    });
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-md px-4 py-6">
        <Skeleton className="h-[75dvh] w-full" />
      </div>
    );
  }

  if (error || videos.length === 0) {
    return (
      <section className="mx-auto flex min-h-[calc(100dvh-12rem)] max-w-2xl items-center justify-center px-4 py-12">
        <div className="w-full rounded-sm border border-hairline bg-surface p-8 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#F8ECE8] text-brand">
            <Sparkles className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <Badge variant="brand">Giftology Play</Badge>
            <h1 className="font-serif text-3xl font-medium text-ink">
              Shoppable Unboxing Stories Are Curating
            </h1>
            <p className="mx-auto max-w-md text-sm leading-relaxed text-muted">
              {error instanceof Error
                ? error.message
                : 'New artisan gift reels and behind-the-box stories are published regularly. Explore our Gift Finder or build a custom hamper in the meantime.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link to="/gift-finder">
              <Button variant="primary">Launch Gift Finder</Button>
            </Link>
            <Link to="/shop">
              <Button variant="secondary">Browse Catalog</Button>
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-0 py-0 sm:px-4 sm:py-6 safe-bottom">
      {/* Top Floating Header inside Play Frame */}
      <div className="mb-3 flex items-center justify-between gap-3 px-4 pt-3 sm:px-0 sm:pt-0">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-widest text-brand">
            Giftology Play
          </p>
          <h1 className="font-serif text-xl font-medium text-ink">
            Shoppable Gift Stories
          </h1>
        </div>

        <Link
          to="/account?tab=loyalty"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-sm border border-trust/35 bg-[#EBF2EF] px-3 text-xs font-semibold text-trust"
        >
          <Award className="h-4 w-4" aria-hidden="true" />
          <span className="tabular-nums">
            {user ? `${loyaltyPoints.toLocaleString('en-IN')} pts` : 'Rewards'}
          </span>
        </Link>
      </div>

      {/* Vertical Snap-Y Mobile-First Feed */}
      <div
        className="h-[calc(100dvh-11rem)] min-h-[520px] snap-y snap-mandatory overflow-y-auto rounded-none sm:rounded-sm border-y sm:border border-hairline bg-[#191817] no-scrollbar"
        aria-label="Shoppable video feed"
      >
        {videos.map((video) => (
          <article
            key={video.id}
            id={video.id}
            className="relative h-full w-full snap-start overflow-hidden bg-[#191817]"
          >
            <video
              src={video.video_url}
              poster={video.thumbnail_url ?? undefined}
              playsInline
              loop
              muted={isMuted}
              controls={false}
              autoPlay
              onClick={() => setIsMuted((m) => !m)}
              className="h-full w-full object-cover cursor-pointer"
            />

            {/* Gradient Scrim for legibility */}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-60 bg-gradient-to-t from-black/85 via-black/35 to-transparent"
              aria-hidden="true"
            />

            {/* Mute Toggle Top-Right */}
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? 'Unmute video' : 'Mute video'}
              className="absolute right-3 top-3 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition hover:bg-black/70"
            >
              {isMuted ? (
                <VolumeX className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Volume2 className="h-5 w-5" aria-hidden="true" />
              )}
            </button>

            {/* Right Engagement Rail */}
            <div className="absolute right-3 bottom-28 flex flex-col items-center gap-4 text-white">
              <button
                type="button"
                onClick={() => handleLike(video)}
                aria-label={`Like ${video.title}`}
                className="flex flex-col items-center gap-1"
              >
                <span
                  className={[
                    'flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-sm transition',
                    video.liked_by_me
                      ? 'bg-brand text-white'
                      : 'bg-black/45 text-white hover:bg-black/65',
                  ].join(' ')}
                >
                  <Heart
                    className="h-5 w-5"
                    fill={video.liked_by_me ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                </span>
                <span className="text-xs font-medium tabular-nums">
                  {video.likes_count}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setCommentsVideo(video)}
                aria-label={`Comments for ${video.title}`}
                className="flex flex-col items-center gap-1"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm hover:bg-black/65">
                  <MessageSquare className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-xs font-medium">Notes</span>
              </button>

              <button
                type="button"
                onClick={() => void handleShare(video)}
                aria-label={`Share ${video.title}`}
                className="flex flex-col items-center gap-1"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm hover:bg-black/65">
                  <Share2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-xs font-medium tabular-nums">
                  {video.shares_count}
                </span>
              </button>
            </div>

            {/* Bottom Title + Linked Product Card */}
            <div className="absolute inset-x-0 bottom-0 p-4 pr-16 space-y-3 text-white">
              <h2 className="font-serif text-lg font-medium leading-snug">
                {video.title}
              </h2>

              {video.linked_product && (
                <div className="flex items-center justify-between gap-2.5 rounded-sm border border-white/20 bg-surface/95 p-2.5 text-ink backdrop-blur-md">
                  <button
                    type="button"
                    onClick={() => setDrawerProduct(video.linked_product)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <div className="h-12 w-10 shrink-0 overflow-hidden rounded-sm bg-subtle">
                      {video.linked_product.image_url && (
                        <img
                          src={video.linked_product.image_url}
                          alt={video.linked_product.title}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-ink">
                        {video.linked_product.title}
                      </p>
                      <p className="text-xs font-medium text-brand tabular-nums">
                        {formatINR(video.linked_product.price)}
                      </p>
                    </div>
                  </button>

                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!video.linked_product.is_available}
                    onClick={() => handleQuickAdd(video.linked_product!)}
                  >
                    <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add</span>
                  </Button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>

      <PlayCommentsSheet
        video={commentsVideo}
        onClose={() => setCommentsVideo(null)}
      />

      <PlayProductSheet
        product={drawerProduct}
        onClose={() => setDrawerProduct(null)}
      />
    </div>
  );
}

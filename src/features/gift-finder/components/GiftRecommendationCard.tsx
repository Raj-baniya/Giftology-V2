import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useToast } from '@/app/providers';
import { EditorialProductCard } from '@/features/catalog/components/EditorialProductCard';
import type { GiftRecommendation } from '@/services/giftFinderService';
import { fetchWishlistIds, toggleWishlistItem } from '@/services/wishlistService';

export interface GiftRecommendationCardProps {
  item: GiftRecommendation;
}

export function GiftRecommendationCard({ item }: GiftRecommendationCardProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const wishlistQuery = useQuery({
    queryKey: ['wishlist-ids', user?.id ?? 'guest'],
    queryFn: () => fetchWishlistIds(user?.id ?? null),
    staleTime: 60_000,
  });

  const wishlistMutation = useMutation({
    mutationFn: (productId: string) => toggleWishlistItem(user?.id ?? null, productId),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['wishlist-ids'] });
      showToast({
        title: res.saved ? 'Saved to your wishlist' : 'Removed from wishlist',
        variant: 'default',
      });
    },
  });

  const isWishlisted = (wishlistQuery.data ?? []).includes(item.product_id);

  return (
    <EditorialProductCard
      product={{
        id: item.product_id,
        title: item.title,
        slug: item.slug,
        minPrice: item.base_price,
        compareAtPrice: item.compare_at_price,
        primaryImageUrl: item.primary_image_url,
        packagingPreviewUrl: item.packaging_preview_url,
        isPersonalizable: item.is_personalizable,
        sameDayEligible: item.same_day_eligible,
        deliverySlaDays: item.delivery_sla_days,
      }}
      fitReason={item.fit_reason}
      isWishlisted={isWishlisted}
      onToggleWishlist={(id) => wishlistMutation.mutate(id)}
    />
  );
}

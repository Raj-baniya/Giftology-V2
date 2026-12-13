import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart, ShoppingBag, Trash2 } from 'lucide-react';
import { Button, Skeleton } from '@/design-system';
import { useBagActions, useToast } from '@/app/providers';
import { formatINR } from '@/lib/formatters';
import {
  fetchWishlistProducts,
  removeWishlistEntry,
  type WishlistProductItem,
} from '@/services/accountService';

export function WishlistTab({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const { addDraftItem } = useBagActions();
  const { showToast } = useToast();

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['account-wishlist', userId],
    queryFn: () => fetchWishlistProducts(userId),
  });

  const removeMutation = useMutation({
    mutationFn: (productId: string) => removeWishlistEntry(userId, productId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['account-wishlist', userId] });
      showToast({ title: 'Removed from wishlist', variant: 'default' });
    },
  });

  const handleAddToBag = (item: WishlistProductItem) => {
    if (!item.variant_id) {
      showToast({
        title: 'Choose options on product page',
        description: 'Open the gift page to select your preferred variant.',
        variant: 'default',
      });
      return;
    }

    addDraftItem({
      item_type: 'standard',
      product_id: item.product_id,
      product_title: item.title,
      product_slug: item.slug,
      variant_id: item.variant_id,
      variant_label: item.variant_label,
      unit_price: item.price,
      quantity: 1,
      image_url: item.image_url,
    });
  };

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="rounded-sm border border-hairline bg-surface p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-subtle text-brand">
          <Heart className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2 className="font-serif text-xl font-medium text-ink">
            Your wishlist is empty
          </h2>
          <p className="text-sm text-muted">
            Tap the heart icon on any gift to save ideas for upcoming celebrations.
          </p>
        </div>
        <Link to="/shop" className="inline-block">
          <Button variant="primary">Explore Curated Gifts</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <article
          key={item.wishlist_id}
          className="rounded-sm border border-hairline bg-surface overflow-hidden flex flex-col justify-between"
        >
          <Link to={`/products/${item.slug}`} className="block">
            <div className="editorial-frame">
              {item.image_url ? (
                <img
                  src={item.image_url}
                  alt={item.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-muted">
                  <Heart className="h-6 w-6" aria-hidden="true" />
                </div>
              )}
            </div>
          </Link>

          <div className="p-4 space-y-3">
            <div className="space-y-1">
              <Link
                to={`/products/${item.slug}`}
                className="font-serif text-base font-medium text-ink hover:text-brand line-clamp-2"
              >
                {item.title}
              </Link>
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{item.variant_label}</span>
                <span className="text-sm font-semibold text-ink tabular-nums">
                  {formatINR(item.price)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                fullWidth
                disabled={!item.is_available}
                onClick={() => handleAddToBag(item)}
              >
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                <span>{item.is_available ? 'Add to Bag' : 'Paused'}</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Remove ${item.title} from wishlist`}
                onClick={() => removeMutation.mutate(item.product_id)}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

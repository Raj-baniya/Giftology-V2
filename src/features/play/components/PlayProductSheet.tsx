import { Link } from 'react-router-dom';
import { ExternalLink, Gift, ShoppingBag } from 'lucide-react';
import { Badge, BottomSheet, Button } from '@/design-system';
import { useBagActions } from '@/app/providers';
import { formatINR } from '@/lib/formatters';
import type { PlayLinkedProduct } from '@/services/playService';

export interface PlayProductSheetProps {
  product: PlayLinkedProduct | null;
  onClose: () => void;
}

export function PlayProductSheet({ product, onClose }: PlayProductSheetProps) {
  const { addDraftItem } = useBagActions();

  const handleAddToBag = () => {
    if (!product || !product.default_variant_id) return;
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
    onClose();
  };

  return (
    <BottomSheet
      isOpen={Boolean(product)}
      onClose={onClose}
      title="Featured in This Story"
      footer={
        product ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Link to={`/products/${product.slug}`} onClick={onClose} className="block">
              <Button variant="secondary" fullWidth>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                <span>Personalize Gift</span>
              </Button>
            </Link>
            <Button
              variant="primary"
              fullWidth
              disabled={!product.is_available || !product.default_variant_id}
              onClick={handleAddToBag}
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span>
                {product.is_available ? 'Add to Bag' : 'Currently Paused'}
              </span>
            </Button>
          </div>
        ) : undefined
      }
    >
      {product && (
        <div className="flex gap-4">
          <div className="h-28 w-24 shrink-0 overflow-hidden rounded-sm border border-hairline bg-subtle">
            {product.image_url ? (
              <img
                src={product.image_url}
                alt={product.title}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-muted">
                <Gift className="h-6 w-6" aria-hidden="true" />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={product.is_available ? 'trust' : 'subtle'}>
                {product.is_available ? 'Ready to Craft & Ship' : 'Paused'}
              </Badge>
              <span className="text-xs text-muted">{product.default_variant_label}</span>
            </div>
            <h3 className="font-serif text-xl font-medium text-ink">
              {product.title}
            </h3>
            <p className="text-base font-semibold text-ink tabular-nums">
              {formatINR(product.price)}
            </p>
            {product.short_description && (
              <p className="text-sm leading-relaxed text-muted">
                {product.short_description}
              </p>
            )}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

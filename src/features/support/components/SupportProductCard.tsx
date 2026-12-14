import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Gift } from 'lucide-react';
import type { SupportProductCardPayload } from '@/features/support/lib/supportMessageParser';
import { formatINR } from '@/lib/formatters';

export interface SupportProductCardProps {
  product: SupportProductCardPayload;
  onNavigate?: () => void;
  className?: string;
}

function resolveSafeDeepLink(rawLink: string, productId: string): {
  href: string;
  isInternal: boolean;
} {
  const trimmed = rawLink.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return { href: trimmed, isInternal: true };
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('https://') || lower.startsWith('http://')) {
    return { href: trimmed, isInternal: false };
  }
  return { href: `/products/${encodeURIComponent(productId)}`, isInternal: true };
}

export function SupportProductCard({
  product,
  onNavigate,
  className = '',
}: SupportProductCardProps) {
  const [imageError, setImageError] = useState(false);
  const { href, isInternal } = resolveSafeDeepLink(product.deep_link, product.product_id);
  const hasImage = Boolean(product.image_url && !imageError);

  return (
    <article
      className={[
        'group flex items-center gap-3 rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-2.5 text-[#191817]',
        'transition-colors duration-200 ease-editorial hover:border-[#B45B3E]/60 hover:bg-[#FFFFFF]',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="aspect-[4/5] w-14 shrink-0 overflow-hidden rounded-lg border border-[#E8E2D9] bg-[#F2ECE4]">
        {hasImage ? (
          <img
            src={product.image_url ?? undefined}
            alt={product.name}
            loading="lazy"
            onError={() => setImageError(true)}
            className="h-full w-full object-cover transition-transform duration-300 ease-editorial group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[#645F5A]">
            <Gift className="h-5 w-5" aria-hidden="true" />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <h4 className="line-clamp-2 font-serif text-sm font-medium leading-snug text-[#191817]">
          {product.name}
        </h4>

        <p className="font-sans text-xs font-semibold text-[#191817] tabular-nums">
          {formatINR(product.price)}
        </p>
      </div>

      {isInternal ? (
        <Link
          to={href}
          onClick={onNavigate}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-[#E8E2D9] bg-[#FFFFFF] px-3 py-2 font-sans text-xs font-medium text-[#B45B3E] transition-colors duration-200 ease-editorial hover:border-[#B45B3E] hover:bg-[#B45B3E] hover:text-[#FAF8F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45B3E] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF8F5]"
        >
          <span>View Gift</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      ) : (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onNavigate}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-[#E8E2D9] bg-[#FFFFFF] px-3 py-2 font-sans text-xs font-medium text-[#B45B3E] transition-colors duration-200 ease-editorial hover:border-[#B45B3E] hover:bg-[#B45B3E] hover:text-[#FAF8F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45B3E] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF8F5]"
        >
          <span>View Gift</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      )}
    </article>
  );
}

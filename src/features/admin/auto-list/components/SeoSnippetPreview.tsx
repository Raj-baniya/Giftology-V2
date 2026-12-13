import { Globe } from 'lucide-react';

export interface SeoSnippetPreviewProps {
  title: string | null;
  slug: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  shortDescription?: string | null;
  className?: string;
}

/**
 * Live Google SERP snippet preview rendering Giftology's product SEO title,
 * canonical `/products/${slug}` path, and meta description with length indicators.
 */
export function SeoSnippetPreview({
  title,
  slug,
  seoTitle,
  seoDescription,
  shortDescription,
  className = '',
}: SeoSnippetPreviewProps) {
  const effectiveTitle = (seoTitle?.trim() || title?.trim() || 'Untitled Gift Product').slice(
    0,
    160,
  );
  const effectiveSlug =
    slug
      ?.trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'your-gift-slug';
  const effectiveDescription = (
    seoDescription?.trim() ||
    shortDescription?.trim() ||
    'Add an editorial SEO description to preview how this gift appears in Google search results.'
  ).slice(0, 320);

  const titleLen = (seoTitle ?? title ?? '').trim().length;
  const descLen = (seoDescription ?? shortDescription ?? '').trim().length;

  return (
    <div
      className={[
        'rounded-sm border border-[#E2E8F0] bg-[#FAF8F5] p-3.5 space-y-2',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-wider text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <Globe className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          Live Google Search Snippet
        </span>
        <span className="tabular-nums text-[11px] font-normal normal-case text-slate-500">
          Title {titleLen}/60 · Desc {descLen}/160
        </span>
      </div>

      <div className="rounded-sm border border-slate-200 bg-white p-3 space-y-1">
        <div className="flex items-center gap-1.5 text-xs text-slate-600 truncate">
          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#1C1B19] text-[9px] font-semibold text-[#FAF8F5]">
            G
          </span>
          <span className="truncate font-mono text-[11px] text-slate-600">
            giftology.in/products/{effectiveSlug}
          </span>
        </div>

        <p
          className="text-base font-medium leading-snug text-[#1A0DAB] line-clamp-1"
          title={effectiveTitle}
        >
          {effectiveTitle}
        </p>

        <p className="text-xs leading-relaxed text-[#4D5156] line-clamp-2">
          {effectiveDescription}
        </p>
      </div>
    </div>
  );
}

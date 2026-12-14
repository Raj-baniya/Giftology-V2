export const SITE_NAME = 'Giftology';
export const DEFAULT_SITE_URL = 'https://giftology.store';

export const EPHEMERAL_FILTER_PARAMS = [
  'fbclid',
  'gclid',
  'ref',
  'source',
  'sort',
  'page',
  'supportTicket',
  'token',
  'showResults',
] as const;

const EPHEMERAL_FILTER_PARAM_SET = new Set<string>(
  EPHEMERAL_FILTER_PARAMS.map((param) => param.toLowerCase()),
);

function isEphemeralQueryParam(key: string): boolean {
  const lower = key.trim().toLowerCase();
  return lower.startsWith('utm_') || EPHEMERAL_FILTER_PARAM_SET.has(lower);
}

function normalizeSiteOrigin(siteUrl: string): string {
  const trimmed = (siteUrl || DEFAULT_SITE_URL).trim();
  const candidate = trimmed.length > 0 ? trimmed : DEFAULT_SITE_URL;
  return candidate.replace(/\/+$/, '');
}

function normalizeCanonicalPath(pathname: string): string {
  const trimmed = (pathname || '/').trim();
  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const collapsed = withLeadingSlash.replace(/\/{2,}/g, '/');
  if (collapsed.length <= 1) {
    return '/';
  }
  return collapsed.replace(/\/+$/, '') || '/';
}

/**
 * Normalizes canonical storefront URLs by trimming trailing slashes (except root `/`),
 * stripping tracking/ephemeral query parameters (`utm_*`, `fbclid`, `gclid`, `ref`,
 * `source`, `sort`, `page`, `supportTicket`, `token`, `showResults`), and sorting
 * remaining semantic query parameters alphabetically.
 */
export function normalizeCanonicalUrl(
  siteUrl: string,
  pathname: string,
  search?: string,
): string {
  const origin = normalizeSiteOrigin(siteUrl);

  let rawPath = pathname || '/';
  let rawSearch = search ?? '';

  const queryIdx = rawPath.indexOf('?');
  if (queryIdx !== -1) {
    if (!rawSearch) {
      rawSearch = rawPath.slice(queryIdx + 1);
    }
    rawPath = rawPath.slice(0, queryIdx);
  }

  const hashIdx = rawSearch.indexOf('#');
  if (hashIdx !== -1) {
    rawSearch = rawSearch.slice(0, hashIdx);
  }

  const cleanPath = normalizeCanonicalPath(rawPath);
  const cleanSearch = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;

  if (!cleanSearch) {
    return `${origin}${cleanPath}`;
  }

  const inputParams = new URLSearchParams(cleanSearch);
  const keptEntries: Array<[string, string]> = [];

  for (const [key, value] of inputParams.entries()) {
    const trimmedKey = key.trim();
    const trimmedValue = value.trim();
    if (!trimmedKey || !trimmedValue) {
      continue;
    }
    if (isEphemeralQueryParam(trimmedKey)) {
      continue;
    }
    keptEntries.push([trimmedKey, trimmedValue]);
  }

  if (keptEntries.length === 0) {
    return `${origin}${cleanPath}`;
  }

  keptEntries.sort((a, b) => {
    const keyDiff = a[0].localeCompare(b[0]);
    if (keyDiff !== 0) {
      return keyDiff;
    }
    return a[1].localeCompare(b[1]);
  });

  const canonicalParams = new URLSearchParams();
  for (const [key, value] of keptEntries) {
    canonicalParams.append(key, value);
  }

  return `${origin}${cleanPath}?${canonicalParams.toString()}`;
}

export interface OrganizationJsonLd {
  '@context': 'https://schema.org';
  '@type': 'Organization';
  name: string;
  url: string;
  logo: string;
  contactPoint: {
    '@type': 'ContactPoint';
    contactType: string;
    areaServed: string;
    availableLanguage: string[];
  };
}

export function buildOrganizationJsonLd(siteUrl: string): OrganizationJsonLd {
  const origin = normalizeSiteOrigin(siteUrl);
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: origin,
    logo: `${origin}/icons/icon-512x512.png`,
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      areaServed: 'IN',
      availableLanguage: ['English', 'Hindi'],
    },
  };
}

export interface BreadcrumbItemInput {
  name: string;
  url: string;
}

export interface BreadcrumbJsonLd {
  '@context': 'https://schema.org';
  '@type': 'BreadcrumbList';
  itemListElement: Array<{
    '@type': 'ListItem';
    position: number;
    name: string;
    item: string;
  }>;
}

export function buildBreadcrumbJsonLd(
  items: Array<BreadcrumbItemInput>,
): BreadcrumbJsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export interface ProductJsonLdInput {
  siteUrl: string;
  slug: string;
  name: string;
  description: string;
  imageUrls: string[];
  sku?: string | null;
  priceInr: number;
  isAvailable: boolean;
  ratingValue?: number | null;
  reviewCount?: number | null;
}

export interface ProductJsonLd {
  '@context': 'https://schema.org';
  '@type': 'Product';
  name: string;
  description: string;
  image: string[];
  sku?: string;
  brand: {
    '@type': 'Brand';
    name: string;
  };
  offers: {
    '@type': 'Offer';
    priceCurrency: 'INR';
    price: string;
    availability: 'https://schema.org/InStock' | 'https://schema.org/OutOfStock';
    url: string;
  };
  aggregateRating?: {
    '@type': 'AggregateRating';
    ratingValue: number;
    reviewCount: number;
  };
}

export function buildProductJsonLd(input: ProductJsonLdInput): ProductJsonLd {
  const productUrl = normalizeCanonicalUrl(input.siteUrl, `/products/${input.slug}`);
  const images = input.imageUrls.map((url) => url.trim()).filter(Boolean);

  const schema: ProductJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: input.name,
    description: input.description,
    image: images,
    brand: {
      '@type': 'Brand',
      name: SITE_NAME,
    },
    offers: {
      '@type': 'Offer',
      priceCurrency: 'INR',
      price: String(input.priceInr),
      availability: input.isAvailable
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      url: productUrl,
    },
  };

  const trimmedSku = input.sku?.trim();
  if (trimmedSku) {
    schema.sku = trimmedSku;
  }

  if (
    typeof input.reviewCount === 'number' &&
    input.reviewCount > 0 &&
    typeof input.ratingValue === 'number' &&
    input.ratingValue > 0
  ) {
    schema.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: input.ratingValue,
      reviewCount: input.reviewCount,
    };
  }

  return schema;
}

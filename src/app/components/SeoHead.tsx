import { useEffect } from 'react';
import { publicEnv } from '@/lib/env';
import {
  DEFAULT_SITE_URL,
  SITE_NAME,
  normalizeCanonicalUrl,
} from '@/lib/seo';

export interface SeoHeadProps {
  title: string;
  description: string;
  canonicalUrl?: string;
  pathname?: string;
  search?: string;
  imageUrl?: string;
  ogType?: 'website' | 'product' | 'article';
  noIndex?: boolean;
  jsonLd?: object | object[];
}

const SEO_SCRIPT_ATTR = 'data-giftology-seo';

function upsertMetaTag(
  attrName: 'name' | 'property',
  attrValue: string,
  content: string,
): HTMLMetaElement {
  const selector = `meta[${attrName}="${attrValue}"]`;
  let element = document.head.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attrName, attrValue);
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
  return element;
}

function removeMetaTag(attrName: 'name' | 'property', attrValue: string): void {
  const existing = document.head.querySelector<HTMLMetaElement>(
    `meta[${attrName}="${attrValue}"]`,
  );
  if (existing) {
    existing.remove();
  }
}

function upsertCanonicalLink(href: string): HTMLLinkElement {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
  return link;
}

function resolveSiteOrigin(): string {
  if (publicEnv.VITE_SITE_URL) {
    return publicEnv.VITE_SITE_URL.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return DEFAULT_SITE_URL;
}

function resolveCanonicalHref(
  siteOrigin: string,
  canonicalUrl?: string,
  pathname?: string,
  search?: string,
): string {
  if (canonicalUrl) {
    try {
      const parsed = new URL(canonicalUrl, siteOrigin);
      return normalizeCanonicalUrl(parsed.origin, parsed.pathname, parsed.search);
    } catch {
      return canonicalUrl;
    }
  }

  const targetPath =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const targetSearch =
    search ?? (typeof window !== 'undefined' ? window.location.search : '');

  return normalizeCanonicalUrl(siteOrigin, targetPath, targetSearch);
}

/**
 * Declarative head manager for title, description, canonical link, OpenGraph,
 * Twitter Card, optional noindex directives, and JSON-LD structured data.
 */
export function SeoHead({
  title,
  description,
  canonicalUrl,
  pathname,
  search,
  imageUrl,
  ogType = 'website',
  noIndex = false,
  jsonLd,
}: SeoHeadProps) {
  const jsonLdSerialized = JSON.stringify(jsonLd ?? null);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }

    const siteOrigin = resolveSiteOrigin();
    const resolvedCanonical = resolveCanonicalHref(
      siteOrigin,
      canonicalUrl,
      pathname,
      search,
    );
    const resolvedImage =
      imageUrl?.trim() || `${siteOrigin}/icons/icon-512x512.png`;

    document.title = title;

    upsertMetaTag('name', 'description', description);
    upsertCanonicalLink(resolvedCanonical);

    upsertMetaTag('property', 'og:title', title);
    upsertMetaTag('property', 'og:description', description);
    upsertMetaTag('property', 'og:image', resolvedImage);
    upsertMetaTag('property', 'og:type', ogType);
    upsertMetaTag('property', 'og:url', resolvedCanonical);
    upsertMetaTag('property', 'og:site_name', SITE_NAME);

    upsertMetaTag('name', 'twitter:card', 'summary_large_image');
    upsertMetaTag('name', 'twitter:title', title);
    upsertMetaTag('name', 'twitter:description', description);
    upsertMetaTag('name', 'twitter:image', resolvedImage);

    if (noIndex) {
      upsertMetaTag('name', 'robots', 'noindex,nofollow');
    } else {
      removeMetaTag('name', 'robots');
    }

    const existingJsonLdScripts = document.head.querySelectorAll(
      `script[type="application/ld+json"][${SEO_SCRIPT_ATTR}="true"]`,
    );
    for (const node of existingJsonLdScripts) {
      node.remove();
    }

    const createdScripts: HTMLScriptElement[] = [];
    const parsedJsonLd = JSON.parse(jsonLdSerialized) as
      | Array<Record<string, unknown>>
      | Record<string, unknown>
      | null;

    const schemas = Array.isArray(parsedJsonLd)
      ? parsedJsonLd
      : parsedJsonLd
        ? [parsedJsonLd]
        : [];

    for (const schema of schemas) {
      if (!schema || typeof schema !== 'object') continue;
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.setAttribute(SEO_SCRIPT_ATTR, 'true');
      script.textContent = JSON.stringify(schema);
      document.head.appendChild(script);
      createdScripts.push(script);
    }

    return () => {
      for (const script of createdScripts) {
        script.remove();
      }
      if (noIndex) {
        removeMetaTag('name', 'robots');
      }
    };
  }, [
    title,
    description,
    canonicalUrl,
    pathname,
    search,
    imageUrl,
    ogType,
    noIndex,
    jsonLdSerialized,
  ]);

  return null;
}

export type PwaCacheStrategy = 'NetworkOnly' | 'CacheFirst' | 'StaleWhileRevalidate';

export const NETWORK_ONLY_PATH_PREFIXES = [
  '/auth/',
  '/rest/v1/orders',
  '/rest/v1/carts',
  '/rest/v1/profiles',
  '/rest/v1/gift_personalizations',
  '/rest/v1/support_',
  '/functions/v1/',
  '/admin/',
] as const;

export const NETWORK_ONLY_HOSTS = [
  'checkout.razorpay.com',
  'api.razorpay.com',
] as const;

export interface PwaRuntimeCachingRuleSpec {
  id: string;
  description: string;
  urlPatternSource: string;
  urlPatternFlags?: string;
  handler: PwaCacheStrategy;
  cacheName?: string;
  expiration?: {
    maxEntries: number;
    maxAgeSeconds: number;
  };
}

/**
 * Shared Workbox runtimeCaching specification consumed by `vite.config.ts` and
 * verified by unit tests. NetworkOnly safety rules are ordered first so they
 * always supersede asset or fallback matches.
 */
export const PWA_RUNTIME_CACHING_RULES: ReadonlyArray<PwaRuntimeCachingRuleSpec> = [
  {
    id: 'network-only-razorpay',
    description: 'Never cache Razorpay checkout or API calls',
    urlPatternSource: '^https:\\/\\/(?:checkout|api)\\.razorpay\\.com\\/',
    urlPatternFlags: 'i',
    handler: 'NetworkOnly',
  },
  {
    id: 'network-only-auth-and-functions',
    description: 'Never cache Supabase Auth or Edge Functions',
    urlPatternSource: '\\/(?:auth|functions\\/v1)(?:\\/|$)',
    urlPatternFlags: 'i',
    handler: 'NetworkOnly',
  },
  {
    id: 'network-only-sensitive-rest',
    description: 'Never cache user orders, carts, profiles, personalizations, or support tickets',
    urlPatternSource:
      '\\/rest\\/v1\\/(?:orders|carts|profiles|gift_personalizations|support_)',
    urlPatternFlags: 'i',
    handler: 'NetworkOnly',
  },
  {
    id: 'network-only-admin',
    description: 'Never cache admin routes or payloads',
    urlPatternSource: '\\/admin(?:\\/|$|\\?)',
    urlPatternFlags: 'i',
    handler: 'NetworkOnly',
  },
  {
    id: 'cache-first-hashed-assets',
    description: 'Cache immutable Vite hashed JS/CSS bundles',
    urlPatternSource: '\\/assets\\/.*\\.(?:js|css)(?:\\?.*)?$',
    urlPatternFlags: 'i',
    handler: 'CacheFirst',
    cacheName: 'giftology-assets-v1',
    expiration: {
      maxEntries: 80,
      maxAgeSeconds: 60 * 60 * 24 * 30,
    },
  },
  {
    id: 'cache-first-google-fonts',
    description: 'Cache Fraunces and Plus Jakarta Sans font stylesheets and binaries',
    urlPatternSource: '^https:\\/\\/fonts\\.(?:googleapis|gstatic)\\.com\\/',
    urlPatternFlags: 'i',
    handler: 'CacheFirst',
    cacheName: 'giftology-fonts-v1',
    expiration: {
      maxEntries: 30,
      maxAgeSeconds: 60 * 60 * 24 * 365,
    },
  },
  {
    id: 'cache-first-icons',
    description: 'Cache PWA app icons',
    urlPatternSource: '\\/icons\\/.+',
    urlPatternFlags: 'i',
    handler: 'CacheFirst',
    cacheName: 'giftology-icons-v1',
    expiration: {
      maxEntries: 16,
      maxAgeSeconds: 60 * 60 * 24 * 30,
    },
  },
  {
    id: 'swr-catalog-images',
    description: 'Stale-while-revalidate for public unpersonalized catalog media',
    urlPatternSource:
      '\\/storage\\/v1\\/object\\/public\\/(?:catalog-media|catalog)\\/',
    urlPatternFlags: 'i',
    handler: 'StaleWhileRevalidate',
    cacheName: 'giftology-catalog-images-v1',
    expiration: {
      maxEntries: 150,
      maxAgeSeconds: 60 * 60 * 24 * 7,
    },
  },
];

/**
 * Classifies a request URL into a strict PWA caching strategy using a
 * fail-closed default ('NetworkOnly') for any unrecognized dynamic or API route.
 */
export function classifyPwaCacheStrategy(rawUrl: string): PwaCacheStrategy {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return 'NetworkOnly';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, 'https://giftology.store');
  } catch {
    return 'NetworkOnly';
  }

  const hostname = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;
  const lowerPath = pathname.toLowerCase();

  if (
    NETWORK_ONLY_HOSTS.some(
      (host) => hostname === host || hostname.endsWith(`.${host}`),
    )
  ) {
    return 'NetworkOnly';
  }

  if (lowerPath === '/admin' || lowerPath === '/auth') {
    return 'NetworkOnly';
  }

  if (
    NETWORK_ONLY_PATH_PREFIXES.some((prefix) =>
      lowerPath.startsWith(prefix.toLowerCase()),
    )
  ) {
    return 'NetworkOnly';
  }

  if (hostname === 'fonts.googleapis.com' || hostname === 'fonts.gstatic.com') {
    return 'CacheFirst';
  }

  if (/^\/assets\/[^?#]+\.(?:js|css)$/i.test(pathname)) {
    return 'CacheFirst';
  }

  if (/^\/icons\/.+$/i.test(pathname)) {
    return 'CacheFirst';
  }

  if (
    lowerPath.startsWith('/storage/v1/object/public/catalog-media/') ||
    lowerPath.startsWith('/storage/v1/object/public/catalog/')
  ) {
    return 'StaleWhileRevalidate';
  }

  return 'NetworkOnly';
}

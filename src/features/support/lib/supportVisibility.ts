export interface SupportLauncherVisibilityInput {
  pathname: string;
  isRazorpayModalOpen: boolean;
}

const SUPPRESSED_ROUTE_PREFIXES = ['/checkout', '/admin', '/unwrap', '/claim'] as const;

/**
 * Suppresses the floating support launcher during Razorpay payment modals
 * and on `/checkout`, `/admin`, `/unwrap`, and `/claim` routes.
 */
export function shouldSuppressSupportLauncher({
  pathname,
  isRazorpayModalOpen,
}: SupportLauncherVisibilityInput): boolean {
  if (isRazorpayModalOpen === true) {
    return true;
  }

  const normalizedPath = (pathname || '/').trim();
  return SUPPRESSED_ROUTE_PREFIXES.some((prefix) =>
    normalizedPath.startsWith(prefix),
  );
}

/**
 * Detects product detail routes (`/products/:slug`) so mobile launcher positioning
 * shifts up by 68px cleanly above the PDP sticky Add-to-Bag bar.
 */
export function isPdpPath(pathname: string): boolean {
  return /^\/products\/[^/]+/.test((pathname || '').trim());
}

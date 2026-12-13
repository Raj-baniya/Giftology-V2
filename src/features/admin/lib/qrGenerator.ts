import QRCode from 'qrcode';

const DEFAULT_QR_OPTIONS = {
  margin: 1,
  width: 220,
  color: {
    dark: '#191817',
    light: '#FFFFFF',
  },
} as const;

/**
 * Builds the canonical customer unwrap URL for a dynamic QR greeting card.
 */
export function generateUnwrapUrl(token: string, siteUrl?: string): string {
  const cleanToken = token.trim();
  if (!cleanToken) {
    throw new Error('Unwrap token is required to generate a QR URL.');
  }

  const resolvedBase =
    siteUrl?.trim() ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '') ||
    'https://giftology.in';

  const cleanSiteUrl = resolvedBase.replace(/\/+$/, '');
  return `${cleanSiteUrl}/unwrap/${encodeURIComponent(cleanToken)}`;
}

/**
 * Generates an inline vector SVG QR code string for print-ready greeting card sheets.
 */
export async function generateQrSvg(url: string): Promise<string> {
  const cleanUrl = url.trim();
  if (!cleanUrl) {
    throw new Error('URL is required to generate QR SVG.');
  }

  return QRCode.toString(cleanUrl, {
    type: 'svg',
    margin: DEFAULT_QR_OPTIONS.margin,
    width: DEFAULT_QR_OPTIONS.width,
    color: { ...DEFAULT_QR_OPTIONS.color },
  });
}

/**
 * Generates a PNG data URL QR code for card-stock downloads or fallback previews.
 */
export async function generateQrDataUrl(url: string): Promise<string> {
  const cleanUrl = url.trim();
  if (!cleanUrl) {
    throw new Error('URL is required to generate QR data URL.');
  }

  return QRCode.toDataURL(cleanUrl, {
    margin: DEFAULT_QR_OPTIONS.margin,
    width: DEFAULT_QR_OPTIONS.width,
    color: { ...DEFAULT_QR_OPTIONS.color },
  });
}

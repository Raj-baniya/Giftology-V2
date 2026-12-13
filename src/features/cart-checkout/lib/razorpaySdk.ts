import { publicEnv } from '@/lib/env';

export const RAZORPAY_CHECKOUT_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';

export interface RazorpayPaymentSuccessPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface RazorpayCheckoutOptions {
  razorpayOrderId: string;
  amountPaise: number;
  currency?: string;
  orderNumber?: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  description?: string;
}

export class RazorpayCheckoutError extends Error {
  readonly code: 'MISSING_KEY' | 'SDK_LOAD_FAILED' | 'DISMISSED' | 'PAYMENT_FAILED';
  readonly description?: string;

  constructor(
    code: RazorpayCheckoutError['code'],
    message: string,
    description?: string,
  ) {
    super(message);
    this.name = 'RazorpayCheckoutError';
    this.code = code;
    this.description = description;
  }
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, handler: (response: unknown) => void) => void;
}

interface RazorpayConstructor {
  new (options: Record<string, unknown>): RazorpayInstance;
}

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

let razorpayLoadPromise: Promise<void> | null = null;

/**
 * Dynamically injects the official Razorpay Standard Checkout script once and
 * caches the load promise across concurrent calls.
 */
export function loadRazorpayScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(
      new RazorpayCheckoutError(
        'SDK_LOAD_FAILED',
        'Razorpay Checkout is only available in browser environments.',
      ),
    );
  }

  if (window.Razorpay) {
    return Promise.resolve();
  }

  if (razorpayLoadPromise) {
    return razorpayLoadPromise;
  }

  razorpayLoadPromise = new Promise<void>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_CHECKOUT_SCRIPT_URL}"]`,
    );

    if (existingScript) {
      existingScript.addEventListener('load', () => resolve(), { once: true });
      existingScript.addEventListener(
        'error',
        () => {
          razorpayLoadPromise = null;
          reject(
            new RazorpayCheckoutError(
              'SDK_LOAD_FAILED',
              'Failed to load Razorpay payment checkout.',
            ),
          );
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = RAZORPAY_CHECKOUT_SCRIPT_URL;
    script.async = true;

    script.onload = () => {
      if (window.Razorpay) {
        resolve();
      } else {
        razorpayLoadPromise = null;
        reject(
          new RazorpayCheckoutError(
            'SDK_LOAD_FAILED',
            'Razorpay SDK loaded without initializing window.Razorpay.',
          ),
        );
      }
    };

    script.onerror = () => {
      razorpayLoadPromise = null;
      reject(
        new RazorpayCheckoutError(
          'SDK_LOAD_FAILED',
          'Could not connect to Razorpay Checkout. Check your network connection.',
        ),
      );
    };

    document.head.appendChild(script);
  });

  return razorpayLoadPromise;
}

/**
 * Opens UPI-prioritized Razorpay Standard Checkout using only the public
 * `VITE_RAZORPAY_KEY_ID` environment variable. Never handles Razorpay secrets.
 */
export async function openRazorpayCheckout(
  options: RazorpayCheckoutOptions,
): Promise<RazorpayPaymentSuccessPayload> {
  const keyId = publicEnv.VITE_RAZORPAY_KEY_ID;
  if (!keyId) {
    throw new RazorpayCheckoutError(
      'MISSING_KEY',
      'Razorpay public key (VITE_RAZORPAY_KEY_ID) is not configured yet.',
    );
  }

  await loadRazorpayScript();

  const RazorpayCtor = window.Razorpay;
  if (!RazorpayCtor) {
    throw new RazorpayCheckoutError(
      'SDK_LOAD_FAILED',
      'Razorpay Checkout could not be initialized.',
    );
  }

  return new Promise<RazorpayPaymentSuccessPayload>((resolve, reject) => {
    let settled = false;

    const instance = new RazorpayCtor({
      key: keyId,
      amount: options.amountPaise,
      currency: options.currency ?? 'INR',
      name: 'Giftology',
      description:
        options.description ??
        (options.orderNumber
          ? `Order ${options.orderNumber}`
          : 'Curated Giftology Order'),
      order_id: options.razorpayOrderId,
      prefill: {
        name: options.customerName ?? undefined,
        email: options.customerEmail ?? undefined,
        contact: options.customerPhone ? `+91${options.customerPhone}` : undefined,
      },
      notes: {
        order_number: options.orderNumber ?? '',
      },
      theme: {
        color: '#B45B3E',
        backdrop_color: '#191817',
      },
      config: {
        display: {
          blocks: {
            upi: {
              name: 'Pay via UPI (GPay, PhonePe, Paytm)',
              instruments: [{ method: 'upi' }],
            },
            other: {
              name: 'Cards, Netbanking & Wallets',
              instruments: [
                { method: 'card' },
                { method: 'netbanking' },
                { method: 'wallet' },
              ],
            },
          },
          sequence: ['block.upi', 'block.other'],
          preferences: {
            show_default_blocks: false,
          },
        },
      },
      handler: (response: unknown) => {
        if (settled) return;
        settled = true;
        const payload = response as Partial<RazorpayPaymentSuccessPayload>;
        if (
          payload.razorpay_order_id &&
          payload.razorpay_payment_id &&
          payload.razorpay_signature
        ) {
          resolve({
            razorpay_order_id: payload.razorpay_order_id,
            razorpay_payment_id: payload.razorpay_payment_id,
            razorpay_signature: payload.razorpay_signature,
          });
        } else {
          reject(
            new RazorpayCheckoutError(
              'PAYMENT_FAILED',
              'Incomplete payment response received from Razorpay.',
            ),
          );
        }
      },
      modal: {
        ondismiss: () => {
          if (settled) return;
          settled = true;
          reject(
            new RazorpayCheckoutError(
              'DISMISSED',
              'Payment window was closed before completion. Your gift draft is still saved.',
            ),
          );
        },
      },
    });

    instance.on('payment.failed', (failureEvent: unknown) => {
      if (settled) return;
      settled = true;
      const errObj = (failureEvent as { error?: { description?: string; reason?: string } })
        ?.error;
      reject(
        new RazorpayCheckoutError(
          'PAYMENT_FAILED',
          errObj?.description ?? 'Payment could not be completed. Please try another method.',
          errObj?.reason,
        ),
      );
    });

    instance.open();
  });
}

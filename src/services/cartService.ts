import type { BagDraftItem } from '@/features/cart-checkout/store/bagDraftStore';
import {
  createGuestSupabaseClient,
  supabaseClient,
} from '@/services/supabaseClient';

export const GUEST_TOKEN_STORAGE_KEY = 'giftology_guest_token';
export const CART_GIFTING_PREFS_STORAGE_KEY = 'giftology_cart_gifting_prefs';

export type CartAddonType = 'wrap' | 'greeting_card' | 'qr_video_card' | 'ribbon';

export interface CartAddonItem {
  id: string;
  type: CartAddonType;
  title: string;
  description: string | null;
  preview_url: string | null;
  price: number;
}

export interface CouponValidationResult {
  valid: boolean;
  discount_amount: number;
  coupon_id: string | null;
  message: string;
  code?: string;
  discount_type?: string;
}

export interface CartGiftingPreferences {
  isGift: boolean;
  orderGiftNote: string;
  selectedOrderAddonIds: string[];
  appliedCoupon: CouponValidationResult | null;
}

export interface SyncCartResult {
  cartId: string | null;
  synced: boolean;
  error?: string;
}

export interface MergeGuestCartResult {
  merged: boolean;
  cartId: string | null;
  error?: string;
}

interface DynamicRpcResponse {
  data: unknown;
  error: { message?: string } | null;
}

interface DynamicRpcClient {
  rpc: (fn: string, params?: Record<string, unknown>) => Promise<DynamicRpcResponse>;
}

const VALID_ADDON_TYPES = new Set<CartAddonType>([
  'wrap',
  'greeting_card',
  'qr_video_card',
  'ribbon',
]);

const DEFAULT_CART_GIFTING_PREFS: CartGiftingPreferences = {
  isGift: true,
  orderGiftNote: '',
  selectedOrderAddonIds: [],
  appliedCoupon: null,
};

function generateSecureToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `guest_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/**
 * Returns the persisted guest cart session token from browser storage,
 * generating and saving a cryptographically random UUID if none exists.
 */
export function getOrCreateGuestToken(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = window.localStorage.getItem(GUEST_TOKEN_STORAGE_KEY)?.trim();
      if (existing && existing.length >= 12) {
        return existing;
      }
      const created = generateSecureToken();
      window.localStorage.setItem(GUEST_TOKEN_STORAGE_KEY, created);
      return created;
    }
  } catch {
    // Ignore private-browsing / storage quota restrictions
  }
  return generateSecureToken();
}

/**
 * Returns the authenticated Supabase client when signed in, or a guest-scoped
 * client carrying the `x-guest-token` header required by cart/order RLS policies.
 */
export function getCartClient(
  userId: string | null | undefined,
  guestToken?: string | null,
) {
  if (userId) {
    return supabaseClient;
  }
  const resolvedToken = guestToken?.trim() || getOrCreateGuestToken();
  return createGuestSupabaseClient(resolvedToken);
}

/**
 * Reads persisted order-level gifting preferences (gift toggle, order note,
 * order add-ons, and applied coupon) shared between CartDrawer and CheckoutPage.
 */
export function getStoredCartGiftingPrefs(): CartGiftingPreferences {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_CART_GIFTING_PREFS };
    }
    const raw = window.localStorage.getItem(CART_GIFTING_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CART_GIFTING_PREFS };
    const parsed = JSON.parse(raw) as Partial<CartGiftingPreferences>;
    return {
      isGift: typeof parsed.isGift === 'boolean' ? parsed.isGift : true,
      orderGiftNote: typeof parsed.orderGiftNote === 'string' ? parsed.orderGiftNote : '',
      selectedOrderAddonIds: Array.isArray(parsed.selectedOrderAddonIds)
        ? parsed.selectedOrderAddonIds.filter((id): id is string => typeof id === 'string')
        : [],
      appliedCoupon:
        parsed.appliedCoupon &&
        typeof parsed.appliedCoupon === 'object' &&
        parsed.appliedCoupon.valid === true
          ? parsed.appliedCoupon
          : null,
    };
  } catch {
    return { ...DEFAULT_CART_GIFTING_PREFS };
  }
}

/**
 * Saves order-level gifting preferences safely to localStorage.
 */
export function saveStoredCartGiftingPrefs(prefs: CartGiftingPreferences): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(
      CART_GIFTING_PREFS_STORAGE_KEY,
      JSON.stringify(prefs),
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

/**
 * Fetches active curated gifting add-ons (wraps, greeting cards, QR video cards, ribbons).
 * Gracefully returns an empty list if Supabase is offline or unconfigured.
 */
export async function fetchActiveCartAddons(): Promise<CartAddonItem[]> {
  try {
    const { data, error } = await supabaseClient
      .from('gift_addons')
      .select('id, type, title, description, preview_url, price')
      .eq('is_active', true)
      .order('price', { ascending: true });

    if (error || !data) {
      return [];
    }

    return data.map((row) => ({
      id: row.id,
      type: VALID_ADDON_TYPES.has(row.type as CartAddonType)
        ? (row.type as CartAddonType)
        : 'wrap',
      title: row.title,
      description: row.description,
      preview_url: row.preview_url,
      price: toFiniteNumber(row.price, 0),
    }));
  } catch {
    return [];
  }
}

/**
 * Synchronizes local Zustand bag draft items into Supabase `carts`, `cart_items`,
 * and `gift_personalizations`. Gracefully falls back when offline or unconfigured.
 */
export async function syncDraftToSupabaseCart(
  userId: string | null | undefined,
  items: BagDraftItem[],
  guestTokenOverride?: string,
): Promise<SyncCartResult> {
  const token = guestTokenOverride?.trim() || getOrCreateGuestToken();
  const client = getCartClient(userId, token);

  try {
    let existingCartId: string | null = null;

    if (userId) {
      const { data: userCart } = await client
        .from('carts')
        .select('id')
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      existingCartId = userCart?.id ?? null;
    } else {
      const { data: guestCart } = await client
        .from('carts')
        .select('id')
        .eq('guest_token', token)
        .eq('status', 'active')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      existingCartId = guestCart?.id ?? null;
    }

    if (!existingCartId && items.length === 0) {
      return { cartId: null, synced: true };
    }

    let cartId = existingCartId;
    if (!cartId) {
      const { data: createdCart, error: createError } = await client
        .from('carts')
        .insert({
          user_id: userId ?? null,
          guest_token: userId ? null : token,
          status: 'active',
        })
        .select('id')
        .single();

      if (createError || !createdCart) {
        return {
          cartId: null,
          synced: false,
          error: createError?.message ?? 'Could not initialize remote cart.',
        };
      }
      cartId = createdCart.id;
    }

    // Replace existing cart_items cleanly so remote cart mirrors active draft state.
    const { error: deleteError } = await client
      .from('cart_items')
      .delete()
      .eq('cart_id', cartId);

    if (deleteError) {
      return {
        cartId,
        synced: false,
        error: deleteError.message,
      };
    }

    for (const item of items) {
      if (item.item_type === 'standard') {
        const { data: insertedItem, error: itemError } = await client
          .from('cart_items')
          .insert({
            cart_id: cartId,
            product_id: item.product_id,
            variant_id: item.variant_id,
            quantity: item.quantity,
            hamper_config: null,
          })
          .select('id')
          .single();

        if (itemError || !insertedItem) {
          continue;
        }

        const p = item.personalization;
        if (
          p &&
          (p.recipient_name ||
            p.sender_name ||
            p.gift_message ||
            p.photo_storage_path ||
            (p.addon_ids && p.addon_ids.length > 0) ||
            p.qr_video_enabled ||
            p.custom_fields)
        ) {
          const personalizationPayload = {
            cart_item_id: insertedItem.id,
            recipient_name: p.recipient_name ?? null,
            sender_name: p.sender_name ?? null,
            gift_message: p.gift_message ?? null,
            photo_storage_path: p.photo_storage_path ?? null,
            // PostgreSQL column is UUID[]; cast locally for pre-Phase-4 generated types compatibility.
            addon_ids: (p.addon_ids ?? []) as unknown as string,
            custom_fields: {
              ...(p.custom_fields ?? {}),
              qr_video_enabled: Boolean(p.qr_video_enabled),
            },
          };
          await client.from('gift_personalizations').insert(personalizationPayload);
        }
      } else {
        const anchorProductId = item.slot_items[0]?.product_id;
        if (!anchorProductId) {
          continue;
        }

        const hamperConfig = {
          hamper_template_id: item.hamper_template_id,
          box_name: item.box_name,
          base_price: item.base_price,
          slot_items: item.slot_items.map((slot) => ({
            product_id: slot.product_id,
            variant_id: slot.variant_id,
            title: slot.title,
            price: slot.price,
            image_url: slot.image_url ?? null,
          })),
          finishing_touches: {
            ribbon_color: item.finishing_touches.ribbon_color,
            card_id: item.finishing_touches.card_id,
            card_title: item.finishing_touches.card_title ?? null,
            personal_note: item.finishing_touches.personal_note,
            qr_video_enabled: item.finishing_touches.qr_video_enabled,
            addons_total: item.finishing_touches.addons_total ?? 0,
          },
          bundle_discount_applied: item.bundle_discount_applied,
          final_calculated_price: item.final_calculated_price,
        };

        const { data: insertedHamper, error: hamperError } = await client
          .from('cart_items')
          .insert({
            cart_id: cartId,
            product_id: anchorProductId,
            variant_id: item.slot_items[0]?.variant_id ?? null,
            quantity: item.quantity,
            hamper_config: hamperConfig,
          })
          .select('id')
          .single();

        if (!hamperError && insertedHamper && item.finishing_touches.personal_note) {
          const addonIds = item.finishing_touches.card_id
            ? [item.finishing_touches.card_id]
            : [];
          await client.from('gift_personalizations').insert({
            cart_item_id: insertedHamper.id,
            gift_message: item.finishing_touches.personal_note,
            addon_ids: addonIds as unknown as string,
            custom_fields: {
              hamper_template_id: item.hamper_template_id,
              ribbon_color: item.finishing_touches.ribbon_color,
              qr_video_enabled: item.finishing_touches.qr_video_enabled,
            },
          });
        }
      }
    }

    return { cartId, synced: true };
  } catch (err) {
    return {
      cartId: null,
      synced: false,
      error: err instanceof Error ? err.message : 'Unable to sync cart right now.',
    };
  }
}

/**
 * Merges a guest cart into the authenticated user's cart via `merge_guest_cart` RPC.
 */
export async function mergeGuestCartOnAuth(
  guestToken: string,
): Promise<MergeGuestCartResult> {
  const trimmedToken = guestToken.trim();
  if (!trimmedToken) {
    return { merged: false, cartId: null };
  }

  try {
    const rpcClient = supabaseClient as unknown as DynamicRpcClient;
    const { data, error } = await rpcClient.rpc('merge_guest_cart', {
      p_guest_token: trimmedToken,
    });

    if (error) {
      return {
        merged: false,
        cartId: null,
        error: error.message ?? 'Could not merge guest cart.',
      };
    }

    if (typeof data === 'string') {
      return { merged: true, cartId: data };
    }

    if (data && typeof data === 'object') {
      const record = Array.isArray(data)
        ? (data[0] as Record<string, unknown> | undefined)
        : (data as Record<string, unknown>);
      const cartId =
        typeof record?.cart_id === 'string'
          ? record.cart_id
          : typeof record?.id === 'string'
            ? record.id
            : null;
      return { merged: true, cartId };
    }

    return { merged: true, cartId: null };
  } catch (err) {
    return {
      merged: false,
      cartId: null,
      error: err instanceof Error ? err.message : 'Guest cart merge unavailable.',
    };
  }
}

/**
 * Validates a promo/coupon code server-side via the `validate_coupon` RPC.
 */
export async function validateCoupon(
  code: string,
  subtotal: number,
  userId?: string | null,
): Promise<CouponValidationResult> {
  const normalizedCode = code.trim().toUpperCase();
  if (!normalizedCode) {
    return {
      valid: false,
      discount_amount: 0,
      coupon_id: null,
      message: 'Please enter a coupon code.',
    };
  }

  try {
    const rpcClient = supabaseClient as unknown as DynamicRpcClient;
    const { data, error } = await rpcClient.rpc('validate_coupon', {
      p_code: normalizedCode,
      p_subtotal: Math.max(0, subtotal),
      p_user_id: userId ?? null,
    });

    if (error) {
      return {
        valid: false,
        discount_amount: 0,
        coupon_id: null,
        code: normalizedCode,
        message:
          error.message ||
          'Coupon validation service is unavailable right now. Final check runs at checkout.',
      };
    }

    const row = Array.isArray(data)
      ? (data[0] as Record<string, unknown> | undefined)
      : (data as Record<string, unknown> | null);

    if (!row) {
      return {
        valid: false,
        discount_amount: 0,
        coupon_id: null,
        code: normalizedCode,
        message: 'Coupon code is not valid for this order.',
      };
    }

    const valid = Boolean(row.valid);
    const discountAmount = toFiniteNumber(row.discount_amount, 0);
    const couponId = typeof row.coupon_id === 'string' ? row.coupon_id : null;
    const discountType =
      typeof row.discount_type === 'string' ? row.discount_type : undefined;
    const message =
      typeof row.message === 'string' && row.message.trim().length > 0
        ? row.message
        : valid
          ? `Code ${normalizedCode} applied!`
          : 'This coupon cannot be applied to your current bag.';

    return {
      valid,
      discount_amount: discountAmount,
      coupon_id: couponId,
      code: normalizedCode,
      discount_type: discountType,
      message,
    };
  } catch {
    return {
      valid: false,
      discount_amount: 0,
      coupon_id: null,
      code: normalizedCode,
      message: 'Unable to validate coupon offline. Please try again when connected.',
    };
  }
}

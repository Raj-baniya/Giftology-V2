import { supabaseClient } from '@/services/supabaseClient';

const GUEST_WISHLIST_KEY = 'giftology_wishlist_guest';

function readGuestWishlist(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GUEST_WISHLIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed.filter(
          (item): item is string => typeof item === 'string' && item.trim().length > 0,
        ),
      ),
    );
  } catch {
    return [];
  }
}

function writeGuestWishlist(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GUEST_WISHLIST_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota / private-browsing errors cleanly
  }
}

/**
 * Fetches wishlisted product IDs from Supabase `wishlists` for signed-in users
 * or from `localStorage` (`giftology_wishlist_guest`) for guests.
 */
export async function fetchWishlistIds(userId: string | null): Promise<string[]> {
  if (!userId) {
    return readGuestWishlist();
  }

  try {
    const { data, error } = await supabaseClient
      .from('wishlists')
      .select('product_id')
      .eq('user_id', userId);

    if (error || !data) {
      return readGuestWishlist();
    }

    return Array.from(new Set(data.map((row) => row.product_id)));
  } catch {
    return readGuestWishlist();
  }
}

/**
 * Toggles a product in the user's wishlist (Supabase `wishlists` when signed in,
 * `giftology_wishlist_guest` in `localStorage` when browsing as a guest).
 */
export async function toggleWishlistItem(
  userId: string | null,
  productId: string,
): Promise<{ saved: boolean }> {
  if (!productId) {
    return { saved: false };
  }

  if (!userId) {
    const current = readGuestWishlist();
    const exists = current.includes(productId);
    const next = exists
      ? current.filter((id) => id !== productId)
      : [...current, productId];
    writeGuestWishlist(next);
    return { saved: !exists };
  }

  const { data: existing, error: lookupError } = await supabaseClient
    .from('wishlists')
    .select('id')
    .eq('user_id', userId)
    .eq('product_id', productId)
    .maybeSingle();

  if (lookupError) {
    throw new Error(lookupError.message || 'Could not update wishlist');
  }

  if (existing) {
    const { error: deleteError } = await supabaseClient
      .from('wishlists')
      .delete()
      .eq('id', existing.id);

    if (deleteError) {
      throw new Error(deleteError.message || 'Could not remove item from wishlist');
    }
    return { saved: false };
  }

  const { error: insertError } = await supabaseClient
    .from('wishlists')
    .insert({ user_id: userId, product_id: productId });

  if (insertError) {
    throw new Error(insertError.message || 'Could not save item to wishlist');
  }

  return { saved: true };
}

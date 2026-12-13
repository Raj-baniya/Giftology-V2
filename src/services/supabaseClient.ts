import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import { publicEnv } from '@/lib/env';

const supabaseUrl = publicEnv.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321';
const supabaseAnonKey = publicEnv.VITE_SUPABASE_ANON_KEY ?? 'public-anon-key-placeholder';

export const supabaseClient = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});

export function createGuestSupabaseClient(guestToken: string) {
  return createClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
    },
    global: {
      headers: {
        'x-guest-token': guestToken,
      },
    },
  });
}

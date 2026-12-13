import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

/**
 * Creates a server-side Supabase client authenticated with SUPABASE_SERVICE_ROLE_KEY.
 * Strictly for Edge Function / server use — never expose service_role to clients.
 */
export function createSupabaseAdmin(): SupabaseClient {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in Edge Function environment.',
    );
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Extracts and verifies the caller's authenticated Supabase user ID from the
 * Authorization Bearer token. Returns null for anonymous/guest requests.
 */
export async function resolveOptionalAuthUserId(
  req: Request,
  supabaseAdmin: SupabaseClient,
): Promise<string | null> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
    return null;
  }

  const jwt = authHeader.slice(7).trim();
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!jwt || (anonKey && jwt === anonKey)) {
    return null;
  }

  try {
    const { data, error } = await supabaseAdmin.auth.getUser(jwt);
    if (error || !data?.user?.id) {
      return null;
    }
    return data.user.id;
  } catch {
    return null;
  }
}

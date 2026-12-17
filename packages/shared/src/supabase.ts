import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

/** Browser client. Uses only the public (anon/publishable) key. Never put a service role key here. */
export function createSupabase(url: string | undefined, anonKey: string | undefined) {
  if (!url || !anonKey) {
    throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Copy .env.example to .env and fill it in.');
  }
  return createClient<Database>(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
}

export type AppSupabase = ReturnType<typeof createSupabase>;

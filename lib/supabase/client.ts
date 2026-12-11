import { createBrowserClient } from '@supabase/ssr';
import { supabaseEnv } from './env';

/** Browser client. Uses only the publishable key; RLS does the rest. */
export function createClient() {
  const { url, publishableKey } = supabaseEnv();
  return createBrowserClient(url, publishableKey);
}

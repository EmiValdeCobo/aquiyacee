import { createServerClient } from '@supabase/ssr';
import createIntlMiddleware from 'next-intl/middleware';
import type { NextRequest } from 'next/server';
import { routing } from './i18n/routing';

const handleI18n = createIntlMiddleware(routing);

/**
 * 1. next-intl resolves the locale (rewrite / redirect / NEXT_LOCALE cookie).
 * 2. Supabase refreshes the auth session on that same response so the
 *    refreshed cookies reach both the browser and Server Components.
 */
export async function proxy(request: NextRequest) {
  const response = handleI18n(request);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // Do not put code between createServerClient and getClaims():
  // getClaims() validates the JWT and triggers the refresh when needed.
  await supabase.auth.getClaims();

  return response;
}

export const config = {
  // Skip API, auth callback, Next internals and files with an extension.
  matcher: ['/((?!api|auth|trpc|_next|_vercel|.*\\..*).*)'],
};

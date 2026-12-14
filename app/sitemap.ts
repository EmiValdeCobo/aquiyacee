import type { MetadataRoute } from 'next';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { SITE_URL } from '@/lib/seo';
import type { Database } from '@/lib/database.types';
import { hasSupabaseEnv, supabaseEnv } from '@/lib/supabase/env';

const MAX_TOMBS = 1000;
const QUERY_TIMEOUT_MS = 5000;

const publicPages = [
  { path: '/', changeFrequency: 'daily', priority: 1 },
  { path: '/bury', changeFrequency: 'monthly', priority: 0.7 },
  { path: '/guidelines', changeFrequency: 'yearly', priority: 0.4 },
  { path: '/privacy', changeFrequency: 'yearly', priority: 0.3 },
  { path: '/terms', changeFrequency: 'yearly', priority: 0.3 },
] as const;

function localizedEntries(path: string, changeFrequency: 'daily' | 'weekly' | 'monthly' | 'yearly', priority: number, lastModified?: string): MetadataRoute.Sitemap {
    const enUrl = new URL(path, SITE_URL).toString();
    const esPath = path === '/' ? '/es' : `/es${path}`;
    const esUrl = new URL(esPath, SITE_URL).toString();
    const languages = { en: enUrl, es: esUrl, 'x-default': enUrl };

    return [
      { url: enUrl, changeFrequency, priority, alternates: { languages }, ...(lastModified && { lastModified }) },
      { url: esUrl, changeFrequency, priority, alternates: { languages }, ...(lastModified && { lastModified }) },
    ];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries = publicPages.flatMap(({ path, changeFrequency, priority }) =>
    localizedEntries(path, changeFrequency, priority),
  );

  if (!hasSupabaseEnv()) return entries;

  try {
    const { url, publishableKey } = supabaseEnv();
    const supabase = createSupabaseClient<Database>(url, publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: {
        fetch: (input, init) => {
          const timeout = AbortSignal.timeout(QUERY_TIMEOUT_MS);
          const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
          return fetch(input, { ...init, signal });
        },
      },
    });
    const { data, error } = await supabase
      .from('tombs')
      .select('slug, github_username, github_verified, created_at')
      .neq('moderation_status', 'hidden')
      .order('created_at', { ascending: false })
      .limit(MAX_TOMBS);
    if (error) return entries;
    const tombs = data ?? [];

    for (const tomb of tombs) {
      entries.push(...localizedEntries(`/t/${encodeURIComponent(tomb.slug)}`, 'weekly', 0.7, tomb.created_at));
    }

    const profiles = new Map<string, string>();
    for (const tomb of tombs) {
      if (tomb.github_verified && tomb.github_username) {
        profiles.set(tomb.github_username.toLowerCase(), tomb.github_username);
      }
    }
    for (const username of profiles.values()) {
      entries.push(...localizedEntries(`/u/${encodeURIComponent(username)}`, 'weekly', 0.5));
    }
  } catch {
    // Keep the stable public pages in the sitemap if Supabase is temporarily unavailable.
  }

  return entries;
}

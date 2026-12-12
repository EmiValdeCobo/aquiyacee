import type { Metadata } from 'next';

const FALLBACK_SITE_URL = 'https://aquiyace.vercel.app';

function getSiteUrl(): URL {
  try {
    const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    const url = new URL(configuredUrl || FALLBACK_SITE_URL);
    return new URL(url.origin);
  } catch {
    return new URL(FALLBACK_SITE_URL);
  }
}

export const SITE_URL = getSiteUrl();

export function localizedPath(locale: string, path: string): string {
  const normalizedPath = path === '/' ? '' : path.startsWith('/') ? path : `/${path}`;
  if (locale === 'es') return `/es${normalizedPath}`;
  return normalizedPath || '/';
}

export function localizedPageMetadata(
  locale: string,
  path: string,
  title?: string,
  description?: string,
): Metadata {
  const enPath = path === '/' ? '/' : path.startsWith('/') ? path : `/${path}`;
  const esPath = path === '/' ? '/es' : `/es${enPath}`;
  const canonicalPath = locale === 'es' ? esPath : enPath;
  const pageTitle = title ? `${title} | Aquí Yace` : 'Aquí Yace';
  const pageDescription = description ?? (locale === 'es'
    ? 'Un cementerio digital de apps, startups y proyectos personales abandonados. Recuerda cada idea, deja una vela o flor y ayuda a que encuentre otra temporada.'
    : 'A gentle digital graveyard for abandoned apps, startups, and side projects. Remember each idea, leave a candle or flower, and help one find a new season.');

  return {
    ...(title && { title }),
    description: pageDescription,
    alternates: {
      canonical: canonicalPath,
      languages: { en: enPath, es: esPath, 'x-default': enPath },
    },
    openGraph: {
      type: 'website',
      title: pageTitle,
      description: pageDescription,
      url: new URL(canonicalPath, SITE_URL).toString(),
      siteName: 'Aquí Yace',
      locale: locale === 'es' ? 'es_ES' : 'en_US',
      alternateLocale: locale === 'es' ? ['en_US'] : ['es_ES'],
    },
    twitter: {
      card: 'summary_large_image',
      title: pageTitle,
      description: pageDescription,
    },
  };
}

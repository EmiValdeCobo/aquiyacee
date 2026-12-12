import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { TombDetail } from '@/components/tomb/tomb-detail';
import { createClient } from '@/lib/supabase/server';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import {
  PUBLIC_COMMENT_COLUMNS,
  PUBLIC_TOMB_COLUMNS,
  readSimilarTombs,
} from '@/lib/supabase/queries';
import { localizedPageMetadata, localizedPath, SITE_URL } from '@/lib/seo';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/t/[slug]'>): Promise<Metadata> {
  const { locale, slug } = await params;
  const t = await getTranslations({ locale, namespace: 'Grave' });
  const path = `/t/${encodeURIComponent(slug)}`;
  if (!hasSupabaseEnv()) return localizedPageMetadata(locale, path, t('title'));

  const supabase = await createClient();
  const { data } = await supabase
    .from('tombs')
    .select('id, project_name, description')
    .eq('slug', slug)
    .maybeSingle();

  let imageUrl: string | undefined;
  if (data) {
    try {
      const { data: card, error } = await supabase.functions.invoke<{ url?: string }>('share-card', {
        body: { tomb_id: data.id, kind: 'og', locale: locale === 'es' ? 'es' : 'en' },
      });
      if (!error && typeof card?.url === 'string') imageUrl = card.url;
    } catch {
      // Keep the project page shareable even if image generation is temporarily unavailable.
    }
  }

  const image = imageUrl
    ? { url: imageUrl, width: 1200, height: 630, alt: data?.project_name ?? t('title') }
    : undefined;
  const title = data?.project_name ?? t('title');
  const description = data?.description ?? undefined;
  const canonicalPath = localizedPath(locale, path);
  const canonicalUrl = new URL(canonicalPath, SITE_URL).toString();
  return {
    title,
    description,
    alternates: localizedPageMetadata(locale, path, title, description).alternates,
    openGraph: {
      type: 'article',
      title: `${title} | Aquí Yace`,
      description,
      url: canonicalUrl,
      siteName: 'Aquí Yace',
      locale: locale === 'es' ? 'es_ES' : 'en_US',
      alternateLocale: locale === 'es' ? ['en_US'] : ['es_ES'],
      ...(image && { images: [image] }),
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} | Aquí Yace`,
      description,
      ...(image && { images: [image] }),
    },
  };
}

export default async function GravePage({ params, searchParams }: PageProps<'/[locale]/t/[slug]'>) {
  const { locale, slug } = await params;
  const query = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('Grave');
  const contentLocale = locale === 'es' ? 'es' : 'en';

  if (!hasSupabaseEnv()) {
    return (
      <>
        <header className="intro"><h1>{t('title')}</h1></header>
        <section className="panel"><p>{t('unavailable')}</p></section>
      </>
    );
  }

  const supabase = await createClient();
  const { data: tomb, error } = await supabase
    .from('tombs')
    .select(PUBLIC_TOMB_COLUMNS)
    .eq('slug', slug)
    .maybeSingle();

  if (error || !tomb) {
    return (
      <>
        <header className="intro"><h1>{t('title')}</h1></header>
        <section className="panel">
          <p>{error ? t('loadError') : t('notFound', { slug: slug.slice(0, 80) })}</p>
          <Link href="/" className="btn">{t('back')}</Link>
        </section>
      </>
    );
  }

  const [commentsResult, similarResult] = await Promise.all([
    supabase
      .from('comments')
      .select(PUBLIC_COMMENT_COLUMNS)
      .eq('tomb_id', tomb.id)
      .neq('moderation_status', 'hidden')
      .order('created_at', { ascending: false })
      .limit(50),
    readSimilarTombs(supabase, tomb.id).catch(() => null),
  ]);

  if (commentsResult.error) {
    return (
      <>
        <header className="intro"><h1>{t('title')}: {tomb.project_name}</h1></header>
        <section className="panel">
          <p>{t('loadError')}</p>
          <Link href="/" className="btn">{t('back')}</Link>
        </section>
      </>
    );
  }

  return (
    <>
      <header className="intro">
        <h1>{t('title')}: {tomb.project_name}</h1>
      </header>
      <TombDetail
        initialTomb={tomb}
        initialComments={commentsResult.data}
        similar={similarResult}
        locale={contentLocale}
        justCreated={query.created === '1'}
      />
    </>
  );
}

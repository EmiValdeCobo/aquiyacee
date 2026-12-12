import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { GraveyardFeed } from '@/components/tomb/graveyard-feed';
import { localizedPageMetadata } from '@/lib/seo';
import { createClient } from '@/lib/supabase/server';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import { PUBLIC_TOMB_COLUMNS, type PublicTomb } from '@/lib/supabase/queries';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  const { locale } = await params;
  return localizedPageMetadata(locale, '/');
}

export default async function GraveyardPage({ params }: PageProps<'/[locale]'>) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Graveyard');
  let tombs: PublicTomb[] = [];
  let loadError = false;
  const configured = hasSupabaseEnv();

  if (configured) {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('tombs')
      .select(PUBLIC_TOMB_COLUMNS)
      .neq('moderation_status', 'hidden')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(24);
    if (error) loadError = true;
    else tombs = data ?? [];
  }

  return (
    <>
      <header className="intro">
        <h1>{t('title')}</h1>
        <p>{t('lead')}</p>
      </header>
      <GraveyardFeed
        initialTombs={tombs}
        locale={locale === 'es' ? 'es' : 'en'}
        unavailable={!configured}
        initialError={loadError}
      />
    </>
  );
}

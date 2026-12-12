import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { TombCreateForm } from '@/components/tomb/tomb-create-form';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import { localizedPageMetadata } from '@/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[locale]/bury'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Bury' });
  return localizedPageMetadata(locale, '/bury', t('title'));
}

export default async function BuryPage({ params }: PageProps<'/[locale]/bury'>) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Bury');
  const contentLocale = locale === 'es' ? 'es' : 'en';

  return (
    <>
      <header className="intro">
        <h1>{t('title')}</h1>
        <p>{t('lead')}</p>
      </header>
      {hasSupabaseEnv()
        ? <TombCreateForm locale={contentLocale} />
        : <section className="panel"><p role="status">{t('unavailable')}</p></section>}
    </>
  );
}

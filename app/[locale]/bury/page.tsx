import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { use } from 'react';

export async function generateMetadata({ params }: PageProps<'/[locale]/bury'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Bury' });
  return { title: t('title') };
}

export default function BuryPage({ params }: PageProps<'/[locale]/bury'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations('Bury');

  return (
    <>
      <header className="intro">
        <h1>{t('title')}</h1>
        <p>{t('lead')}</p>
      </header>
      <section className="panel">
        <p>{t('soon')}</p>
      </section>
    </>
  );
}

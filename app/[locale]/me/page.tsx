import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { use } from 'react';

export async function generateMetadata({ params }: PageProps<'/[locale]/me'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Me' });
  return { title: t('title'), robots: { index: false } };
}

export default function MyGravesPage({ params }: PageProps<'/[locale]/me'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations('Me');

  // H5 adds the GitHub-gated list (authorized server-side with getClaims()).
  return (
    <>
      <header className="intro">
        <h1>{t('title')}</h1>
        <p>{t('lead')}</p>
      </header>
      <section className="panel">
        <p>{t('signedOut')}</p>
      </section>
    </>
  );
}

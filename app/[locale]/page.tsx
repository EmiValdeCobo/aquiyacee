import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { use } from 'react';
import { Link } from '@/i18n/navigation';

export default function GraveyardPage({ params }: PageProps<'/[locale]'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations('Graveyard');

  return (
    <>
      <header className="intro">
        <h1>{t('title')}</h1>
        <p>{t('lead')}</p>
      </header>
      <section className="empty" aria-live="polite">
        <p>{t('empty')}</p>
        <Link href="/bury" className="btn">
          {t('emptyAction')}
        </Link>
      </section>
    </>
  );
}

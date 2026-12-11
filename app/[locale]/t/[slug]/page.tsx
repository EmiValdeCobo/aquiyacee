import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/t/[slug]'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Grave' });
  return { title: t('title') };
}

export default async function GravePage({ params }: PageProps<'/[locale]/t/[slug]'>) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Grave');

  // Placeholder until H2/H3 wire the tombs table. Slug is rendered as text, never as HTML.
  return (
    <>
      <header className="intro">
        <h1>{t('title')}</h1>
      </header>
      <section className="panel">
        <p>{t('notFound', { slug: decodeURIComponent(slug).slice(0, 80) })}</p>
        <Link href="/" className="btn">
          {t('back')}
        </Link>
      </section>
    </>
  );
}

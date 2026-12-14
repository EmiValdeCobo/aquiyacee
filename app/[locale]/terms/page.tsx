import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PolicyPage, type PolicySection } from '@/components/ui/policy-page';
import { localizedPageMetadata } from '@/lib/seo';

const sections = {
  service: 1,
  content: 2,
  conduct: 1,
  thirdParty: 2,
  removal: 1,
  code: 1,
  warranty: 2,
  changes: 1,
} as const;

export async function generateMetadata({ params }: PageProps<'/[locale]/terms'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Terms' });
  return localizedPageMetadata(locale, '/terms', t('title'), t('description'));
}

export default async function TermsPage({ params }: PageProps<'/[locale]/terms'>) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Terms');
  const policySections: PolicySection[] = Object.entries(sections).map(([key, count]) => ({
    heading: t(`sections.${key}.title`),
    paragraphs: count === 2
      ? [t(`sections.${key}.p1`), t(`sections.${key}.p2`)]
      : [t(`sections.${key}.p1`)],
  }));

  return (
    <PolicyPage
      title={t('title')}
      intro={t('intro')}
      updated={t('updated')}
      sections={policySections}
      contactLabel={t('contactLinkLabel')}
      contactLink={{
        label: t('contactLink'),
        href: 'https://github.com/EmiValdeCobo/aquiyacee/issues',
      }}
    />
  );
}

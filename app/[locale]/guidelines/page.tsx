import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PolicyPage, type PolicySection } from '@/components/ui/policy-page';
import { localizedPageMetadata } from '@/lib/seo';

const sectionKeys = ['purpose', 'welcome', 'notAllowed', 'moderation', 'removal'] as const;

export async function generateMetadata({ params }: PageProps<'/[locale]/guidelines'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Guidelines' });
  return localizedPageMetadata(locale, '/guidelines', t('title'), t('description'));
}

export default async function GuidelinesPage({ params }: PageProps<'/[locale]/guidelines'>) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Guidelines');
  const sections: PolicySection[] = sectionKeys.map((key) => ({
    heading: t(`sections.${key}.title`),
    paragraphs: key === 'purpose' || key === 'removal'
      ? [t(`sections.${key}.p1`)]
      : [t(`sections.${key}.p1`), t(`sections.${key}.p2`)],
  }));

  return (
    <PolicyPage
      title={t('title')}
      intro={t('intro')}
      updated={t('updated')}
      sections={sections}
    />
  );
}

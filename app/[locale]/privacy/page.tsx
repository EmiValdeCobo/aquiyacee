import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PolicyPage, type PolicySection } from '@/components/ui/policy-page';
import { localizedPageMetadata } from '@/lib/seo';

const sectionKeys = ['public', 'accounts', 'processing', 'browser', 'retention', 'contact'] as const;

export async function generateMetadata({ params }: PageProps<'/[locale]/privacy'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Privacy' });
  return localizedPageMetadata(locale, '/privacy', t('title'), t('description'));
}

export default async function PrivacyPage({ params }: PageProps<'/[locale]/privacy'>) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Privacy');
  const sections: PolicySection[] = sectionKeys.map((key) => ({
    heading: t(`sections.${key}.title`),
    paragraphs: key === 'browser' || key === 'contact'
      ? [t(`sections.${key}.p1`)]
      : [t(`sections.${key}.p1`), t(`sections.${key}.p2`)],
  }));

  return (
    <PolicyPage
      title={t('title')}
      intro={t('intro')}
      updated={t('updated')}
      sections={sections}
      contactLabel={t('contactLinkLabel')}
      contactLink={{
        label: t('contactLink'),
        href: 'https://github.com/EmiValdeCobo/aquiyacee/issues',
      }}
      referencesLabel={t('references')}
      references={[
        { label: t('providers.github'), href: 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement' },
        { label: t('providers.supabase'), href: 'https://supabase.com/privacy' },
        { label: t('providers.vercel'), href: 'https://vercel.com/legal/privacy-notice' },
        { label: t('providers.cloudflare'), href: 'https://developers.cloudflare.com/turnstile/reference/turnstile-privacy-addendum/' },
        { label: t('providers.google'), href: 'https://policies.google.com/privacy' },
        { label: t('providers.gemini'), href: 'https://ai.google.dev/gemini-api/terms' },
      ]}
    />
  );
}

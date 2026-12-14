import type { Metadata, Viewport } from 'next';
import { IM_Fell_English, IM_Fell_English_SC, Instrument_Sans } from 'next/font/google';
import localFont from 'next/font/local';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { Link } from '@/i18n/navigation';
import { SiteHeader } from '@/components/ui/site-header';
import { SITE_URL } from '@/lib/seo';
import '../globals.css';

const fell = IM_Fell_English({
  weight: '400',
  style: ['normal', 'italic'],
  subsets: ['latin'],
  variable: '--font-fell',
  display: 'swap',
});
const fellSc = IM_Fell_English_SC({
  weight: '400',
  subsets: ['latin'],
  variable: '--font-fell-sc',
  display: 'swap',
});
const ui = Instrument_Sans({
  weight: ['400', '500', '600'],
  subsets: ['latin'],
  variable: '--font-ui',
  display: 'swap',
});
const pixel = localFont({
  src: '../../public/fonts/PixelifySans-Regular.ttf',
  weight: '400',
  variable: '--font-pixel',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#2f4a2a',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps<'/[locale]'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Metadata' });
  const isSpanish = locale === 'es';
  return {
    metadataBase: SITE_URL,
    title: { default: t('title'), template: `%s | ${t('title')}` },
    description: t('description'),
    applicationName: t('title'),
    keywords: isSpanish
      ? ['cementerio digital', 'proyectos abandonados', 'memorial de proyectos', 'proyectos personales', 'startups', 'apps indie']
      : ['digital graveyard', 'abandoned projects', 'project memorial', 'side projects', 'startups', 'indie apps'],
    authors: [{ name: t('title'), url: SITE_URL }],
    creator: t('title'),
    publisher: t('title'),
    robots: {
      index: true,
      follow: true,
      googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1, 'max-video-preview': -1 },
    },
    openGraph: {
      type: 'website',
      siteName: t('title'),
      title: t('title'),
      description: t('description'),
      locale: isSpanish ? 'es_ES' : 'en_US',
      alternateLocale: isSpanish ? ['en_US'] : ['es_ES'],
    },
    twitter: { card: 'summary_large_image', title: t('title'), description: t('description') },
    icons: { icon: '/favicon.ico', apple: '/apple-touch-icon.png' },
  };
}

export default async function LocaleLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Footer');

  return (
    <html lang={locale} className={`${fell.variable} ${fellSc.variable} ${ui.variable} ${pixel.variable}`}>
      <body>
        <NextIntlClientProvider>
          <SiteHeader />
          <main id="main">{children}</main>
          <footer className="footer">
            <p>{t('note')}</p>
            <nav className="footer-links" aria-label={t('policyNav')}>
              <Link href="/privacy">{t('privacy')}</Link>
              <Link href="/guidelines">{t('guidelines')}</Link>
              <Link href="/terms">{t('terms')}</Link>
            </nav>
          </footer>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

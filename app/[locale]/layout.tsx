import type { Metadata, Viewport } from 'next';
import { IM_Fell_English, IM_Fell_English_SC, Instrument_Sans } from 'next/font/google';
import localFont from 'next/font/local';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { Link } from '@/i18n/navigation';
import { SiteHeader } from '@/components/ui/site-header';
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
  return {
    title: { default: t('title'), template: `%s · ${t('title')}` },
    description: t('description'),
    alternates: { languages: { en: '/', es: '/es' } },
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
            </nav>
          </footer>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

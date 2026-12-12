import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { BrandLogo } from './brand-logo';
import { LocaleSwitcher } from './locale-switcher';

/** Server-rendered top bar. Only the locale switcher ships client JS. */
export async function SiteHeader() {
  const t = await getTranslations('Header');

  return (
    <>
      <a className="skip-link" href="#main">
        {t('skip')}
      </a>
      <header className="nav">
        <nav className="nav-inner" aria-label={t('nav')}>
          <Link href="/" className="logo" aria-label={t('home')}>
            <BrandLogo />
          </Link>
          <Link href="/me" className="nav-link optional">
            {t('mine')}
          </Link>
          <Link href="/garden" className="nav-link">
            {t('garden')}
          </Link>
          <LocaleSwitcher label={t('language')} />
          <Link href="/bury" className="btn btn-primary">
            <span className="nav-plus" aria-hidden="true">+</span>
            {t('bury')}
          </Link>
        </nav>
      </header>
    </>
  );
}

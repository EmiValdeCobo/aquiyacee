'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

/**
 * EN/ES toggle. next-intl's Link with `locale` sets the NEXT_LOCALE cookie
 * (configured in i18n/routing.ts), so the choice persists across visits.
 */
export function LocaleSwitcher({ label }: { label: string }) {
  const locale = useLocale();
  const t = useTranslations('Header');
  const pathname = usePathname();

  return (
    <div className="lang" role="group" aria-label={label}>
      {routing.locales.map((l) => (
        <Link
          key={l}
          href={pathname}
          locale={l}
          lang={l}
          hrefLang={l}
          aria-label={t(l === 'en' ? 'localeEnglish' : 'localeSpanish')}
          aria-current={l === locale ? 'true' : undefined}
        >
          {l.toUpperCase()}
        </Link>
      ))}
    </div>
  );
}

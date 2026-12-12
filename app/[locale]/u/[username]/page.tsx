import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { TombCard } from '@/components/tomb/tomb-card';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import { PUBLIC_TOMB_COLUMNS, type PublicTomb } from '@/lib/supabase/queries';
import { localizedPageMetadata } from '@/lib/seo';

const GITHUB_USERNAME_RE = /^(?=.{1,39}$)[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9]))*$/;

export async function generateMetadata({ params }: PageProps<'/[locale]/u/[username]'>): Promise<Metadata> {
  const { locale, username } = await params;
  const t = await getTranslations({ locale, namespace: 'Profile' });
  return localizedPageMetadata(locale, `/u/${encodeURIComponent(username)}`, t('title', { username }), t('lead'));
}

export default async function UserCemeteryPage({
  params,
}: PageProps<'/[locale]/u/[username]'>) {
  const { locale, username } = await params;
  setRequestLocale(locale);
  if (!GITHUB_USERNAME_RE.test(username)) notFound();

  const t = await getTranslations('Profile');
  const contentLocale = locale === 'es' ? 'es' : 'en';
  let tombs: PublicTomb[] = [];
  let loadError = false;

  if (hasSupabaseEnv()) {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('tombs')
      .select(PUBLIC_TOMB_COLUMNS)
      .ilike('github_username', username)
      .eq('github_verified', true)
      .neq('moderation_status', 'hidden')
      .order('created_at', { ascending: false });

    if (error) loadError = true;
    else tombs = data ?? [];
  } else {
    loadError = true;
  }

  if (!loadError && tombs.length === 0) notFound();

  return (
    <>
      <header className="intro">
        <h1>{t('title', { username })}</h1>
        {!loadError && <p>{t('lead')}</p>}
      </header>
      {loadError ? (
        <section className="panel" role="alert">
          <p>{t('loadError')}</p>
          <Link href="/" className="btn">{t('back')}</Link>
        </section>
      ) : (
        <section className="graveyard-shell" aria-label={t('list', { username })}>
          <div className="tomb-grid">
            {tombs.map((tomb) => (
              <TombCard key={tomb.id} tomb={tomb} locale={contentLocale} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

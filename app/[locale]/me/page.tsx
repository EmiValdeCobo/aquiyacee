import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { GitHubAccountSync, GitHubAuthButton, GitHubSignOutButton } from '@/components/ui/github-auth-button';
import { MyTombsList } from '@/components/tomb/my-tombs-list';
import { createClient, getClaims } from '@/lib/supabase/server';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import { PUBLIC_COMMENT_COLUMNS, type MyTomb, type PublicComment } from '@/lib/supabase/queries';
import { localizedPageMetadata } from '@/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[locale]/me'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Me' });
  return { ...localizedPageMetadata(locale, '/me', t('title')), robots: { index: false, follow: true } };
}

export default async function MyGravesPage({ params }: PageProps<'/[locale]/me'>) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <MyGravesContent locale={locale === 'es' ? 'es' : 'en'} />;
}

async function MyGravesContent({ locale }: { locale: 'en' | 'es' }) {
  const t = await getTranslations('Me');
  const unavailable = !hasSupabaseEnv();
  let loadError = false;
  let canRead = false;
  let tombs: MyTomb[] = [];
  let recentComments: PublicComment[] = [];

  if (!unavailable) {
    const claims = await getClaims();
    canRead = claims?.is_anonymous === false;
    if (canRead) {
      const supabase = await createClient();
      const { data, error } = await supabase.rpc('my_tombs');
      if (error) loadError = true;
      else {
        tombs = data ?? [];
        if (tombs.length > 0) {
          const { data: comments, error: commentsError } = await supabase
            .from('comments')
            .select(PUBLIC_COMMENT_COLUMNS)
            .in('tomb_id', tombs.map((tomb) => tomb.id))
            .neq('moderation_status', 'hidden')
            .order('created_at', { ascending: false })
            .limit(Math.min(tombs.length * 3, 60));
          if (commentsError) loadError = true;
          else recentComments = comments ?? [];
        }
      }
    }
  }

  return (
    <>
      <GitHubAccountSync />
      <header className="intro">
        <h1>{t('title')}</h1>
        <p>{t('lead')}</p>
      </header>
      {unavailable ? (
        <section className="panel"><p>{t('unavailable')}</p></section>
      ) : !canRead ? (
        <section className="panel">
          <p>{t('signedOut')}</p>
          <GitHubAuthButton />
        </section>
      ) : (
        <section className="panel">
          <GitHubSignOutButton />
          {loadError ? (
            <p>{t('loadError')}</p>
          ) : tombs.length === 0 ? (
            <>
              <p>{t('empty')}</p>
              <Link href="/bury" className="btn">{t('emptyAction')}</Link>
            </>
          ) : (
            <MyTombsList initialTombs={tombs} comments={recentComments} locale={locale} />
          )}
        </section>
      )}
    </>
  );
}

import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { GitHubAccountSync, GitHubAuthButton } from '@/components/ui/github-auth-button';
import { createClient, getClaims } from '@/lib/supabase/server';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import { PUBLIC_COMMENT_COLUMNS, type MyTomb, type PublicComment } from '@/lib/supabase/queries';

export async function generateMetadata({ params }: PageProps<'/[locale]/me'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Me' });
  return { title: t('title'), robots: { index: false } };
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

  const commentsByTomb = new Map<string, PublicComment[]>();
  for (const comment of recentComments) {
    const group = commentsByTomb.get(comment.tomb_id) ?? [];
    if (group.length < 2) group.push(comment);
    commentsByTomb.set(comment.tomb_id, group);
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
      ) : loadError ? (
        <section className="panel"><p>{t('loadError')}</p></section>
      ) : tombs.length === 0 ? (
        <section className="panel">
          <p>{t('empty')}</p>
          <Link href="/bury" className="btn">{t('emptyAction')}</Link>
        </section>
      ) : (
        <section className="panel">
          <ul className="my-tombs-list">
            {tombs.map((tomb) => (
              <li key={tomb.id}>
                <h2><Link href={`/t/${tomb.slug}`}>{tomb.project_name}</Link></h2>
                <p className="my-tomb-meta">
                  {new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(tomb.created_at))}
                  {' · '}{t('status')}: {t(`moderation.${tomb.moderation_status}`)}
                </p>
                <p className="my-tomb-meta">
                  {t('reactions', { candles: tomb.candle_count, flowers: tomb.flower_count })}
                  {' · '}{t('comments', { count: tomb.comment_count })}
                </p>
                {tomb.moderation_status === 'hidden' && <p>{t('hidden')}</p>}
                {(commentsByTomb.get(tomb.id) ?? []).map((comment) => (
                  <div className="comment-item" key={comment.id} lang={comment.locale}>
                    <p className="comment-meta">{comment.display_name || t('anonymous')}</p>
                    {comment.moderation_status === 'flagged' ? (
                      <details><summary>{t('flagged')}</summary><p className="comment-body">{comment.body}</p></details>
                    ) : (
                      <p className="comment-body">{comment.body}</p>
                    )}
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

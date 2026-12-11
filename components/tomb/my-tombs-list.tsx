'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import type { MyTomb, PublicComment } from '@/lib/supabase/queries';

type MyTombsListProps = {
  initialTombs: MyTomb[];
  comments: PublicComment[];
  locale: 'en' | 'es';
};

export function MyTombsList({ initialTombs, comments, locale }: MyTombsListProps) {
  const t = useTranslations('Me');
  const [tombs, setTombs] = useState(initialTombs);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  async function deleteTomb(tomb: MyTomb) {
    if (busyId || !window.confirm(t('deleteConfirm', { name: tomb.project_name }))) return;
    setBusyId(tomb.id);
    setFeedback(null);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.functions.invoke<{ deleted?: boolean }>(
        `tomb?id=${encodeURIComponent(tomb.id)}`,
        { method: 'DELETE' },
      );
      if (error || data?.deleted !== true) throw new Error('delete_failed');

      setTombs((current) => current.filter((item) => item.id !== tomb.id));
      setFeedback({ kind: 'success', text: t('deleted') });
    } catch {
      setFeedback({ kind: 'error', text: t('deleteFailed') });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      {feedback && (
        <p className="delete-feedback" role={feedback.kind === 'error' ? 'alert' : 'status'} aria-live="polite">
          {feedback.text}
        </p>
      )}
      {tombs.length === 0 ? (
        <div className="my-tombs-empty">
          <p>{t('empty')}</p>
          <Link href="/bury" className="btn">{t('emptyAction')}</Link>
        </div>
      ) : (
        <ul className="my-tombs-list">
          {tombs.map((tomb) => (
            <li key={tomb.id} aria-busy={busyId === tomb.id}>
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
              {comments.filter((comment) => comment.tomb_id === tomb.id).slice(0, 2).map((comment) => (
                <div className="comment-item" key={comment.id} lang={comment.locale}>
                  <p className="comment-meta">{comment.display_name || t('anonymous')}</p>
                  {comment.moderation_status === 'flagged' ? (
                    <details><summary>{t('flagged')}</summary><p className="comment-body">{comment.body}</p></details>
                  ) : (
                    <p className="comment-body">{comment.body}</p>
                  )}
                </div>
              ))}
              <div className="my-tomb-actions">
                <button
                  className="btn btn-danger"
                  type="button"
                  disabled={busyId !== null}
                  aria-label={t('deleteAccessible', { name: tomb.project_name })}
                  onClick={() => void deleteTomb(tomb)}
                >
                  {busyId === tomb.id ? t('deleting') : t('delete')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

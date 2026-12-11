'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Constants } from '@/lib/database.types';
import { createClient } from '@/lib/supabase/client';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import {
  PUBLIC_COMMENT_COLUMNS,
  PUBLIC_TOMB_COLUMNS,
  type PublicComment,
  type PublicTomb,
  type SimilarTombs,
} from '@/lib/supabase/queries';
import { TombCard } from './tomb-card';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type ReactionKind = (typeof Constants.public.Enums.reaction_kind)[number];

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          size: 'invisible';
          callback: (token: string) => void;
          'error-callback': () => void;
          'expired-callback': () => void;
        },
      ) => string;
      execute: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

type TombDetailProps = {
  initialTomb: PublicTomb;
  initialComments: PublicComment[];
  similar: SimilarTombs | null;
  locale: 'en' | 'es';
};

function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>('script[data-turnstile]');
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.dataset.turnstile = 'true';
      document.head.append(script);
    }
    script.addEventListener('load', () => window.turnstile ? resolve() : reject(), { once: true });
    script.addEventListener('error', () => reject(), { once: true });
  });
}

function requestCaptchaToken(container: HTMLElement, siteKey: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!window.turnstile) return reject(new Error('turnstile_unavailable'));
    const widget = window.turnstile.render(container, {
      sitekey: siteKey,
      size: 'invisible',
      callback: resolve,
      'error-callback': () => reject(new Error('turnstile_failed')),
      'expired-callback': () => reject(new Error('turnstile_expired')),
    });
    window.turnstile.execute(widget);
  });
}

export function TombDetail({ initialTomb, initialComments, similar, locale }: TombDetailProps) {
  const t = useTranslations('Grave');
  const interactions = useTranslations('Interactions');
  const tombText = useTranslations('Tomb');
  const [tomb, setTomb] = useState<PublicTomb | null>(initialTomb);
  const [comments, setComments] = useState(initialComments);
  const [busy, setBusy] = useState<ReactionKind | null>(null);
  const [message, setMessage] = useState('');
  const captchaContainer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hasSupabaseEnv()) return;
    const supabase = createClient();
    const pendingCommentIds = new Set<string>();
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;

    const refetchComments = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(async () => {
        refreshTimer = undefined;
        const ids = [...pendingCommentIds];
        pendingCommentIds.clear();
        if (ids.length === 0) return;
        const { data } = await supabase
          .from('comments')
          .select(PUBLIC_COMMENT_COLUMNS)
          .eq('tomb_id', initialTomb.id)
          .in('id', ids);
        setComments((current) => {
          const byId = new Map(current.map((comment) => [comment.id, comment]));
          for (const comment of data ?? []) byId.set(comment.id, comment);
          return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50);
        });
      }, 300);
    };
    const queueComment = (payload: { id?: unknown }) => {
      if (typeof payload.id === 'string' && UUID_RE.test(payload.id)) {
        pendingCommentIds.add(payload.id);
        refetchComments();
      }
    };
    const refreshTomb = async (payload: { id?: unknown }) => {
      if (payload.id !== initialTomb.id) return;
      const { data } = await supabase
        .from('tombs')
        .select(PUBLIC_TOMB_COLUMNS)
        .eq('id', initialTomb.id)
        .maybeSingle();
      setTomb(data);
    };
    const commentsChannel = supabase
      .channel(`tomb:${initialTomb.id}`, { config: { private: true } })
      .on('broadcast', { event: 'comment_created' }, ({ payload }) => queueComment(payload))
      .on('broadcast', { event: 'comment_updated' }, ({ payload }) => queueComment(payload))
      .on('broadcast', { event: 'comment_removed' }, ({ payload }) => {
        if (typeof payload.id === 'string' && UUID_RE.test(payload.id)) {
          pendingCommentIds.delete(payload.id);
          setComments((current) => current.filter((comment) => comment.id !== payload.id));
        }
      })
      .subscribe();
    const tombChannel = supabase
      .channel('graveyard', { config: { private: true } })
      .on('broadcast', { event: 'tomb_created' }, ({ payload }) => void refreshTomb(payload))
      .on('broadcast', { event: 'tomb_updated' }, ({ payload }) => void refreshTomb(payload))
      .on('broadcast', { event: 'tomb_removed' }, ({ payload }) => {
        if (payload.id === initialTomb.id) setTomb(null);
      })
      .subscribe();

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      void supabase.removeChannel(commentsChannel);
      void supabase.removeChannel(tombChannel);
    };
  }, [initialTomb.id]);

  async function react(kind: ReactionKind) {
    if (!hasSupabaseEnv() || busy) return;
    setBusy(kind);
    setMessage('');
    const supabase = createClient();

    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) {
        const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
        if (!siteKey || !captchaContainer.current) {
          setMessage(interactions('captchaUnavailable'));
          return;
        }
        await loadTurnstile();
        const captchaToken = await requestCaptchaToken(captchaContainer.current, siteKey);
        const { error } = await supabase.auth.signInAnonymously({ options: { captchaToken } });
        if (error) throw error;
      }

      const { data, error } = await supabase.rpc('react', {
        p_tomb_id: initialTomb.id,
        p_kind: kind,
      });
      if (error) {
        if (error.message.includes('rate_limited')) {
          setMessage(interactions('rateLimited'));
          return;
        }
        throw error;
      }
      const result = data?.[0];
      if (!result) throw new Error('empty_reaction_result');
      setTomb((current) => current ? {
        ...current,
        candle_count: result.candle_count,
        flower_count: result.flower_count,
      } : current);
      if (!result.inserted) {
        const noun = kind === 'candle' ? interactions('candleNoun') : interactions('flowerNoun');
        setMessage(interactions('alreadyReacted', { kind: noun }));
      }
    } catch {
      setMessage(interactions('reactionFailed'));
    } finally {
      setBusy(null);
    }
  }

  if (!tomb) {
    return (
      <section className="panel" role="status">
        <p>{t('removed')}</p>
        <Link className="btn" href="/">{t('back')}</Link>
      </section>
    );
  }

  return (
    <div className="tomb-detail">
      <TombCard tomb={tomb} locale={locale} />
      <section className="reaction-panel" aria-labelledby="reaction-heading">
        <h2 id="reaction-heading" className="sr-only">{interactions('heading')}</h2>
        <p aria-live="polite">
          {interactions('counts', { candles: tomb.candle_count, flowers: tomb.flower_count })}
        </p>
        <div className="reaction-buttons">
          <button className="btn" type="button" disabled={busy !== null} onClick={() => void react('candle')}>
            {busy === 'candle' ? interactions('working') : interactions('candle')}
          </button>
          <button className="btn" type="button" disabled={busy !== null} onClick={() => void react('flower')}>
            {busy === 'flower' ? interactions('working') : interactions('flower')}
          </button>
        </div>
        <p className="reaction-message" role="status">{message}</p>
        <div ref={captchaContainer} className="captcha-widget" aria-hidden="true" />
      </section>

      {similar && similar.similar_count > 0 && (
        <section className="tomb-similar">
          <h2>{t('similar', { count: similar.similar_count })}</h2>
          {similar.tombs.length > 0 && (
            <ul>
              {similar.tombs.map((item) => (
                <li key={item.slug}><Link href={`/t/${item.slug}`}>{item.project_name}</Link></li>
              ))}
            </ul>
          )}
          <p>{t('reviveIdea')}</p>
        </section>
      )}

      <section className="tomb-comments">
        <h2>{t('messages', { count: comments.length })}</h2>
        {comments.length === 0 ? (
          <p>{t('noMessages')}</p>
        ) : (
          <ul className="comment-list">
            {comments.map((comment) => (
              <li key={comment.id} className="comment-item" lang={comment.locale}>
                <p className="comment-meta">
                  {comment.display_name || t('anonymous')} ·{' '}
                  {new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(comment.created_at))}
                </p>
                {comment.moderation_status === 'flagged' ? (
                  <details>
                    <summary>{t('flagged')}</summary>
                    <p className="comment-body">{comment.body}</p>
                  </details>
                ) : (
                  <p className="comment-body">{comment.body}</p>
                )}
                {comment.encouragement && <p className="comment-meta">{tombText(`encouragement.${comment.encouragement}`)}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

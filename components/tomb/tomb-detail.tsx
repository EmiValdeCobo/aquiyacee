'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { GitHubAuthButton } from '@/components/ui/github-auth-button';
import { Constants } from '@/lib/database.types';
import { createClient } from '@/lib/supabase/client';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import { commentCreateSchema } from '@/supabase/functions/_shared/schemas.ts';
import { ShareTombButton } from './share-tomb-button';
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
type BusyAction = ReactionKind | 'comment' | null;
const COMMENT_FIELDS = ['display_name', 'body'] as const;
type CommentField = (typeof COMMENT_FIELDS)[number];
type CommentFieldErrors = Partial<Record<CommentField, string>>;

type TombDetailProps = {
  initialTomb: PublicTomb;
  initialComments: PublicComment[];
  similar: SimilarTombs | null;
  locale: 'en' | 'es';
  justCreated: boolean;
};

function isCommentField(value: string): value is CommentField {
  return COMMENT_FIELDS.some((field) => field === value);
}

function isResponse(value: unknown): value is Response {
  return typeof value === 'object' && value !== null && 'clone' in value && typeof value.clone === 'function';
}

async function readCommentFunctionError(error: unknown): Promise<{ code?: string; fields?: string[] }> {
  if (typeof error !== 'object' || error === null || !('context' in error)) return {};
  const context = error.context;
  if (!isResponse(context)) return {};

  try {
    const body: unknown = await context.clone().json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return {};
    const result = body as Record<string, unknown>;
    return {
      code: typeof result.code === 'string' ? result.code : undefined,
      fields: Array.isArray(result.fields)
        ? result.fields.filter((field): field is string => typeof field === 'string')
        : undefined,
    };
  } catch {
    return {};
  }
}

export function TombDetail({ initialTomb, initialComments, similar, locale, justCreated }: TombDetailProps) {
  const t = useTranslations('Grave');
  const interactions = useTranslations('Interactions');
  const commentsText = useTranslations('Comments');
  const tombText = useTranslations('Tomb');
  const [tomb, setTomb] = useState<PublicTomb | null>(initialTomb);
  const [comments, setComments] = useState(initialComments);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [message, setMessage] = useState('');
  const [commentMessage, setCommentMessage] = useState('');
  const [commentErrors, setCommentErrors] = useState<CommentFieldErrors>({});
  const [needsReactionAuth, setNeedsReactionAuth] = useState(false);
  const [needsCommentAuth, setNeedsCommentAuth] = useState(false);
  const [authNextPath, setAuthNextPath] = useState(`/t/${initialTomb.slug}`);
  const similarCount = tomb && similar
    ? Math.max(0, similar.similar_count + tomb.same_idea_count - initialTomb.same_idea_count)
    : 0;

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
      if (!sessionData.session || sessionData.session.user.is_anonymous) {
        setNeedsReactionAuth(true);
        setAuthNextPath(`${window.location.pathname}${window.location.search}`);
        setMessage(interactions('signInRequired'));
        return;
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
    } catch (error) {
      if (error instanceof Error && /auth_required|permanent_session_required/.test(error.message)) {
        setNeedsReactionAuth(true);
        setAuthNextPath(`${window.location.pathname}${window.location.search}`);
        setMessage(interactions('signInRequired'));
        return;
      }
      setMessage(interactions('reactionFailed'));
    } finally {
      setBusy(null);
    }
  }

  async function leaveComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hasSupabaseEnv() || busy) return;
    setBusy('comment');
    setCommentMessage('');
    setCommentErrors({});

    const form = event.currentTarget;
    const formData = new FormData(form);
    const parsed = commentCreateSchema.safeParse({
      tomb_id: initialTomb.id,
      display_name: formData.get('display_name'),
      body: formData.get('body'),
      encouragement: formData.get('encouragement'),
      locale,
    });
    if (!parsed.success) {
      const nextErrors: CommentFieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (typeof field === 'string' && isCommentField(field)) nextErrors[field] = commentsText('invalidField');
      }
      setCommentErrors(nextErrors);
      setCommentMessage(commentsText('validation'));
      setBusy(null);
      return;
    }

    const supabase = createClient();
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session || sessionData.session.user.is_anonymous) {
        setNeedsCommentAuth(true);
        setAuthNextPath(`${window.location.pathname}${window.location.search}`);
        setCommentMessage(commentsText('signInRequired'));
        return;
      }

      const { data, error } = await supabase.functions.invoke('comment', { body: parsed.data });
      if (error) {
        const result = await readCommentFunctionError(error);
        if (result.code === 'errors.validation') {
          const nextErrors: CommentFieldErrors = {};
          for (const field of result.fields ?? []) {
            if (isCommentField(field)) nextErrors[field] = commentsText('invalidField');
          }
          setCommentErrors(nextErrors);
          setCommentMessage(commentsText('validation'));
          return;
        }
        if (result.code === 'errors.rate_limited') {
          setCommentMessage(commentsText('rateLimited'));
          return;
        }
        if (result.code === 'errors.content_rejected') {
          setCommentMessage(commentsText('contentRejected'));
          return;
        }
        if (result.code === 'errors.too_many_links') {
          setCommentMessage(commentsText('tooManyLinks'));
          return;
        }
        if (result.code === 'errors.not_found') {
          setCommentMessage(commentsText('notFound'));
          return;
        }
        if (result.code === 'errors.unauthorized') {
          setNeedsCommentAuth(true);
          setAuthNextPath(`${window.location.pathname}${window.location.search}`);
          setCommentMessage(commentsText('signInRequired'));
          return;
        }
        throw error;
      }

      if (!data || typeof data !== 'object' || !('id' in data) || typeof data.id !== 'string') {
        throw new Error('invalid_comment_response');
      }
      const created = data as PublicComment;
      setComments((current) => [created, ...current.filter((comment) => comment.id !== created.id)]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 50));
      setCommentMessage(commentsText('success'));
      form.reset();
    } catch {
      setCommentMessage(commentsText('failed'));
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
      {justCreated && (
        <section className="created-notice" role="status">
          <div>
            <h2>{t('createdTitle')}</h2>
            <p>{t('createdNotice')}</p>
          </div>
          <GitHubAuthButton />
        </section>
      )}
      <TombCard tomb={tomb} locale={locale} variant="detail" />
      <ShareTombButton
        tombId={tomb.id}
        slug={tomb.slug}
        projectName={tomb.project_name}
        locale={locale}
      />
      <section className="reaction-panel" id="offerings" aria-labelledby="reaction-heading">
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
        {needsReactionAuth && <GitHubAuthButton nextPath={authNextPath} />}
      </section>

      {similar && similarCount > 0 && (
        <section className="tomb-similar">
          <h2>{t('similar', { count: similarCount })}</h2>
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
        <form className="comment-compose" onSubmit={(event) => void leaveComment(event)}>
          <h3>{commentsText('title')}</h3>
          <div className="form-fields">
            <div className="form-field form-field-wide">
              <label htmlFor="comment-display-name">{commentsText('displayName')}</label>
              <input
                id="comment-display-name"
                name="display_name"
                maxLength={40}
                autoComplete="nickname"
                placeholder={commentsText('displayNamePlaceholder')}
                aria-invalid={Boolean(commentErrors.display_name)}
                aria-describedby={commentErrors.display_name ? 'comment-display-name-error' : undefined}
              />
              {commentErrors.display_name && <p className="field-error" id="comment-display-name-error">{commentErrors.display_name}</p>}
            </div>
            <div className="form-field form-field-wide">
              <label htmlFor="comment-body">{commentsText('body')}</label>
              <textarea
                id="comment-body"
                name="body"
                rows={4}
                maxLength={500}
                required
                placeholder={commentsText('bodyPlaceholder')}
                aria-invalid={Boolean(commentErrors.body)}
                aria-describedby={commentErrors.body ? 'comment-body-error' : undefined}
              />
              {commentErrors.body && <p className="field-error" id="comment-body-error">{commentErrors.body}</p>}
            </div>
            <div className="form-field form-field-wide">
              <label htmlFor="comment-encouragement">{commentsText('encouragement')}</label>
              <select id="comment-encouragement" name="encouragement" defaultValue="">
                <option value="">{commentsText('noEncouragement')}</option>
                <option value="keep_going">{tombText('encouragement.keep_going')}</option>
                <option value="would_use">{tombText('encouragement.would_use')}</option>
                <option value="same_idea">{tombText('encouragement.same_idea')}</option>
              </select>
            </div>
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy !== null}>
            {busy === 'comment' ? commentsText('sending') : commentsText('submit')}
          </button>
          <p className="comment-message" role="status" aria-live="polite">{commentMessage}</p>
          {needsCommentAuth && <GitHubAuthButton nextPath={authNextPath} />}
        </form>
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

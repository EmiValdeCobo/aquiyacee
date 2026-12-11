'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import styles from './share-tomb-button.module.css';

type ShareTombButtonProps = {
  tombId: string;
  slug: string;
  projectName: string;
  locale: 'en' | 'es';
};

type ShareOptions = {
  downloadUrl: string;
  pageUrl: string;
};

type Feedback = {
  kind: 'status' | 'error';
  text: string;
};

type BusyAction = 'prepare' | 'share' | null;

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function postWithCanonicalLink(caption: string, pageUrl: string): string {
  const trimmedCaption = caption.trim();
  if (!trimmedCaption) return pageUrl;
  return trimmedCaption.includes(pageUrl) ? trimmedCaption : `${trimmedCaption}\n\n${pageUrl}`;
}

export function ShareTombButton({ tombId, slug, projectName, locale }: ShareTombButtonProps) {
  const t = useTranslations('Share');
  const captionId = useId();
  const [busy, setBusy] = useState<BusyAction>(null);
  const [options, setOptions] = useState<ShareOptions | null>(null);
  const [caption, setCaption] = useState('');
  const [preparedFile, setPreparedFile] = useState<File | null>(null);
  const [fileShareAvailable, setFileShareAvailable] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const downloadUrlRef = useRef<string | null>(null);

  useEffect(() => () => {
    if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
  }, []);

  function clearOptions() {
    if (downloadUrlRef.current) {
      URL.revokeObjectURL(downloadUrlRef.current);
      downloadUrlRef.current = null;
    }
    setOptions(null);
  }

  async function prepareImage() {
    if (busy) return;
    setBusy('prepare');
    setFeedback(null);

    try {
      if (!hasSupabaseEnv()) throw new Error('supabase_unavailable');

      const supabase = createClient();
      const { data, error } = await supabase.functions.invoke<{ url?: unknown }>('share-card', {
        body: { tomb_id: tombId, kind: 'story', locale },
      });
      if (error || typeof data?.url !== 'string') throw new Error('share_card_unavailable');

      const cardUrl = new URL(data.url);
      if (cardUrl.protocol !== 'https:' && cardUrl.protocol !== 'http:') {
        throw new Error('invalid_share_card_url');
      }

      const response = await fetch(cardUrl, { cache: 'force-cache' });
      if (!response.ok) throw new Error('share_image_unavailable');
      const blob = await response.blob();
      const file = typeof File === 'function'
        ? new File([blob], `aquiyace-${slug}-story.png`, { type: 'image/png' })
        : null;
      const pageUrl = new URL(locale === 'es' ? `/es/t/${slug}` : `/t/${slug}`, window.location.origin).toString();
      let supportsFileShare = false;
      if (file && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
        try {
          supportsFileShare = navigator.canShare({ files: [file] });
        } catch {
          // A browser without file sharing can still download the image and copy its link.
        }
      }

      clearOptions();
      const downloadUrl = URL.createObjectURL(blob);
      downloadUrlRef.current = downloadUrl;
      setPreparedFile(file);
      setFileShareAvailable(supportsFileShare);
      setOptions({ downloadUrl, pageUrl });
      setCaption(t('captionTemplate', { name: projectName, url: pageUrl }));
      setFeedback({ kind: 'status', text: t(supportsFileShare ? 'ready' : 'fallbackReady') });
    } catch {
      setFeedback({ kind: 'error', text: t('failed') });
    } finally {
      setBusy(null);
    }
  }

  function sharePreparedImage() {
    if (busy || !preparedFile || !fileShareAvailable || typeof navigator.share !== 'function') return;
    setBusy('share');
    setFeedback(null);

    const pageUrl = options?.pageUrl ??
      new URL(locale === 'es' ? `/es/t/${slug}` : `/t/${slug}`, window.location.origin).toString();
    const postText = postWithCanonicalLink(caption, pageUrl);
    try {
      // Call share synchronously in this click handler while transient user activation is available.
      const sharePromise = navigator.share({ files: [preparedFile], title: projectName, text: postText });
      void sharePromise
        .then(() => setFeedback({ kind: 'status', text: t('shared') }))
        .catch((error: unknown) => {
          if (!isAbortError(error)) setFeedback({ kind: 'error', text: t('shareFailed') });
        })
        .finally(() => setBusy(null));
    } catch (error) {
      if (!isAbortError(error)) setFeedback({ kind: 'error', text: t('shareFailed') });
      setBusy(null);
    }
  }

  async function copyLink() {
    if (!options) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard_unavailable');
      await navigator.clipboard.writeText(options.pageUrl);
      setFeedback({ kind: 'status', text: t('copied') });
    } catch {
      setFeedback({ kind: 'error', text: t('copyFailed') });
    }
  }

  async function copyPost() {
    if (!options) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard_unavailable');
      await navigator.clipboard.writeText(postWithCanonicalLink(caption, options.pageUrl));
      setFeedback({ kind: 'status', text: t('postCopied') });
    } catch {
      setFeedback({ kind: 'error', text: t('postCopyFailed') });
    }
  }

  return (
    <div className="share-tomb">
      {!options && (
        <button
          className="btn share-tomb-trigger"
          type="button"
          onClick={() => void prepareImage()}
          disabled={busy !== null}
          aria-busy={busy === 'prepare'}
        >
          {busy === 'prepare' ? t('working') : t('button')}
        </button>
      )}
      {options && (
        <>
          <div className={styles.captionEditor}>
            <label htmlFor={captionId}>{t('captionLabel')}</label>
            <textarea
              id={captionId}
              value={caption}
              rows={4}
              onChange={(event) => setCaption(event.currentTarget.value)}
            />
          </div>
          {fileShareAvailable && (
            <button
              className="btn share-tomb-trigger"
              type="button"
              onClick={sharePreparedImage}
              disabled={busy !== null}
              aria-label={t('shareAccessible', { name: projectName })}
              aria-busy={busy === 'share'}
            >
              {busy === 'share' ? t('sharing') : t('shareImage')}
            </button>
          )}
          <div className="share-tomb-options" role="group" aria-label={t('optionsLabel')}>
            <button className="btn" type="button" onClick={() => void copyPost()}>
              {t('copyPost')}
            </button>
            <a className="btn" href={options.downloadUrl} download={`aquiyace-${slug}-story.png`}>
              {t('download')}
            </a>
            <button className="btn" type="button" onClick={() => void copyLink()}>
              {t('copyLink')}
            </button>
            <a className="share-tomb-url" href={options.pageUrl}>{options.pageUrl}</a>
          </div>
        </>
      )}
      {feedback && (
        <p className="share-tomb-feedback" role={feedback.kind === 'error' ? 'alert' : 'status'} aria-live="polite">
          {feedback.text}
        </p>
      )}
    </div>
  );
}

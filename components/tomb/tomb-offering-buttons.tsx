'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { PublicTomb } from '@/lib/supabase/queries';
import { GitHubAuthButton } from '@/components/ui/github-auth-button';
import { createClient } from '@/lib/supabase/client';
import { hasSupabaseEnv } from '@/lib/supabase/env';

type Kind = 'candle' | 'flower';

function OfferingIcon({ kind }: { kind: Kind }) {
  if (kind === 'candle') {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <path d="M10 1.5c-1.8 2.7-3 4.2-3 6.2a3 3 0 0 0 6 0c0-2-1.2-3.5-3-6.2Z" className="offering-flame" />
        <path d="M6.5 8.5h7v9h-7zM8 18h4" className="offering-wax" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M10 18v-8m0 5-4-2m4 0 4-3" className="offering-stem" />
      <circle cx="10" cy="6" r="2.5" className="offering-petal" />
      <circle cx="6.7" cy="8.2" r="2.4" className="offering-petal" />
      <circle cx="13.3" cy="8.2" r="2.4" className="offering-petal" />
      <circle cx="10" cy="10" r="2.4" className="offering-petal" />
      <circle cx="10" cy="8.3" r="1.3" className="offering-center" />
    </svg>
  );
}

export function TombOfferingButtons({ tomb }: { tomb: PublicTomb }) {
  const locale = useLocale();
  const t = useTranslations('Interactions');
  const [serverCounts, setServerCounts] = useState<{
    baseCandle: number;
    baseFlower: number;
    candle: number;
    flower: number;
  } | null>(null);
  const [busy, setBusy] = useState<Kind | null>(null);
  const [lit, setLit] = useState<Kind | null>(null);
  const [message, setMessage] = useState('');
  const [needsAuth, setNeedsAuth] = useState(false);
  const [authNextPath, setAuthNextPath] = useState('/me');

  const counts = serverCounts &&
    serverCounts.baseCandle === tomb.candle_count &&
    serverCounts.baseFlower === tomb.flower_count
    ? serverCounts
    : { candle: tomb.candle_count, flower: tomb.flower_count };

  async function react(kind: Kind) {
    if (busy) return;
    setBusy(kind);
    setMessage('');

    try {
      if (!hasSupabaseEnv()) {
        setMessage(t('captchaUnavailable'));
        return;
      }

      const supabase = createClient();
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session || sessionData.session.user.is_anonymous) {
        setNeedsAuth(true);
        setAuthNextPath(`${window.location.pathname}${window.location.search}`);
        setMessage(t('signInRequired'));
        return;
      }

      const { data, error } = await supabase.rpc('react', {
        p_tomb_id: tomb.id,
        p_kind: kind,
      });
      if (error) {
        if (error.message.includes('rate_limited')) {
          setMessage(t('rateLimited'));
          return;
        }
        throw error;
      }
      const result = data?.[0];
      if (!result) throw new Error('empty_reaction_result');
      setServerCounts({
        baseCandle: tomb.candle_count,
        baseFlower: tomb.flower_count,
        candle: result.candle_count,
        flower: result.flower_count,
      });
      if (result.inserted) setLit(kind);
      else setMessage(t('alreadyReacted', { kind: t(kind === 'candle' ? 'candleNoun' : 'flowerNoun') }));
    } catch (error) {
      if (error instanceof Error && /auth_required|permanent_session_required/.test(error.message)) {
        setNeedsAuth(true);
        setAuthNextPath(`${window.location.pathname}${window.location.search}`);
        setMessage(t('signInRequired'));
        return;
      }
      setMessage(t('reactionFailed'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="tomb-offerings-wrap">
      <div className="tomb-offerings" role="group" aria-label={t('heading')}>
        {(['candle', 'flower'] as const).map((kind) => (
          <button
            key={kind}
            className={`offering-button offering-button-${kind}${lit === kind ? ' is-lit' : ''}`}
            type="button"
            disabled={busy !== null}
            aria-pressed={lit === kind}
            aria-label={t(`${kind}Accessible`, { name: tomb.project_name, count: counts[kind] })}
            onClick={() => void react(kind)}
          >
            <OfferingIcon kind={kind} />
            <span className="offering-count">{counts[kind].toLocaleString(locale)}</span>
          </button>
        ))}
      </div>
      <p className="offering-message" role="status" aria-live="polite">{message}</p>
      {needsAuth && <GitHubAuthButton nextPath={authNextPath} />}
    </div>
  );
}

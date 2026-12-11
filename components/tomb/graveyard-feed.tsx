'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { TombCard } from './tomb-card';
import { createClient } from '@/lib/supabase/client';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import { PUBLIC_TOMB_COLUMNS, type PublicTomb } from '@/lib/supabase/queries';

const MAX_TOMBS = 24;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type GraveyardFeedProps = {
  initialTombs: PublicTomb[];
  locale: 'en' | 'es';
  unavailable?: boolean;
  initialError?: boolean;
};

export function GraveyardFeed({
  initialTombs,
  locale,
  unavailable = false,
  initialError = false,
}: GraveyardFeedProps) {
  const t = useTranslations('Graveyard');
  const [tombs, setTombs] = useState(initialTombs);
  const [loadError, setLoadError] = useState(initialError);

  useEffect(() => {
    if (!hasSupabaseEnv()) return;

    const supabase = createClient();
    const queuedIds = new Set<string>();
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const refreshQueued = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(async () => {
        refreshTimer = undefined;
        const ids = [...queuedIds];
        queuedIds.clear();
        if (ids.length === 0) return;
        const { data, error } = await supabase
          .from('tombs')
          .select(PUBLIC_TOMB_COLUMNS)
          .in('id', ids);
        if (error) {
          setLoadError(true);
          return;
        }
        setLoadError(false);
        setTombs((current) => {
          const byId = new Map(current.map((tomb) => [tomb.id, tomb]));
          for (const tomb of data ?? []) byId.set(tomb.id, tomb);
          return [...byId.values()]
            .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
            .slice(0, MAX_TOMBS);
        });
      }, 300);
    };
    const receive = (payload: { id?: unknown }) => {
      if (typeof payload.id === 'string' && UUID_RE.test(payload.id)) {
        queuedIds.add(payload.id);
        refreshQueued();
      }
    };

    const channel = supabase
      .channel('graveyard', { config: { private: true } })
      .on('broadcast', { event: 'tomb_created' }, ({ payload }) => receive(payload))
      .on('broadcast', { event: 'tomb_updated' }, ({ payload }) => receive(payload))
      .on('broadcast', { event: 'tomb_removed' }, ({ payload }) => {
        if (typeof payload.id === 'string' && UUID_RE.test(payload.id)) {
          queuedIds.delete(payload.id);
          setTombs((current) => current.filter((tomb) => tomb.id !== payload.id));
        }
      })
      .subscribe();

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, []);

  if (unavailable) {
    return <p className="empty" role="status">{t('unavailable')}</p>;
  }
  if (loadError) {
    return <p className="empty" role="status">{t('loadError')}</p>;
  }
  if (tombs.length === 0) {
    return (
      <section className="empty" aria-live="polite">
        <p>{t('empty')}</p>
        <Link className="btn" href="/bury">
          {t('emptyAction')}
        </Link>
      </section>
    );
  }

  return (
    <section className="tomb-grid" aria-label={t('list')} aria-live="polite">
      {tombs.map((tomb) => <TombCard key={tomb.id} tomb={tomb} locale={locale} />)}
    </section>
  );
}

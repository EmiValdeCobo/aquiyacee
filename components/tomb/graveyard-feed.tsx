'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Constants } from '@/lib/database.types';
import { TOMB_DESIGNS } from '@/lib/tomb-designs';
import { TombCard } from './tomb-card';
import { createClient } from '@/lib/supabase/client';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import { PUBLIC_TOMB_COLUMNS, type PublicTomb } from '@/lib/supabase/queries';

const MAX_TOMBS = 24;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type View = 'grid' | 'compact' | 'list';
type Sort = 'candles' | 'flowers' | 'recent' | 'oldest';
const VIEWS: View[] = ['grid', 'compact', 'list'];
const SORTS: Sort[] = ['candles', 'flowers', 'recent', 'oldest'];
const VIEW_STORAGE_KEY = 'aquiyace-graveyard-view';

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
  const tombText = useTranslations('Tomb');
  const [tombs, setTombs] = useState(initialTombs);
  const [loadError, setLoadError] = useState(initialError);
  const [query, setQuery] = useState('');
  const [cause, setCause] = useState('');
  const [design, setDesign] = useState('');
  const [year, setYear] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [sort, setSort] = useState<Sort>('candles');
  const [view, setView] = useState<View>('grid');
  const [viewReady, setViewReady] = useState(false);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const saved = window.localStorage.getItem(VIEW_STORAGE_KEY);
        if (saved && VIEWS.includes(saved as View)) setView(saved as View);
      } catch {
        // Keep the default view if storage is unavailable.
      }
      setViewReady(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!viewReady) return;
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, view);
    } catch {
      // The view remains usable for this visit.
    }
  }, [view, viewReady]);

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

  const years = useMemo(
    () => [...new Set(tombs.map((tomb) => new Date(tomb.created_at).getFullYear()))]
      .sort((a, b) => b - a),
    [tombs],
  );
  const filteredTombs = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase(locale);
    const filtered = tombs.filter((tomb) => {
      const matchesQuery = !normalizedQuery ||
        tomb.project_name.toLocaleLowerCase(locale).includes(normalizedQuery) ||
        tomb.github_username.toLocaleLowerCase(locale).includes(normalizedQuery);
      const matchesCause = !cause || tomb.death_cause === cause;
      const matchesDesign = !design || tomb.design === design;
      const matchesYear = !year || String(new Date(tomb.created_at).getFullYear()) === year;
      return matchesQuery && matchesCause && matchesDesign && matchesYear;
    });

    return filtered.sort((a, b) => {
      if (sort === 'candles') return b.candle_count - a.candle_count || b.created_at.localeCompare(a.created_at);
      if (sort === 'flowers') return b.flower_count - a.flower_count || b.created_at.localeCompare(a.created_at);
      if (sort === 'oldest') return a.created_at.localeCompare(b.created_at);
      return b.created_at.localeCompare(a.created_at);
    });
  }, [cause, design, locale, query, sort, tombs, year]);
  const activeFilterCount = Number(Boolean(cause)) + Number(Boolean(design)) + Number(Boolean(year));

  function clearFilters() {
    setCause('');
    setDesign('');
    setYear('');
  }

  useEffect(() => {
    if (!filterOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFilterOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [filterOpen]);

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
    <section className="graveyard-shell" aria-label={t('list')}>
      <div className="graveyard-controls">
        <label className="graveyard-search">
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg>
          <span className="sr-only">{t('searchLabel')}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={t('searchPlaceholder')}
          />
        </label>
        <button
          className="btn filter-toggle"
          type="button"
          aria-expanded={filterOpen}
          aria-controls="graveyard-filters"
          onClick={() => setFilterOpen((open) => !open)}
        >
          {t('filters')}
          {activeFilterCount > 0 && <span className="filter-count">{activeFilterCount}</span>}
        </button>
        <label className="sort-control">
          <span className="sr-only">{t('sortLabel')}</span>
          <select value={sort} onChange={(event) => setSort(event.currentTarget.value as Sort)}>
            {SORTS.map((option) => <option key={option} value={option}>{t(`sort.${option}`)}</option>)}
          </select>
        </label>
        <div className="view-toggle" role="group" aria-label={t('viewLabel')}>
          {VIEWS.map((option) => (
            <button
              key={option}
              className="view-button"
              type="button"
              aria-label={t(`view.${option}`)}
              aria-pressed={view === option}
              onClick={() => setView(option)}
            >
              {option === 'grid' && <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="2" width="6" height="6" rx="1" /><rect x="12" y="2" width="6" height="6" rx="1" /><rect x="2" y="12" width="6" height="6" rx="1" /><rect x="12" y="12" width="6" height="6" rx="1" /></svg>}
              {option === 'compact' && <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 3h3v3H2zm6 0h3v3H8zm6 0h3v3h-3zM2 9h3v3H2zm6 0h3v3H8zm6 0h3v3h-3zM2 15h3v3H2zm6 0h3v3H8zm6 0h3v3h-3z" /></svg>}
              {option === 'list' && <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 4h2v2H2zm5 0h11M2 9h2v2H2zm5 0h11M2 14h2v2H2zm5 0h11" /></svg>}
            </button>
          ))}
        </div>
      </div>

      <div id="graveyard-filters" className="graveyard-filter-drawer" hidden={!filterOpen}>
        <div className="graveyard-filter-fields">
          <label>
            <span>{t('filterCause')}</span>
            <select value={cause} onChange={(event) => setCause(event.currentTarget.value)}>
              <option value="">{t('allCauses')}</option>
              {Constants.public.Enums.death_cause.map((option) => (
                <option key={option} value={option}>{tombText(`deathCause.${option}`)}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{t('filterDesign')}</span>
            <select value={design} onChange={(event) => setDesign(event.currentTarget.value)}>
              <option value="">{t('allDesigns')}</option>
              {TOMB_DESIGNS.map((option) => (
                <option key={option} value={option}>{tombText(`design.${option}`)}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{t('filterYear')}</span>
            <select value={year} onChange={(event) => setYear(event.currentTarget.value)}>
              <option value="">{t('allYears')}</option>
              {years.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
        </div>
        <div className="graveyard-filter-footer">
          <div className="active-filter-tags">
            {cause && <button className="filter-tag" type="button" onClick={() => setCause('')}>{tombText(`deathCause.${cause}`)} <span aria-hidden="true">×</span></button>}
            {design && <button className="filter-tag" type="button" onClick={() => setDesign('')}>{tombText(`design.${design}`)} <span aria-hidden="true">×</span></button>}
            {year && <button className="filter-tag" type="button" onClick={() => setYear('')}>{year} <span aria-hidden="true">×</span></button>}
          </div>
          <button className="btn btn-primary filter-apply" type="button" onClick={() => setFilterOpen(false)}>
            {t('showGraves', { count: filteredTombs.length })}
          </button>
        </div>
      </div>

      <p className="graveyard-result-count" aria-live="polite">
        {t('resultCount', { visible: filteredTombs.length, total: tombs.length })}
      </p>

      {filteredTombs.length > 0 ? (
        <div className="tomb-grid" data-view={view} aria-live="polite">
          {filteredTombs.map((tomb) => <TombCard key={tomb.id} tomb={tomb} locale={locale} />)}
        </div>
      ) : (
        <section className="graveyard-no-results" aria-live="polite">
          <p>{t('noResults')}</p>
          <button className="btn" type="button" onClick={() => { clearFilters(); setQuery(''); }}>{t('clearFilters')}</button>
        </section>
      )}
    </section>
  );
}

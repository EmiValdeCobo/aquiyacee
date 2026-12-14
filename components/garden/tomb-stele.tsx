'use client';

import { useEffect, useRef, type CSSProperties } from 'react';
import { useLocale } from 'next-intl';
import type { GardenTomb } from './types';
import styles from './tomb-stele.module.css';

/** Silhouettes. Religious designs (cross/celtic) map to a plain arch: no crosses in the UI. */
const SHAPE: Record<GardenTomb['design'], string> = {
  classic: 'round',
  arch: 'round',
  cross: 'round',
  celtic: 'round',
  slab: 'slab',
  pixel: 'pixel',
  obelisk: 'obelisk',
  gothic: 'gothic',
  old: 'old',
};

/** Layers stacked along Z to give the silhouette real thickness. */
const DEPTH_LAYERS = 10;

export function TombStele({ tomb }: { tomb: GardenTomb }) {
  const locale = useLocale();
  const tiltRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = tiltRef.current;
    if (!node) return;
    const fine = window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)');
    if (!fine.matches) return;
    let frame = 0;
    const onMove = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const x = event.clientX / window.innerWidth - 0.5;
        const y = event.clientY / window.innerHeight - 0.5;
        node.style.setProperty('--tilt-y', `${(x * 14).toFixed(2)}deg`);
        node.style.setProperty('--tilt-x', `${(-y * 6).toFixed(2)}deg`);
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
    };
  }, []);

  const since = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric' }).format(new Date(tomb.created_at));
  const vars = {
    '--stone': `var(--palette-${tomb.palette}-stone)`,
    '--edge': `var(--palette-${tomb.palette}-edge)`,
    '--engrave': `var(--palette-${tomb.palette}-engrave)`,
  } as CSSProperties;

  return (
    <div className={styles.stage} aria-hidden="true" data-shape={SHAPE[tomb.design] ?? 'round'} style={vars}>
      <div className={styles.shadow} />
      <div className={styles.rise}>
        <div ref={tiltRef} className={styles.tilt}>
          {Array.from({ length: DEPTH_LAYERS }, (_, index) => (
            <div
              key={index}
              className={styles.layer}
              style={{ '--z': `${-index * 2.6}px`, '--shade': index / DEPTH_LAYERS } as CSSProperties}
            />
          ))}
          <div className={styles.face}>
            <span className={styles.ornament}>✦</span>
            <p className={styles.name}>{tomb.project_name}</p>
            <span className={styles.rule} />
            {tomb.description && <p className={styles.epitaph}>{tomb.description}</p>}
            <p className={styles.date}>{since}</p>
            <p className={styles.counts}>
              <span><Candle /> {tomb.candle_count}</span>
              <span><Flower /> {tomb.flower_count}</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function Candle() {
  return (
    <svg viewBox="0 0 12 16" width="10" height="13" fill="currentColor">
      <path d="M6 1c1.6 2 2 3.3 0 5-2-1.7-1.6-3 0-5Z" />
      <rect x="3.5" y="7" width="5" height="8" rx="1" />
    </svg>
  );
}

function Flower() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
      <circle cx="8" cy="4" r="2.6" /><circle cx="12" cy="8" r="2.6" /><circle cx="8" cy="12" r="2.6" />
      <circle cx="4" cy="8" r="2.6" /><circle cx="8" cy="8" r="2" opacity=".55" />
    </svg>
  );
}

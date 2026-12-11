import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { PublicTomb } from '@/lib/supabase/queries';
import { Tombstone } from './tombstone';
import { TombOfferingButtons } from './tomb-offering-buttons';

type TombCardProps = {
  tomb: PublicTomb;
  locale: 'en' | 'es';
  variant?: 'grid' | 'detail';
};

export function TombCard({ tomb, locale, variant = 'grid' }: TombCardProps) {
  const t = useTranslations('Tomb');
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
    new Date(tomb.created_at),
  );

  if (variant === 'grid') {
    return (
      <article className={`tomb-card tomb-card-grid tomb-${tomb.design} palette-${tomb.palette}`} lang={tomb.locale}>
        <h2 className="tomb-card-title sr-only">
          <Link href={`/t/${tomb.slug}`}>{tomb.project_name}</Link>
        </h2>
        <Link className="tomb-card-stone-link" href={`/t/${tomb.slug}`} aria-label={t('visit', { name: tomb.project_name })}>
          <Tombstone
            name={tomb.project_name}
            design={tomb.design}
            palette={tomb.palette}
            createdAt={tomb.created_at}
            candleCount={tomb.candle_count}
            flowerCount={tomb.flower_count}
          />
        </Link>
        <time className="sr-only" dateTime={tomb.created_at}>{date}</time>
        <div className="tomb-list-meta">
          <span>{date}</span>
          <span>{t('cause')}: {t(`deathCause.${tomb.death_cause}`)}</span>
          {tomb.memorable && <span className="tomb-list-epitaph">“{tomb.memorable}”</span>}
        </div>
        <p className="tomb-byline">
          {t('killedBy')}{' '}
          {tomb.github_verified ? (
            <Link className="tomb-username" href={`/u/${encodeURIComponent(tomb.github_username)}`}>
              @{tomb.github_username}
            </Link>
          ) : (
            <span className="tomb-username">@{tomb.github_username}</span>
          )}
          {tomb.github_verified && <span className="verified-mark">{t('verified')}</span>}
        </p>
        <TombOfferingButtons tomb={tomb} />
      </article>
    );
  }

  return (
    <article className={`tomb-card tomb-card-detail tomb-${tomb.design} palette-${tomb.palette}`} lang={tomb.locale}>
      <div className="tomb-card-stone">
        <Tombstone
          name={tomb.project_name}
          design={tomb.design}
          palette={tomb.palette}
          createdAt={tomb.created_at}
          candleCount={tomb.candle_count}
          flowerCount={tomb.flower_count}
        />
      </div>
      <div className="tomb-card-heading">
        <h2>
          <Link href={`/t/${tomb.slug}`}>{tomb.project_name}</Link>
        </h2>
        <time dateTime={tomb.created_at}>{date}</time>
      </div>
      <p className="tomb-byline">
        {tomb.github_verified ? (
          <>
            <Link className="tomb-username" href={`/u/${encodeURIComponent(tomb.github_username)}`}>
              @{tomb.github_username}
            </Link>
            {` · ${t('verified')}`}
          </>
        ) : (
          `@${tomb.github_username}`
        )}
      </p>
      {tomb.description && <p className="tomb-description">{tomb.description}</p>}
      {tomb.memorable && <blockquote className="tomb-memorable">{tomb.memorable}</blockquote>}
      <p className="tomb-cause">
        {t('cause')}: {t(`deathCause.${tomb.death_cause}`)}
        {tomb.death_note ? ` · ${tomb.death_note}` : ''}
      </p>
      {tomb.moderation_status === 'flagged' && (
        <details className="moderation-note">
          <summary>{t('flagged')}</summary>
        </details>
      )}
      <div className="tomb-offerings tomb-offerings-detail" aria-label={t('offerings')}>
        <span>{t('candles', { count: tomb.candle_count })}</span>
        <span>{t('flowers', { count: tomb.flower_count })}</span>
        <span>{t('revivals', { count: tomb.revival_count })}</span>
        <span>{t('sameIdeas', { count: tomb.same_idea_count })}</span>
      </div>
      <div className="tomb-links">
        {tomb.repo_url && (
          <a href={tomb.repo_url} target="_blank" rel="nofollow ugc noopener noreferrer">
            {t('repository')}
          </a>
        )}
        {tomb.live_url && (
          <a href={tomb.live_url} target="_blank" rel="nofollow ugc noopener noreferrer">
            {t('liveSite')}
          </a>
        )}
      </div>
    </article>
  );
}

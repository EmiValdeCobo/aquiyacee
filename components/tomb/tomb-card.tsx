import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { PublicTomb } from '@/lib/supabase/queries';
import { Tombstone } from './tombstone';

type TombCardProps = { tomb: PublicTomb; locale: 'en' | 'es' };

export function TombCard({ tomb, locale }: TombCardProps) {
  const t = useTranslations('Tomb');
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
    new Date(tomb.created_at),
  );

  return (
    <article className={`tomb-card tomb-${tomb.design} palette-${tomb.palette}`} lang={tomb.locale}>
      <div className="tomb-card-stone">
        <Tombstone
          name={tomb.project_name}
          username={tomb.github_username}
          design={tomb.design}
          palette={tomb.palette}
        />
      </div>
      <div className="tomb-card-heading">
        <h2>
          <Link href={`/t/${tomb.slug}`}>{tomb.project_name}</Link>
        </h2>
        <time dateTime={tomb.created_at}>{date}</time>
      </div>
      <p className="tomb-byline">
        @{tomb.github_username}{tomb.github_verified ? ` · ${t('verified')}` : ''}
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
      <div className="tomb-offerings" role="group" aria-label={t('offerings')}>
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

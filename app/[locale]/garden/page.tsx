import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { GitHubAuthButton } from '@/components/ui/github-auth-button';
import { GardenMap } from '@/components/garden/garden-map';
import type { GardenTomb } from '@/components/garden/types';
import { createClient as createServerClient, getClaims } from '@/lib/supabase/server';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import { PUBLIC_TOMB_COLUMNS, type PublicTomb } from '@/lib/supabase/queries';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Link } from '@/i18n/navigation';

type GardenPlotRow = {
  tomb_id: string;
  slot_index: number;
  plot_x: number;
  plot_z: number;
  rotation: number;
};

const PAGE_SIZE = 200;

export async function generateMetadata({ params }: PageProps<'/[locale]/garden'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Garden' });
  return { title: t('title') };
}

async function readGardenTombs(): Promise<GardenTomb[]> {
  const supabase = await createServerClient();
  // The plot table is introduced in the garden migration, so keep its local type
  // narrow until the repository's generated database.types.ts is regenerated.
  const mapClient = supabase as unknown as SupabaseClient;
  const [plotRows, tombs] = await Promise.all([
    (async () => {
      const rows: GardenPlotRow[] = [];
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const { data, error } = await mapClient
          .from('graveyard_plots')
          .select('tomb_id, slot_index, plot_x, plot_z, rotation')
          .order('slot_index', { ascending: true })
          .range(offset, offset + PAGE_SIZE - 1);
        if (error) throw error;
        const page = (data ?? []) as GardenPlotRow[];
        rows.push(...page);
        if (page.length < PAGE_SIZE) break;
      }
      return rows;
    })(),
    (async () => {
      const rows: PublicTomb[] = [];
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const { data, error } = await supabase
          .from('tombs')
          .select(PUBLIC_TOMB_COLUMNS)
          .neq('moderation_status', 'hidden')
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(offset, offset + PAGE_SIZE - 1);
        if (error) throw error;
        const page = data ?? [];
        rows.push(...page);
        if (page.length < PAGE_SIZE) break;
      }
      return rows;
    })(),
  ]);

  const plotsByTomb = new Map(plotRows.map((plot) => [plot.tomb_id, plot]));
  return tombs.flatMap((tomb) => {
    const plot = plotsByTomb.get(tomb.id);
    if (!plot) return [];
    return [{
      id: tomb.id,
      slug: tomb.slug,
      project_name: tomb.project_name,
      description: tomb.description,
      memorable: tomb.memorable,
      design: tomb.design,
      palette: tomb.palette,
      locale: tomb.locale,
      candle_count: tomb.candle_count,
      flower_count: tomb.flower_count,
      created_at: tomb.created_at,
      plot_x: plot.plot_x,
      plot_z: plot.plot_z,
      rotation: plot.rotation,
    }];
  });
}

export default async function GardenPage({ params }: PageProps<'/[locale]/garden'>) {
  const { locale } = await params;
  setRequestLocale(locale);
  const language = locale === 'es' ? 'es' : 'en';
  const t = await getTranslations('Garden');

  if (!hasSupabaseEnv()) {
    return (
      <>
        <header className="intro"><h1>{t('title')}</h1></header>
        <section className="panel"><p>{t('unavailable')}</p></section>
      </>
    );
  }

  const claims = await getClaims();
  if (!claims || claims.is_anonymous !== false) {
    return (
      <>
        <header className="intro"><h1>{t('signInTitle')}</h1></header>
        <section className="panel garden-signin">
          <p>{t('signInBody')}</p>
          <GitHubAuthButton nextPath={language === 'es' ? '/es/garden' : '/garden'} />
          <Link className="btn" href="/">{t('backToGraveyard')}</Link>
        </section>
      </>
    );
  }

  let tombs: GardenTomb[];
  try {
    tombs = await readGardenTombs();
  } catch {
    return (
      <>
        <header className="intro"><h1>{t('title')}</h1></header>
        <section className="panel"><p>{t('loadError')}</p></section>
      </>
    );
  }

  return (
    <>
      <header className="intro garden-intro">
        <h1>{t('title')}</h1>
        <p>{t('lead')}</p>
      </header>
      <GardenMap tombs={tombs} locale={language} />
    </>
  );
}

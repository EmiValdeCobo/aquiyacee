import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { GitHubAuthButton } from '@/components/ui/github-auth-button';
import { GardenExperience } from '@/components/garden/garden-experience';
import { parseGardenRooms, type GardenRoom } from '@/components/garden/rooms';
import type { GardenTomb } from '@/components/garden/types';
import type { GardenEventDefinition, GardenEventZone } from '@/lib/garden/event-triggers';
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

type GardenEvents = { zones: GardenEventZone[]; definitions: GardenEventDefinition[] };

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

async function readGardenRooms(): Promise<GardenRoom[]> {
  const supabase = await createServerClient();
  const mapClient = supabase as unknown as SupabaseClient;
  const { data, error } = await mapClient
    .from('garden_rooms')
    .select('slug, name_en, name_es, sort_order, enabled')
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return parseGardenRooms(data);
}

async function readGardenEvents(): Promise<GardenEvents> {
  const supabase = await createServerClient();
  const mapClient = supabase as unknown as SupabaseClient;
  const [zoneResult, definitionResult] = await Promise.all([
    mapClient.from('map_event_zones')
      .select('id, room_slug, shape, x, z, radius, half_width, half_depth, chance_per_20m, cooldown_seconds'),
    mapClient.from('map_event_definitions')
      .select('id, zone_id, kind, weight, title_en, title_es, body_en, body_es, sprite_asset, duration_seconds'),
  ]);
  if (zoneResult.error) throw zoneResult.error;
  if (definitionResult.error) throw definitionResult.error;
  return {
    zones: (zoneResult.data ?? []) as GardenEventZone[],
    definitions: (definitionResult.data ?? []) as GardenEventDefinition[],
  };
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
  const authClient = await createServerClient();
  const { data: { user } } = await authClient.auth.getUser();
  const hasGithubIdentity = Boolean(user?.identities?.some((identity) => identity.provider === 'github'));
  if (!claims || claims.is_anonymous !== false || !user || user.id !== claims.sub || !hasGithubIdentity) {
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
  let rooms: GardenRoom[];
  let events: GardenEvents;
  try {
    [tombs, rooms, events] = await Promise.all([readGardenTombs(), readGardenRooms(), readGardenEvents()]);
  } catch {
    return (
      <>
        <header className="intro"><h1>{t('title')}</h1></header>
        <section className="panel"><p>{t('loadError')}</p></section>
      </>
    );
  }

  if (rooms.length === 0) {
    return <section className="panel"><p>{t('empty')}</p></section>;
  }
  return (
    <GardenExperience
      tombs={tombs}
      locale={language}
      rooms={rooms}
      zones={events.zones}
      definitions={events.definitions}
    />
  );
}

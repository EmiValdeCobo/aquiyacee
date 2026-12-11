-- Aquí Yace: privilegios y RLS.
-- Regla: los clientes (anon y authenticated) solo leen columnas públicas y
-- nunca escriben directamente. Las escrituras van por Edge Functions
-- (service role) o por RPC security definer con sus propias comprobaciones.
-- Nota para el cliente: con privilegios por columna, `select('*')` falla;
-- hay que listar las columnas.

-- ---------------------------------------------------------------------------
-- RLS activo en todas las tablas
-- ---------------------------------------------------------------------------
alter table public.tombs          enable row level security;
alter table public.comments       enable row level security;
alter table public.reactions      enable row level security;
alter table public.moderation_log enable row level security;
alter table public.claim_tickets  enable row level security;

-- Supabase concede ALL por defecto a anon/authenticated en public: se retira.
revoke all on public.tombs, public.comments, public.reactions,
              public.moderation_log, public.claim_tickets
  from anon, authenticated;

-- ---------------------------------------------------------------------------
-- tombs: lectura pública de columnas no sensibles, salvo ocultas.
-- Privadas: owner_id, embedding, moderation_attempts, moderation_lease_until.
-- ---------------------------------------------------------------------------
grant select (
  id, slug, project_name, description, github_username, github_verified,
  repo_url, live_url, design, palette, locale,
  candle_count, flower_count, revival_count, same_idea_count,
  moderation_status, created_at
) on public.tombs to anon, authenticated;

create policy tombs_select_visible
  on public.tombs for select
  to anon, authenticated
  using (moderation_status <> 'hidden');

-- ---------------------------------------------------------------------------
-- comments: lectura pública si el comentario y su tumba son visibles.
-- Privadas: author_id, moderation_attempts, moderation_lease_until.
-- ---------------------------------------------------------------------------
grant select (
  id, tomb_id, display_name, body, encouragement, locale,
  moderation_status, created_at
) on public.comments to anon, authenticated;

create policy comments_select_visible
  on public.comments for select
  to anon, authenticated
  using (
    moderation_status <> 'hidden'
    and exists (
      select 1 from public.tombs t
      where t.id = comments.tomb_id and t.moderation_status <> 'hidden'
    )
  );

-- ---------------------------------------------------------------------------
-- reactions: cada visitante ve solo las suyas (para saber si ya reaccionó hoy).
-- ---------------------------------------------------------------------------
grant select (tomb_id, actor_id, kind, day) on public.reactions to authenticated;

create policy reactions_select_own
  on public.reactions for select
  to authenticated
  using (actor_id = (select auth.uid()));

-- moderation_log y claim_tickets: sin políticas => sin acceso para clientes.

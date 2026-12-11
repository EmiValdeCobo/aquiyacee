-- Aquí Yace: esquema base (tipos, tablas, índices).
-- Datos concisos: enums de 4 bytes para valores categóricos, halfvec para
-- embeddings (la mitad que vector), PK compuesta en reactions sin id sustituto,
-- columnas de ancho fijo primero para reducir relleno por alineación.

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.tomb_design as enum ('classic', 'slab', 'obelisk', 'pixel');
create type public.tomb_palette as enum ('granite', 'marble', 'sandstone', 'slate', 'moss', 'dusk');
create type public.content_locale as enum ('en', 'es');
create type public.moderation_status as enum ('pending', 'approved', 'flagged', 'hidden');
create type public.encouragement_kind as enum ('keep_going', 'would_use', 'same_idea');
create type public.reaction_kind as enum ('candle', 'flower');
create type public.moderation_target as enum ('tomb', 'comment');
create type public.moderation_category as enum (
  'none', 'hate', 'harassment', 'violence', 'sexual', 'self_harm', 'personal_data',
  'spam', 'malicious_link', 'impersonation', 'illegal', 'mockery', 'profanity', 'max_attempts'
);

-- ---------------------------------------------------------------------------
-- tombs
-- ---------------------------------------------------------------------------
create table public.tombs (
  id                     uuid primary key default gen_random_uuid(),
  owner_id               uuid references auth.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  moderation_lease_until timestamptz,
  candle_count           integer not null default 0 check (candle_count >= 0),
  flower_count           integer not null default 0 check (flower_count >= 0),
  revival_count          integer not null default 0 check (revival_count >= 0),
  same_idea_count        integer not null default 0 check (same_idea_count >= 0),
  design                 public.tomb_design not null,
  palette                public.tomb_palette not null,
  locale                 public.content_locale not null default 'en',
  moderation_status      public.moderation_status not null default 'pending',
  moderation_attempts    smallint not null default 0 check (moderation_attempts >= 0),
  github_verified        boolean not null default false,
  slug                   text not null unique
                         check (slug ~ '^[A-Za-z0-9_-]{10}$'),
  project_name           text not null
                         check (char_length(project_name) between 2 and 80
                                and project_name = btrim(project_name)
                                and project_name !~ '[[:cntrl:]]'),
  github_username        text not null
                         check (github_username ~ '^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$'),
  description            text
                         check (char_length(description) between 1 and 500
                                and description = btrim(description)),
  repo_url               text
                         check (repo_url ~ '^https://github\.com/[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}/?$'),
  live_url               text
                         check (char_length(live_url) <= 200
                                and live_url ~ '^https://[^/@:[:space:]]+\.[^/@:[:space:]]+(:[0-9]{1,5})?(/[^[:space:]]*)?$'
                                and live_url !~ '^https://[0-9.]+(:|/|$)'),
  embedding              extensions.halfvec(768)
);

comment on table public.tombs is 'Proyectos enterrados. Escritura solo vía Edge Function `tomb` (service role).';
comment on column public.tombs.owner_id is 'Privado. Usuario anónimo o permanente que creó la tumba.';
comment on column public.tombs.embedding is 'Privado. Embedding multilingüe (768) de project_name + description.';

-- Listado público, más recientes primero (paginación por (created_at, id)).
create index tombs_visible_recent_idx on public.tombs (created_at desc, id desc)
  where moderation_status <> 'hidden';
-- Límite de frecuencia por dueño, "Mis tumbas" y FK owner_id.
create index tombs_owner_recent_idx on public.tombs (owner_id, created_at desc);
-- Cola de moderación.
create index tombs_pending_idx on public.tombs (created_at)
  where moderation_status = 'pending';
-- Similitud de ideas.
create index tombs_embedding_idx on public.tombs
  using hnsw (embedding extensions.halfvec_cosine_ops);

-- ---------------------------------------------------------------------------
-- comments
-- ---------------------------------------------------------------------------
create table public.comments (
  id                     uuid primary key default gen_random_uuid(),
  tomb_id                uuid not null references public.tombs (id) on delete cascade,
  author_id              uuid references auth.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  moderation_lease_until timestamptz,
  locale                 public.content_locale not null default 'en',
  moderation_status      public.moderation_status not null default 'pending',
  encouragement          public.encouragement_kind,
  moderation_attempts    smallint not null default 0 check (moderation_attempts >= 0),
  display_name           text
                         check (char_length(display_name) between 1 and 40
                                and display_name = btrim(display_name)
                                and display_name !~ '[[:cntrl:]]'),
  body                   text not null
                         check (char_length(body) between 1 and 500
                                and body = btrim(body))
);

comment on table public.comments is 'Mensajes de aliento. Escritura solo vía Edge Function `comment` (service role).';
comment on column public.comments.author_id is 'Privado. Nunca se expone a clientes.';

-- Comentarios de una tumba (y FK tomb_id).
create index comments_tomb_recent_idx on public.comments (tomb_id, created_at desc);
-- Límite de frecuencia por autor y FK author_id.
create index comments_author_recent_idx on public.comments (author_id, created_at desc);
-- Cola de moderación.
create index comments_pending_idx on public.comments (created_at)
  where moderation_status = 'pending';

-- ---------------------------------------------------------------------------
-- reactions: una vela y una flor por visitante, por tumba y por día (UTC).
-- ---------------------------------------------------------------------------
create table public.reactions (
  tomb_id  uuid not null references public.tombs (id) on delete cascade,
  actor_id uuid not null references auth.users (id) on delete cascade,
  day      date not null default ((now() at time zone 'utc')::date),
  kind     public.reaction_kind not null,
  primary key (tomb_id, actor_id, kind, day)
);

comment on table public.reactions is 'Velas y flores. Escritura solo vía RPC react().';

-- Límite diario por actor y FK actor_id.
create index reactions_actor_day_idx on public.reactions (actor_id, day);

-- ---------------------------------------------------------------------------
-- moderation_log: auditoría de decisiones (solo service role).
-- ---------------------------------------------------------------------------
create table public.moderation_log (
  id         bigint generated always as identity primary key,
  target_id  uuid not null,
  created_at timestamptz not null default now(),
  confidence real check (confidence between 0 and 1),
  target     public.moderation_target not null,
  decision   public.moderation_status not null check (decision <> 'pending'),
  category   public.moderation_category not null,
  model      text check (char_length(model) <= 60),
  reason     text check (char_length(reason) <= 300)
);

create index moderation_log_target_idx on public.moderation_log (target_id);

-- ---------------------------------------------------------------------------
-- claim_tickets: traspaso de una sesión anónima a una cuenta GitHub existente.
-- Un ticket vigente por usuario anónimo; solo se guarda el hash SHA-256.
-- ---------------------------------------------------------------------------
create table public.claim_tickets (
  anon_user_id uuid primary key references auth.users (id) on delete cascade,
  expires_at   timestamptz not null,
  ticket_hash  bytea not null unique check (octet_length(ticket_hash) = 32)
);

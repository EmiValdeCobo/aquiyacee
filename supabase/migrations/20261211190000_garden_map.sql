-- Aquí Yace: parcelas estables y presencia privada para el mapa isométrico.
-- Las ubicaciones de avatar viven solo en Realtime; no se guardan en tablas.

-- ---------------------------------------------------------------------------
-- 1. Una parcela espacial estable por tumba
-- ---------------------------------------------------------------------------
create sequence private.garden_plot_sequence as bigint start with 1;
revoke all on sequence private.garden_plot_sequence from public, anon, authenticated;

create table public.graveyard_plots (
  tomb_id    uuid primary key references public.tombs (id) on delete cascade,
  slot_index bigint not null unique check (slot_index >= 0),
  plot_x     integer generated always as ((slot_index % 32)::integer) stored,
  plot_z     integer generated always as ((slot_index / 32)::integer) stored,
  rotation   smallint not null default 0 check (rotation between 0 and 3),
  constraint graveyard_plots_coordinates_unique unique (plot_x, plot_z)
);

comment on table public.graveyard_plots is
  'Ubicación persistente de cada tumba en el mapa; no contiene datos de avatar.';
comment on column public.graveyard_plots.slot_index is
  'Orden estable de parcela; x = slot_index mod 32 y z = floor(slot_index / 32).';

alter table public.graveyard_plots enable row level security;
revoke all on table public.graveyard_plots from anon, authenticated;
grant select (tomb_id, slot_index, plot_x, plot_z, rotation)
  on public.graveyard_plots to authenticated;

create policy graveyard_plots_select_registered_users
  on public.graveyard_plots for select
  to authenticated
  using (
    coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), true) = false
    and exists (
      select 1
      from public.tombs t
      where t.id = graveyard_plots.tomb_id
        and t.moderation_status <> 'hidden'
    )
  );

-- Asigna ubicaciones históricas una sola vez, sin colisiones, en orden estable.
insert into public.graveyard_plots (tomb_id, slot_index)
select t.id, (row_number() over (order by t.created_at, t.id) - 1)::bigint
from public.tombs t
order by t.created_at, t.id;

-- La siguiente parcela continúa después del último índice existente. Si no hay
-- tumbas, la primera llamada a nextval devuelve 1 y la parcela resultante es 0.
select pg_catalog.setval(
  'private.garden_plot_sequence'::regclass,
  coalesce(max(slot_index) + 1, 1),
  max(slot_index) is not null
)
from public.graveyard_plots;

create function private.assign_graveyard_plot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slot_index bigint;
begin
  v_slot_index := pg_catalog.nextval('private.garden_plot_sequence'::regclass) - 1;
  insert into public.graveyard_plots (tomb_id, slot_index)
  values (new.id, v_slot_index);
  return new;
end;
$$;

revoke execute on function private.assign_graveyard_plot() from public, anon, authenticated;

create trigger tombs_assign_graveyard_plot
  after insert on public.tombs
  for each row execute function private.assign_graveyard_plot();

-- ---------------------------------------------------------------------------
-- 2. Canales privados para avatares efímeros
-- ---------------------------------------------------------------------------
-- La única sala aceptada es `garden:1`. La presencia se usa solo para
-- conexión/desconexión; movimiento y gestos usan Broadcast con eventos
-- limitados. No se concede acceso a otros temas.
create policy garden_receive_registered_presence_and_broadcasts
  on realtime.messages for select
  to authenticated
  using (
    (select (auth.jwt() ->> 'is_anonymous')::boolean) is false
    and (select realtime.topic()) = 'garden:1'
    and (
      realtime.messages.extension = 'presence'
      or (
        realtime.messages.extension = 'broadcast'
        and realtime.messages.event in ('avatar_move', 'avatar_emote')
      )
    )
  );

create policy garden_send_registered_presence_and_broadcasts
  on realtime.messages for insert
  to authenticated
  with check (
    (select (auth.jwt() ->> 'is_anonymous')::boolean) is false
    and (select realtime.topic()) = 'garden:1'
    and (
      realtime.messages.extension = 'presence'
      or (
        realtime.messages.extension = 'broadcast'
        and realtime.messages.event in ('avatar_move', 'avatar_emote')
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Solo cuentas permanentes pueden dejar velas o flores
-- ---------------------------------------------------------------------------
create or replace function private.react(p_tomb_id uuid, p_kind public.reaction_kind)
returns table (inserted boolean, candle_count integer, flower_count integer)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid  uuid := auth.uid();
  v_day  date := (now() at time zone 'utc')::date;
  v_rows integer;
begin
  if v_uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, true) then
    raise exception 'permanent_session_required' using errcode = '42501';
  end if;

  if p_tomb_id is null or p_kind is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.tombs t
    where t.id = p_tomb_id and t.moderation_status <> 'hidden'
  ) then
    raise exception 'tomb_not_found' using errcode = 'P0002';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('react:' || v_uid::text, 0)
  );

  if (
    select count(*) from public.reactions r
    where r.actor_id = v_uid
      and r.created_at > now() - interval '1 hour'
  ) >= 60 then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'reactions';
  end if;

  insert into public.reactions (tomb_id, actor_id, kind, day)
  values (p_tomb_id, v_uid, p_kind, v_day)
  on conflict do nothing;
  get diagnostics v_rows = row_count;

  return query
    select v_rows > 0, t.candle_count, t.flower_count
    from public.tombs t
    where t.id = p_tomb_id;
end;
$$;

-- `public.react` sigue siendo el envoltorio SECURITY INVOKER con permiso solo
-- para authenticated; `private.react` ahora rechaza explícitamente sesiones
-- anónimas que también usan ese rol de PostgreSQL.

-- Aquí Yace: correcciones de la auditoría de seguridad (H1).
--
-- 1. Realtime: los triggers emitían Broadcast a canales PÚBLICOS
--    (realtime.send(..., private => false)), donde cualquier cliente con la
--    clave publicable puede enviar mensajes falsos. Ahora se emite a canales
--    privados y realtime.messages solo permite RECIBIR en `graveyard` y
--    `tomb:%` (sin política de insert => nadie envía desde el cliente).
-- 2. react(): el límite era 100 por día; PLAN/agent.md piden 60 por hora por
--    actor. Se agrega reactions.created_at + índice y se serializa por actor
--    con un advisory lock para que peticiones concurrentes no lo esquiven.
-- 3. Límites de tumbas y comentarios: mismo advisory lock por actor en los
--    triggers (evita la carrera count(*) + insert).
-- 4. Secuencia de moderation_log: los privilegios por defecto de Supabase la
--    dejaban usable por anon/authenticated.
-- 5. Limpieza diaria de tickets de reclamo vencidos.

-- ---------------------------------------------------------------------------
-- 1. Realtime privado, solo recepción
-- ---------------------------------------------------------------------------
create or replace function private.tombs_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text;
  v_id    uuid;
begin
  if tg_op = 'INSERT' then
    v_id := new.id; v_event := 'tomb_created';
  elsif tg_op = 'DELETE' then
    if old.moderation_status = 'hidden' then return null; end if;
    v_id := old.id; v_event := 'tomb_removed';
  elsif new.moderation_status = 'hidden' and old.moderation_status <> 'hidden' then
    v_id := new.id; v_event := 'tomb_removed';
  elsif old.moderation_status = 'hidden' and new.moderation_status <> 'hidden' then
    v_id := new.id; v_event := 'tomb_created';
  elsif new.moderation_status <> 'hidden' then
    v_id := new.id; v_event := 'tomb_updated';
  else
    return null;
  end if;

  perform realtime.send(jsonb_build_object('id', v_id), v_event, 'graveyard', true);
  return null;
end;
$$;

create or replace function private.comments_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text;
begin
  if tg_op = 'INSERT' then
    v_event := 'comment_created';
  elsif new.moderation_status = 'hidden' then
    v_event := 'comment_removed';
  elsif old.moderation_status = 'hidden' then
    v_event := 'comment_created';
  else
    v_event := 'comment_updated';
  end if;

  perform realtime.send(jsonb_build_object('id', new.id), v_event, 'tomb:' || new.tomb_id, true);
  return null;
end;
$$;

-- Recepción en los temas públicos del cementerio. Sin políticas de INSERT:
-- los clientes no pueden enviar Broadcast ni Presence a ningún canal privado.
create policy realtime_receive_graveyard_topics
  on realtime.messages for select
  to anon, authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (
      (select realtime.topic()) = 'graveyard'
      or (select realtime.topic()) ~ '^tomb:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. react(): 1 por tipo, tumba y día + 60 por hora por actor
-- ---------------------------------------------------------------------------
alter table public.reactions
  add column created_at timestamptz not null default now();

drop index public.reactions_actor_day_idx;
-- Límite horario por actor y FK actor_id.
create index reactions_actor_recent_idx on public.reactions (actor_id, created_at desc);

-- create or replace conserva los permisos de ejecución (solo authenticated).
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
  if v_uid is null then
    raise exception 'auth_required' using errcode = '42501';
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

  -- Serializa las reacciones de un mismo actor dentro de la transacción.
  perform pg_advisory_xact_lock(hashtextextended('react:' || v_uid::text, 0));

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

-- ---------------------------------------------------------------------------
-- 3. Límites de tumbas y comentarios sin carreras
-- ---------------------------------------------------------------------------
create or replace function private.tombs_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.candle_count := 0;
  new.flower_count := 0;
  new.revival_count := 0;
  new.same_idea_count := 0;
  new.moderation_status := 'pending';
  new.moderation_attempts := 0;
  new.moderation_lease_until := null;
  new.created_at := now();

  if new.owner_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('tombs:' || new.owner_id::text, 0));
    if (
      select count(*) from public.tombs t
      where t.owner_id = new.owner_id
        and t.created_at > now() - interval '1 hour'
    ) >= 3 then
      raise exception 'rate_limited' using errcode = 'P0001', hint = 'tombs';
    end if;
  end if;

  return new;
end;
$$;

create or replace function private.comments_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.moderation_status := 'pending';
  new.moderation_attempts := 0;
  new.moderation_lease_until := null;
  new.created_at := now();

  if new.author_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('comments:' || new.author_id::text, 0));
    if (
      select count(*) from public.comments c
      where c.author_id = new.author_id
        and c.created_at > now() - interval '10 minutes'
    ) >= 10 then
      raise exception 'rate_limited' using errcode = 'P0001', hint = 'comments';
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Secuencias y privilegios por defecto
-- ---------------------------------------------------------------------------
revoke all on sequence public.moderation_log_id_seq from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Tickets vencidos: se borran a diario (además, solo se canjean vigentes).
-- ---------------------------------------------------------------------------
create index claim_tickets_expires_idx on public.claim_tickets (expires_at);

select cron.schedule(
  'cleanup-expired-claim-tickets',
  '23 4 * * *',
  $$ delete from public.claim_tickets where expires_at < now() $$
);

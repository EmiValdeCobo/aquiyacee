-- Aquí Yace: triggers y funciones RPC.
-- Todas las funciones security definer fijan search_path = '' y usan nombres
-- calificados. Los errores usan como mensaje una clave de i18n.

-- Esquema no expuesto por la Data API para funciones internas.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ===========================================================================
-- Triggers internos
-- ===========================================================================

-- tombs: valores seguros al insertar + límite de 3 tumbas por hora por dueño.
create function private.tombs_before_insert()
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

  if new.owner_id is not null and (
    select count(*) from public.tombs t
    where t.owner_id = new.owner_id
      and t.created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'tombs';
  end if;

  return new;
end;
$$;

create trigger tombs_before_insert
  before insert on public.tombs
  for each row execute function private.tombs_before_insert();

-- comments: valores seguros + límite de 10 comentarios cada 10 min por autor.
create function private.comments_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.moderation_status := 'pending';
  new.moderation_attempts := 0;
  new.moderation_lease_until := null;

  if new.author_id is not null and (
    select count(*) from public.comments c
    where c.author_id = new.author_id
      and c.created_at > now() - interval '10 minutes'
  ) >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'comments';
  end if;

  return new;
end;
$$;

create trigger comments_before_insert
  before insert on public.comments
  for each row execute function private.comments_before_insert();

-- reactions -> contadores de la tumba.
create function private.reactions_bump_counter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'candle' then
    update public.tombs set candle_count = candle_count + 1 where id = new.tomb_id;
  else
    update public.tombs set flower_count = flower_count + 1 where id = new.tomb_id;
  end if;
  return null;
end;
$$;

create trigger reactions_after_insert
  after insert on public.reactions
  for each row execute function private.reactions_bump_counter();

-- comments -> revival_count / same_idea_count (solo comentarios no ocultos).
create function private.comments_sync_counters()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tomb  uuid;
  v_kind  public.encouragement_kind;
  v_delta integer;
begin
  if tg_op = 'INSERT' then
    if new.encouragement is null or new.moderation_status = 'hidden' then return null; end if;
    v_tomb := new.tomb_id; v_kind := new.encouragement; v_delta := 1;
  elsif tg_op = 'UPDATE' then
    if new.encouragement is null
       or (old.moderation_status = 'hidden') = (new.moderation_status = 'hidden') then
      return null;
    end if;
    v_tomb := new.tomb_id; v_kind := new.encouragement;
    v_delta := case when new.moderation_status = 'hidden' then -1 else 1 end;
  else -- DELETE
    if old.encouragement is null or old.moderation_status = 'hidden' then return null; end if;
    v_tomb := old.tomb_id; v_kind := old.encouragement; v_delta := -1;
  end if;

  if v_kind = 'keep_going' then
    update public.tombs set revival_count = greatest(revival_count + v_delta, 0) where id = v_tomb;
  elsif v_kind = 'same_idea' then
    update public.tombs set same_idea_count = greatest(same_idea_count + v_delta, 0) where id = v_tomb;
  end if;
  return null;
end;
$$;

create trigger comments_counters_insert
  after insert on public.comments
  for each row execute function private.comments_sync_counters();

create trigger comments_counters_update
  after update of moderation_status on public.comments
  for each row
  when (old.moderation_status is distinct from new.moderation_status)
  execute function private.comments_sync_counters();

create trigger comments_counters_delete
  after delete on public.comments
  for each row execute function private.comments_sync_counters();

-- Realtime: Broadcast público con payload mínimo { id }.
-- Nunca se envía texto de usuario: el cliente vuelve a pedir la fila con RLS,
-- así un mensaje falso enviado por otro cliente no puede mostrar contenido.
create function private.tombs_broadcast()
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

  perform realtime.send(jsonb_build_object('id', v_id), v_event, 'graveyard', false);
  return null;
end;
$$;

create trigger tombs_broadcast_insert
  after insert on public.tombs
  for each row execute function private.tombs_broadcast();

create trigger tombs_broadcast_update
  after update of candle_count, flower_count, revival_count, same_idea_count, moderation_status
  on public.tombs
  for each row
  when ((old.candle_count, old.flower_count, old.revival_count, old.same_idea_count, old.moderation_status)
        is distinct from
        (new.candle_count, new.flower_count, new.revival_count, new.same_idea_count, new.moderation_status))
  execute function private.tombs_broadcast();

create trigger tombs_broadcast_delete
  after delete on public.tombs
  for each row execute function private.tombs_broadcast();

create function private.comments_broadcast()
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

  perform realtime.send(jsonb_build_object('id', new.id), v_event, 'tomb:' || new.tomb_id, false);
  return null;
end;
$$;

create trigger comments_broadcast_insert
  after insert on public.comments
  for each row execute function private.comments_broadcast();

create trigger comments_broadcast_update
  after update of moderation_status on public.comments
  for each row
  when (old.moderation_status is distinct from new.moderation_status)
  execute function private.comments_broadcast();

-- ===========================================================================
-- RPC públicas
-- ===========================================================================

-- Encender una vela o dejar una flor. Una de cada tipo por tumba y día;
-- máximo 100 reacciones por actor y día.
create function public.react(p_tomb_id uuid, p_kind public.reaction_kind)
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

  if not exists (
    select 1 from public.tombs t
    where t.id = p_tomb_id and t.moderation_status <> 'hidden'
  ) then
    raise exception 'tomb_not_found' using errcode = 'P0002';
  end if;

  if (
    select count(*) from public.reactions r
    where r.actor_id = v_uid and r.day = v_day
  ) >= 100 then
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

-- Ideas similares: tumbas visibles a distancia coseno <= 0.18 (similitud >= 0.82)
-- más quienes marcaron "Yo también tuve esta idea". Devuelve null si la tumba
-- no existe o está oculta.
create function public.similar_tombs(p_tomb_id uuid, p_limit integer default 3)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_embedding extensions.halfvec(768);
  v_same      integer;
  v_limit     integer := least(greatest(coalesce(p_limit, 3), 0), 10);
  v_result    jsonb;
begin
  select t.embedding, t.same_idea_count
    into v_embedding, v_same
  from public.tombs t
  where t.id = p_tomb_id and t.moderation_status <> 'hidden';

  if not found then
    return null;
  end if;

  if v_embedding is null then
    return jsonb_build_object('similar_count', v_same, 'tombs', '[]'::jsonb);
  end if;

  with nearest as (
    select t.slug, t.project_name, t.design, t.palette,
           t.embedding operator(extensions.<=>) v_embedding as distance
    from public.tombs t
    where t.id <> p_tomb_id
      and t.moderation_status <> 'hidden'
      and t.embedding is not null
    order by t.embedding operator(extensions.<=>) v_embedding
    limit 50
  ),
  matches as (
    select n.*, row_number() over (order by n.distance) as rn
    from nearest n
    where n.distance <= 0.18
  )
  select jsonb_build_object(
           'similar_count', v_same + count(*),
           'tombs', coalesce(
             jsonb_agg(
               jsonb_build_object('slug', m.slug, 'project_name', m.project_name,
                                  'design', m.design, 'palette', m.palette)
               order by m.distance
             ) filter (where m.rn <= v_limit),
             '[]'::jsonb)
         )
    into v_result
  from matches m;

  return v_result;
end;
$$;

-- Mis tumbas: solo usuarios permanentes (GitHub). Incluye ocultas para que el
-- dueño vea el aviso de moderación.
create function public.my_tombs()
returns table (
  id uuid,
  slug text,
  project_name text,
  design public.tomb_design,
  palette public.tomb_palette,
  moderation_status public.moderation_status,
  candle_count integer,
  flower_count integer,
  revival_count integer,
  same_idea_count integer,
  comment_count integer,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.slug, t.project_name, t.design, t.palette, t.moderation_status,
         t.candle_count, t.flower_count, t.revival_count, t.same_idea_count,
         (select count(*)::integer from public.comments c
          where c.tomb_id = t.id and c.moderation_status <> 'hidden'),
         t.created_at
  from public.tombs t
  where t.owner_id = (select auth.uid())
    and (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, true)) is false
  order by t.created_at desc;
$$;

-- Marca github_verified en las tumbas del usuario si su github_username coincide
-- con la identidad GitHub vinculada. No guarda ningún otro dato de GitHub.
create function public.sync_github_verification()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_login text;
  v_rows  integer;
begin
  if v_uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, true) then
    raise exception 'permanent_session_required' using errcode = '42501';
  end if;

  select i.identity_data ->> 'user_name' into v_login
  from auth.identities i
  where i.user_id = v_uid and i.provider = 'github'
  limit 1;

  update public.tombs t
     set github_verified = (v_login is not null and lower(t.github_username) = lower(v_login))
   where t.owner_id = v_uid
     and t.github_verified is distinct from
         (v_login is not null and lower(t.github_username) = lower(v_login));
  get diagnostics v_rows = row_count;

  return v_rows;
end;
$$;

-- Ticket de un solo uso (15 min) para traspasar lo creado en una sesión anónima.
create function public.create_claim_ticket()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_ticket text;
begin
  if v_uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then
    raise exception 'anonymous_session_required' using errcode = '42501';
  end if;

  v_ticket := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');

  insert into public.claim_tickets (anon_user_id, expires_at, ticket_hash)
  values (v_uid, now() + interval '15 minutes', sha256(convert_to(v_ticket, 'UTF8')))
  on conflict (anon_user_id) do update
    set expires_at = excluded.expires_at,
        ticket_hash = excluded.ticket_hash;

  return v_ticket;
end;
$$;

-- Canjea el ticket desde una sesión permanente: mueve tumbas, comentarios y
-- reacciones del usuario anónimo. Devuelve el número de tumbas traspasadas.
create function public.redeem_claim_ticket(p_ticket text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_anon  uuid;
  v_moved integer;
begin
  if v_uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, true) then
    raise exception 'permanent_session_required' using errcode = '42501';
  end if;

  delete from public.claim_tickets ct
   where ct.ticket_hash = sha256(convert_to(coalesce(p_ticket, ''), 'UTF8'))
     and ct.expires_at > now()
  returning ct.anon_user_id into v_anon;

  if v_anon is null
     or v_anon = v_uid
     or not exists (select 1 from auth.users u where u.id = v_anon and u.is_anonymous) then
    raise exception 'invalid_ticket' using errcode = '22023';
  end if;

  update public.tombs set owner_id = v_uid where owner_id = v_anon;
  get diagnostics v_moved = row_count;

  update public.comments set author_id = v_uid where author_id = v_anon;

  -- Reacciones duplicadas (mismo día, tumba y tipo) se descartan sin tocar contadores.
  delete from public.reactions r
   using public.reactions mine
   where r.actor_id = v_anon
     and mine.actor_id = v_uid
     and mine.tomb_id = r.tomb_id
     and mine.kind = r.kind
     and mine.day = r.day;
  update public.reactions set actor_id = v_uid where actor_id = v_anon;

  perform public.sync_github_verification();

  return v_moved;
end;
$$;

-- ===========================================================================
-- RPC solo para service role (Edge Function moderation-sweep)
-- ===========================================================================

-- Toma hasta p_limit tumbas y p_limit comentarios pendientes con lease de 10 min.
-- Antes, pasa a 'flagged' lo que ya falló 3 veces.
create function public.claim_moderation_batch(p_limit integer default 100)
returns table (target public.moderation_target, id uuid, locale public.content_locale, fields jsonb)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 500);
begin
  with exhausted as (
    update public.tombs t
       set moderation_status = 'flagged', moderation_lease_until = null
     where t.moderation_status = 'pending'
       and t.moderation_attempts >= 3
       and (t.moderation_lease_until is null or t.moderation_lease_until < now())
    returning t.id
  )
  insert into public.moderation_log (target_id, target, decision, category, reason)
  select e.id, 'tomb', 'flagged', 'max_attempts', 'Moderation failed 3 times'
  from exhausted e;

  with exhausted as (
    update public.comments c
       set moderation_status = 'flagged', moderation_lease_until = null
     where c.moderation_status = 'pending'
       and c.moderation_attempts >= 3
       and (c.moderation_lease_until is null or c.moderation_lease_until < now())
    returning c.id
  )
  insert into public.moderation_log (target_id, target, decision, category, reason)
  select e.id, 'comment', 'flagged', 'max_attempts', 'Moderation failed 3 times'
  from exhausted e;

  return query
  with picked as (
    select t.id
    from public.tombs t
    where t.moderation_status = 'pending'
      and (t.moderation_lease_until is null or t.moderation_lease_until < now())
    order by t.created_at
    limit v_limit
    for update skip locked
  )
  update public.tombs t
     set moderation_lease_until = now() + interval '10 minutes',
         moderation_attempts = t.moderation_attempts + 1
    from picked p
   where t.id = p.id
  returning 'tomb'::public.moderation_target, t.id, t.locale,
            jsonb_strip_nulls(jsonb_build_object(
              'project_name', t.project_name,
              'description', t.description,
              'github_username', t.github_username,
              'repo_url', t.repo_url,
              'live_url', t.live_url));

  return query
  with picked as (
    select c.id
    from public.comments c
    where c.moderation_status = 'pending'
      and (c.moderation_lease_until is null or c.moderation_lease_until < now())
    order by c.created_at
    limit v_limit
    for update skip locked
  )
  update public.comments c
     set moderation_lease_until = now() + interval '10 minutes',
         moderation_attempts = c.moderation_attempts + 1
    from picked p
   where c.id = p.id
  returning 'comment'::public.moderation_target, c.id, c.locale,
            jsonb_strip_nulls(jsonb_build_object(
              'display_name', c.display_name,
              'body', c.body,
              'encouragement', c.encouragement));
end;
$$;

-- Aplica una decisión del agente de forma atómica y la registra.
-- Devuelve false si el elemento ya no estaba pendiente.
create function public.apply_moderation_decision(
  p_target     public.moderation_target,
  p_id         uuid,
  p_decision   public.moderation_status,
  p_category   public.moderation_category,
  p_confidence real,
  p_reason     text,
  p_model      text
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if p_decision = 'pending' then
    raise exception 'invalid_decision' using errcode = '22023';
  end if;

  if p_target = 'tomb' then
    update public.tombs
       set moderation_status = p_decision, moderation_lease_until = null
     where id = p_id and moderation_status = 'pending';
  else
    update public.comments
       set moderation_status = p_decision, moderation_lease_until = null
     where id = p_id and moderation_status = 'pending';
  end if;
  get diagnostics v_rows = row_count;

  if v_rows = 0 then
    return false;
  end if;

  insert into public.moderation_log (target_id, target, decision, category, confidence, reason, model)
  values (p_id, p_target, p_decision, p_category, p_confidence, left(p_reason, 300), left(p_model, 60));

  return true;
end;
$$;

-- ===========================================================================
-- Permisos de ejecución (por defecto PUBLIC puede ejecutar: se retira todo).
-- ===========================================================================
revoke execute on function
  private.tombs_before_insert(),
  private.comments_before_insert(),
  private.reactions_bump_counter(),
  private.comments_sync_counters(),
  private.tombs_broadcast(),
  private.comments_broadcast(),
  public.react(uuid, public.reaction_kind),
  public.similar_tombs(uuid, integer),
  public.my_tombs(),
  public.sync_github_verification(),
  public.create_claim_ticket(),
  public.redeem_claim_ticket(text),
  public.claim_moderation_batch(integer),
  public.apply_moderation_decision(public.moderation_target, uuid, public.moderation_status,
                                   public.moderation_category, real, text, text)
from public, anon, authenticated;

grant execute on function public.similar_tombs(uuid, integer) to anon, authenticated;
grant execute on function
  public.react(uuid, public.reaction_kind),
  public.my_tombs(),
  public.sync_github_verification(),
  public.create_claim_ticket(),
  public.redeem_claim_ticket(text)
to authenticated;
grant execute on function
  public.claim_moderation_batch(integer),
  public.apply_moderation_decision(public.moderation_target, uuid, public.moderation_status,
                                   public.moderation_category, real, text, text)
to service_role;

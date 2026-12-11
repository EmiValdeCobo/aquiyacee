-- Aquí Yace: endurecimiento de la API.
-- Las funciones SECURITY DEFINER salen del esquema expuesto (public) a private.
-- En public quedan envoltorios SECURITY INVOKER con la misma firma, de modo que
-- la API REST (/rest/v1/rpc/...) no cambia y la lógica privilegiada no es
-- invocable directamente.

grant usage on schema private to anon, authenticated;

alter function public.react(uuid, public.reaction_kind)  set schema private;
alter function public.similar_tombs(uuid, integer)       set schema private;
alter function public.my_tombs()                         set schema private;
alter function public.sync_github_verification()         set schema private;
alter function public.create_claim_ticket()              set schema private;
alter function public.redeem_claim_ticket(text)          set schema private;

-- redeem_claim_ticket llamaba a public.sync_github_verification: ahora a private.
create or replace function private.redeem_claim_ticket(p_ticket text)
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

  delete from public.reactions r
   using public.reactions mine
   where r.actor_id = v_anon
     and mine.actor_id = v_uid
     and mine.tomb_id = r.tomb_id
     and mine.kind = r.kind
     and mine.day = r.day;
  update public.reactions set actor_id = v_uid where actor_id = v_anon;

  perform private.sync_github_verification();

  return v_moved;
end;
$$;

-- Envoltorios públicos ------------------------------------------------------
create function public.react(p_tomb_id uuid, p_kind public.reaction_kind)
returns table (inserted boolean, candle_count integer, flower_count integer)
language sql
security invoker
set search_path = ''
as $$ select * from private.react(p_tomb_id, p_kind) $$;

create function public.similar_tombs(p_tomb_id uuid, p_limit integer default 3)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select private.similar_tombs(p_tomb_id, p_limit) $$;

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
security invoker
set search_path = ''
as $$ select * from private.my_tombs() $$;

create function public.sync_github_verification()
returns integer
language sql
security invoker
set search_path = ''
as $$ select private.sync_github_verification() $$;

create function public.create_claim_ticket()
returns text
language sql
security invoker
set search_path = ''
as $$ select private.create_claim_ticket() $$;

create function public.redeem_claim_ticket(p_ticket text)
returns integer
language sql
security invoker
set search_path = ''
as $$ select private.redeem_claim_ticket(p_ticket) $$;

-- Permisos de ejecución de los envoltorios (PUBLIC ejecuta por defecto).
revoke execute on function
  public.react(uuid, public.reaction_kind),
  public.similar_tombs(uuid, integer),
  public.my_tombs(),
  public.sync_github_verification(),
  public.create_claim_ticket(),
  public.redeem_claim_ticket(text)
from public, anon, authenticated;

grant execute on function public.similar_tombs(uuid, integer) to anon, authenticated;
grant execute on function
  public.react(uuid, public.reaction_kind),
  public.my_tombs(),
  public.sync_github_verification(),
  public.create_claim_ticket(),
  public.redeem_claim_ticket(text)
to authenticated;

-- Denegación explícita en tablas internas (antes: RLS sin políticas).
create policy moderation_log_deny_clients
  on public.moderation_log for all
  to anon, authenticated
  using (false) with check (false);

create policy claim_tickets_deny_clients
  on public.claim_tickets for all
  to anon, authenticated
  using (false) with check (false);

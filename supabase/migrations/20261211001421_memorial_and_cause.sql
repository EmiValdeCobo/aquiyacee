-- Aquí Yace: "lo memorable" y causa de muerte de la tumba.
-- La causa es un enum obligatorio (dato conciso, agregable y traducible en la
-- interfaz) con una nota libre opcional para contarla con palabras propias.

create type public.death_cause as enum (
  'lost_motivation',    -- perdí la motivación
  'no_time',            -- no tuve tiempo
  'too_complex',        -- era más complejo de lo esperado
  'no_users',           -- no encontró usuarios
  'no_money',           -- se acabó el dinero
  'better_alternative', -- apareció algo mejor
  'technical_blocker',  -- un bloqueo técnico
  'learned_enough',     -- ya aprendí lo que buscaba
  'other'               -- otra
);

-- La tabla está vacía en este punto: se puede agregar NOT NULL sin default.
alter table public.tombs
  add column death_cause public.death_cause not null,
  add column death_note  text
    check (char_length(death_note) between 1 and 280 and death_note = btrim(death_note)),
  add column memorable   text
    check (char_length(memorable) between 1 and 280 and memorable = btrim(memorable));

comment on column public.tombs.death_cause is 'Causa de muerte elegida por quien crea la tumba.';
comment on column public.tombs.death_note  is 'Opcional. La causa en palabras de quien crea la tumba. Se modera.';
comment on column public.tombs.memorable   is 'Opcional. Lo memorable del proyecto (epitafio). Se modera.';

grant select (death_cause, death_note, memorable) on public.tombs to anon, authenticated;

-- El agente de moderación también revisa los textos nuevos.
-- create or replace conserva los permisos de ejecución (solo service_role).
create or replace function public.claim_moderation_batch(p_limit integer default 100)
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
              'memorable', t.memorable,
              'death_note', t.death_note,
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

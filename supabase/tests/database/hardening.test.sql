-- Pruebas de endurecimiento (auditoría H1). Ejecutar con: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(44);

-- ---------------------------------------------------------------------------
-- Estructura
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  0, 'RLS activo en todas las tablas de public');

select is(
  (select count(*)::int from pg_policies
   where schemaname = 'public' and cmd <> 'SELECT'
     and qual is distinct from 'false' and with_check is distinct from 'false'),
  0, 'ninguna política de escritura permisiva en public');

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prosecdef
     and not coalesce(p.proconfig @> array['search_path=""'], false)),
  0, 'toda función security definer fija search_path vacío');

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
     and p.proname not in ('claim_moderation_batch', 'apply_moderation_decision')),
  0, 'en public solo quedan security definer exclusivos de service_role');

select is(
  (select count(*)::int from pg_policies
   where schemaname = 'realtime' and tablename = 'messages' and cmd <> 'SELECT'),
  0, 'realtime.messages sin políticas de envío');

select ok(
  exists (select 1 from cron.job where jobname = 'moderation-sweep' and schedule = '*/20 * * * *'),
  'cron moderation-sweep cada 20 minutos');
select ok(exists (select 1 from cron.job where jobname = 'cleanup-anonymous-users'),
  'cron de limpieza de anónimos');
select ok(exists (select 1 from cron.job where jobname = 'cleanup-expired-claim-tickets'),
  'cron de limpieza de tickets');

select is((select public from storage.buckets where id = 'share-cards'), true, 'share-cards es público');
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and (qual like '%share-cards%' or with_check like '%share-cards%' or qual like '%assets%')),
  0, 'sin políticas de cliente sobre share-cards ni assets');

-- ---------------------------------------------------------------------------
-- Datos
-- ---------------------------------------------------------------------------
insert into auth.users (id, aud, role, is_anonymous, created_at) values
  ('00000000-0000-4000-a000-0000000000a1', 'authenticated', 'authenticated', true,  now()),
  ('00000000-0000-4000-a000-0000000000a2', 'authenticated', 'authenticated', true,  now()),
  ('00000000-0000-4000-a000-0000000000b1', 'authenticated', 'authenticated', false, now());

insert into public.tombs (id, slug, project_name, github_username, design, palette, death_cause, owner_id) values
  ('20000000-0000-4000-a000-000000000001', 'hhhhhhhhhh', 'Garden planner', 'octocat', 'classic', 'moss',
   'no_time', '00000000-0000-4000-a000-0000000000a1'),
  ('20000000-0000-4000-a000-000000000002', 'iiiiiiiiii', 'Pixel diary', 'octocat', 'pixel', 'dusk',
   'other', '00000000-0000-4000-a000-0000000000a1');

-- 60 reacciones en la última hora para a2 (días distintos para no chocar con la clave única).
insert into public.reactions (tomb_id, actor_id, kind, day)
select '20000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-0000000000a2', 'candle',
       (now() at time zone 'utc')::date - g
from generate_series(1, 60) g;

-- Ticket vencido de a2.
insert into public.claim_tickets (anon_user_id, expires_at, ticket_hash)
values ('00000000-0000-4000-a000-0000000000a2', now() - interval '1 minute',
        sha256(convert_to('expired-ticket', 'UTF8')));

-- ---------------------------------------------------------------------------
-- anon
-- ---------------------------------------------------------------------------
set local role anon;

select throws_ok('select moderation_attempts from public.tombs', '42501', null, 'anon no lee moderation_attempts');
select throws_ok('select moderation_lease_until from public.tombs', '42501', null, 'anon no lee moderation_lease_until');
select throws_ok('select moderation_attempts from public.comments', '42501', null, 'anon no lee moderation_attempts de comments');
select throws_ok('select * from public.tombs', '42501', null, 'anon no puede select *');
select throws_ok($$ insert into public.comments (tomb_id, body) values ('20000000-0000-4000-a000-000000000001', 'hi') $$,
  '42501', null, 'anon no inserta comentarios');
select throws_ok($$ update public.comments set body = 'x' $$, '42501', null, 'anon no actualiza comentarios');
select throws_ok($$ delete from public.comments $$, '42501', null, 'anon no borra comentarios');
select throws_ok($$ insert into public.moderation_log (target_id, target, decision, category)
                    values (gen_random_uuid(), 'tomb', 'approved', 'none') $$,
  '42501', null, 'anon no escribe moderation_log');
select throws_ok('select 1 from public.claim_tickets', '42501', null, 'anon no lee claim_tickets');
select throws_ok('select public.create_claim_ticket()', '42501', null, 'anon no crea tickets');
select throws_ok($$ select private.react('20000000-0000-4000-a000-000000000001', 'candle') $$,
  '42501', null, 'anon no ejecuta private.react()');
select throws_ok($$ insert into realtime.messages (topic, extension, payload, event, private)
                    values ('graveyard', 'broadcast', '{}', 'tomb_created', true) $$,
  '42501', null, 'anon no envía Broadcast a graveyard');
select throws_ok($$ insert into realtime.messages (topic, extension, payload, event, private)
                    values ('tomb:20000000-0000-4000-a000-000000000001', 'broadcast', '{}', 'comment_created', true) $$,
  '42501', null, 'anon no envía Broadcast a tomb:{id}');
select lives_ok($$ select set_config('realtime.topic', 'graveyard', true);
                   select count(*) from realtime.messages $$, 'anon puede recibir en graveyard');

reset role;

-- ---------------------------------------------------------------------------
-- authenticated (anónimo a1)
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000000a1","role":"authenticated","is_anonymous":true}', true);
set local role authenticated;

select throws_ok('select owner_id from public.tombs', '42501', null, 'authenticated no lee owner_id');
select throws_ok('select embedding from public.tombs', '42501', null, 'authenticated no lee embedding');
select throws_ok('select author_id from public.comments', '42501', null, 'authenticated no lee author_id');
select throws_ok($$ update public.tombs set github_verified = true $$, '42501', null, 'authenticated no actualiza tumbas');
select throws_ok($$ delete from public.reactions $$, '42501', null, 'authenticated no borra reacciones');
select throws_ok($$ update public.reactions set day = day - 1 $$, '42501', null, 'authenticated no actualiza reacciones');
select throws_ok('select public.claim_moderation_batch(5)', '42501', null, 'authenticated no ejecuta claim_moderation_batch()');
select throws_ok($$ select public.apply_moderation_decision('tomb', '20000000-0000-4000-a000-000000000001',
                    'hidden', 'spam', 0.9, 'x', 'x') $$,
  '42501', null, 'authenticated no ejecuta apply_moderation_decision()');

select is((select inserted from public.react('20000000-0000-4000-a000-000000000001', 'flower')), true,
  'a1 deja una flor');
select is((select inserted from public.react('20000000-0000-4000-a000-000000000001', 'candle')), true,
  'vela y flor son independientes');
select is((select inserted from public.react('20000000-0000-4000-a000-000000000001', 'flower')), false,
  'segunda flor del día rechazada');
select is((select flower_count from public.tombs where slug = 'hhhhhhhhhh'), 1,
  'flower_count no se duplica');

reset role;

-- ---------------------------------------------------------------------------
-- authenticated (anónimo a2): límite de 60 por hora
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000000a2","role":"authenticated","is_anonymous":true}', true);
set local role authenticated;

select throws_ok($$ select public.react('20000000-0000-4000-a000-000000000001', 'candle') $$,
  'P0001', 'rate_limited', 'la reacción 61 en una hora se rechaza');
select throws_ok($$ select public.redeem_claim_ticket('expired-ticket') $$,
  '42501', 'permanent_session_required', 'una sesión anónima no canjea tickets');

reset role;

-- ---------------------------------------------------------------------------
-- Usuario GitHub b1
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000000b1","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

select throws_ok($$ select public.redeem_claim_ticket('expired-ticket') $$,
  '22023', 'invalid_ticket', 'un ticket vencido no se canjea');
select throws_ok($$ select public.redeem_claim_ticket(null) $$,
  '22023', 'invalid_ticket', 'un ticket nulo no se canjea');
select throws_ok('select public.create_claim_ticket()', '42501', 'anonymous_session_required',
  'solo sesiones anónimas crean tickets');

reset role;

select is((select count(*)::int from public.claim_tickets where ticket_hash = sha256(convert_to('expired-ticket', 'UTF8'))),
  1, 'el ticket se guarda solo como hash');

-- ---------------------------------------------------------------------------
-- service_role
-- ---------------------------------------------------------------------------
set local role service_role;
select lives_ok('select * from public.claim_moderation_batch(5)', 'service_role ejecuta claim_moderation_batch()');
reset role;

select is((select moderation_attempts::int from public.tombs where slug = 'hhhhhhhhhh'), 1,
  'el lote incrementa intentos y pone lease');

select * from finish();
rollback;

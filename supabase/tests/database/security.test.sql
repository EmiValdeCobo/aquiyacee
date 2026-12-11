-- Pruebas de permisos y reglas de datos. Ejecutar con: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(30);

-- ---------------------------------------------------------------------------
-- Datos de prueba (como postgres, equivalente a una Edge Function)
-- ---------------------------------------------------------------------------
insert into auth.users (id, aud, role, is_anonymous, created_at) values
  ('00000000-0000-4000-a000-00000000000a', 'authenticated', 'authenticated', true,  now()),
  ('00000000-0000-4000-a000-00000000000b', 'authenticated', 'authenticated', false, now());
insert into auth.identities (provider_id, user_id, identity_data, provider) values
  ('999', '00000000-0000-4000-a000-00000000000b', '{"user_name":"OctoCat","sub":"999"}', 'github');

insert into public.tombs (id, slug, project_name, github_username, design, palette, death_cause, memorable, owner_id) values
  ('10000000-0000-4000-a000-000000000001', 'aaaaaaaaaa', 'Recipe app', 'octocat', 'classic', 'granite', 'no_time',
   'It made dinner fun', '00000000-0000-4000-a000-00000000000a'),
  ('10000000-0000-4000-a000-000000000002', 'bbbbbbbbbb', 'Hidden one', 'someone', 'slab', 'moss', 'other', null, null);
update public.tombs set moderation_status = 'hidden' where slug = 'bbbbbbbbbb';

insert into public.comments (tomb_id, author_id, body, encouragement) values
  ('10000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-00000000000a', 'Keep going!', 'keep_going'),
  ('10000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-00000000000a', 'spam', null);
update public.comments set moderation_status = 'hidden' where body = 'spam';

-- ---------------------------------------------------------------------------
-- Reglas de datos
-- ---------------------------------------------------------------------------
select is((select moderation_status::text from public.tombs where slug = 'aaaaaaaaaa'), 'pending',
  'insert fuerza moderation_status = pending');
select is((select revival_count from public.tombs where slug = 'aaaaaaaaaa'), 1,
  'comentario keep_going incrementa revival_count');
select throws_ok($$ insert into public.tombs (slug, project_name, github_username, design, palette)
                    values ('cccccccccc', 'Ok', 'x', 'classic', 'granite') $$,
  '23502', null, 'death_cause es obligatoria');
select throws_ok($$ insert into public.tombs (slug, project_name, github_username, design, palette, death_cause, live_url)
                    values ('dddddddddd', 'Ok', 'x', 'classic', 'granite', 'other', 'https://user:pw@evil.com') $$,
  '23514', null, 'live_url con credenciales rechazada');
select throws_ok($$ insert into public.tombs (slug, project_name, github_username, design, palette, death_cause, repo_url)
                    values ('eeeeeeeeee', 'Ok', 'x', 'classic', 'granite', 'other', 'https://gitlab.com/a/b') $$,
  '23514', null, 'repo_url fuera de GitHub rechazada');
select throws_ok($$ insert into public.tombs (slug, project_name, github_username, design, palette, death_cause)
                    values ('ffffffffff', ' padded ', 'x', 'classic', 'granite', 'other') $$,
  '23514', null, 'nombre sin recortar rechazado');

-- ---------------------------------------------------------------------------
-- anon (solo clave publicable)
-- ---------------------------------------------------------------------------
set local role anon;

select is((select count(*)::int from public.tombs), 1, 'anon no ve tumbas ocultas');
select is((select count(*)::int from public.comments), 1, 'anon no ve comentarios ocultos');
select throws_ok('select owner_id from public.tombs', '42501', null, 'anon no lee owner_id');
select throws_ok('select embedding from public.tombs', '42501', null, 'anon no lee embedding');
select throws_ok('select author_id from public.comments', '42501', null, 'anon no lee author_id');
select lives_ok('select memorable, death_cause, death_note from public.tombs', 'anon lee memorable y causa');
select throws_ok($$ insert into public.tombs (slug, project_name, github_username, design, palette, death_cause)
                    values ('gggggggggg', 'Xx', 'x', 'classic', 'granite', 'other') $$,
  '42501', null, 'anon no inserta tumbas');
select throws_ok('update public.tombs set candle_count = 1000', '42501', null, 'anon no actualiza tumbas');
select throws_ok('delete from public.tombs', '42501', null, 'anon no borra tumbas');
select throws_ok('select 1 from public.reactions', '42501', null, 'anon no lee reactions');
select throws_ok('select 1 from public.moderation_log', '42501', null, 'anon no lee moderation_log');
select throws_ok($$ select public.react('10000000-0000-4000-a000-000000000001', 'candle') $$,
  '42501', null, 'anon no ejecuta react()');
select throws_ok('select public.claim_moderation_batch(5)', '42501', null, 'anon no ejecuta claim_moderation_batch()');
select ok(public.similar_tombs('10000000-0000-4000-a000-000000000001') is not null, 'anon ejecuta similar_tombs()');
select ok(public.similar_tombs('10000000-0000-4000-a000-000000000002') is null, 'similar_tombs() de tumba oculta es null');

reset role;

-- ---------------------------------------------------------------------------
-- Visitante anónimo A
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-00000000000a","role":"authenticated","is_anonymous":true}', true);
set local role authenticated;

select is((select inserted from public.react('10000000-0000-4000-a000-000000000001', 'candle')), true,
  'A enciende una vela');
select is((select inserted from public.react('10000000-0000-4000-a000-000000000001', 'candle')), false,
  'segunda vela del mismo día rechazada');
select throws_ok($$ select public.react('10000000-0000-4000-a000-000000000002', 'flower') $$,
  'P0002', 'tomb_not_found', 'no se reacciona a tumbas ocultas');
select throws_ok($$ insert into public.reactions (tomb_id, actor_id, kind)
                    values ('10000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-00000000000a', 'flower') $$,
  '42501', null, 'no se inserta en reactions directamente');
select is((select count(*)::int from public.my_tombs()), 0, 'my_tombs() vacío para sesiones anónimas');

select set_config('test.ticket', public.create_claim_ticket(), true);

reset role;

-- ---------------------------------------------------------------------------
-- Usuario GitHub B
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-00000000000b","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

select is((select count(*)::int from public.reactions), 0, 'B no ve reacciones de A');
select is(public.redeem_claim_ticket(current_setting('test.ticket')), 1, 'B canjea el ticket y recibe la tumba');
select throws_ok($$ select public.redeem_claim_ticket(current_setting('test.ticket')) $$,
  '22023', 'invalid_ticket', 'el ticket es de un solo uso');

reset role;

select is((select github_verified from public.tombs where slug = 'aaaaaaaaaa'), true,
  'github_verified al coincidir el usuario de GitHub');

select * from finish();
rollback;

-- Aquí Yace: barrido de moderación cada 20 minutos (PLAN §5.2).
-- Los valores viven en Supabase Vault (no en el repositorio):
--   select vault.create_secret('<https://<ref>.supabase.co>', 'project_url');
--   select vault.create_secret('<publishable key>',          'publishable_key');
--   select vault.create_secret('<MODERATION_CRON_SECRET>',   'moderation_cron_secret');
-- Si faltan, la tarea no llama a nada (no falla en local).

create extension if not exists pg_net with schema extensions;

create or replace function private.invoke_moderation_sweep()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url    text;
  v_key    text;
  v_secret text;
begin
  select max(s.decrypted_secret) filter (where s.name = 'project_url'),
         max(s.decrypted_secret) filter (where s.name = 'publishable_key'),
         max(s.decrypted_secret) filter (where s.name = 'moderation_cron_secret')
    into v_url, v_key, v_secret
  from vault.decrypted_secrets s
  where s.name in ('project_url', 'publishable_key', 'moderation_cron_secret');

  if v_url is null or v_key is null or v_secret is null then
    return null;
  end if;

  return net.http_post(
    url     := v_url || '/functions/v1/moderation-sweep',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_key,
      'x-cron-secret', v_secret
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

revoke execute on function private.invoke_moderation_sweep() from public, anon, authenticated;

select cron.schedule(
  'moderation-sweep',
  '*/20 * * * *',
  $$ select private.invoke_moderation_sweep() $$
);

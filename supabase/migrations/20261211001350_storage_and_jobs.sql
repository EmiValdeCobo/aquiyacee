-- Aquí Yace: buckets de Storage y tareas programadas.

-- ---------------------------------------------------------------------------
-- Storage
-- Buckets públicos de lectura por URL. Sin políticas sobre storage.objects:
-- los clientes no pueden listar, subir, modificar ni borrar; solo el service
-- role (Edge Functions) escribe.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('share-cards', 'share-cards', true, 1048576, array['image/png']),
  ('assets',      'assets',      true, 2097152, array['font/ttf', 'font/otf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- Limpieza diaria de usuarios anónimos sin contenido (minimización de datos).
-- Sus reacciones se borran en cascada; los contadores son históricos.
-- ---------------------------------------------------------------------------
create extension if not exists pg_cron;

select cron.schedule(
  'cleanup-anonymous-users',
  '17 4 * * *',
  $$
  delete from auth.users u
  where u.is_anonymous
    and u.created_at < now() - interval '30 days'
    and not exists (select 1 from public.tombs t where t.owner_id = u.id)
    and not exists (select 1 from public.comments c where c.author_id = u.id)
  $$
);

-- Jardines HD-2D: instancias del mismo cementerio con presencia separada.
create table public.garden_rooms (
  slug       text primary key check (length(slug) <= 48 and slug ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
  name_en    text not null check (char_length(btrim(name_en)) between 1 and 60),
  name_es    text not null check (char_length(btrim(name_es)) between 1 and 60),
  sort_order smallint not null default 0 check (sort_order >= 0),
  enabled    boolean not null default true
);

create type public.garden_event_zone_shape as enum ('circle', 'rect');
create type public.garden_event_kind as enum ('ghost', 'fireflies', 'mist', 'message');

-- X y Z usan la misma unidad de parcela que graveyard_plots. Rectángulos
-- centrados en (x, z), con semiejes half_width y half_depth.
create table public.map_event_zones (
  id               text primary key,
  room_slug        text not null references public.garden_rooms (slug) on delete cascade,
  shape            public.garden_event_zone_shape not null,
  x                double precision not null check (x between -100000 and 100000),
  z                double precision not null check (z between -100000 and 100000),
  radius           double precision,
  half_width       double precision,
  half_depth       double precision,
  chance_per_20m   double precision not null check (chance_per_20m between 0 and 1),
  cooldown_seconds integer not null check (cooldown_seconds between 0 and 86400),
  constraint map_event_zones_geometry_check check (
    (
      shape = 'circle' and radius is not null and radius between 0.25 and 1000
      and half_width is null and half_depth is null
    ) or (
      shape = 'rect' and half_width is not null and half_depth is not null
      and half_width between 0.25 and 1000 and half_depth between 0.25 and 1000
      and radius is null
    )
  )
);
create index map_event_zones_room_slug_idx on public.map_event_zones (room_slug);

comment on column public.map_event_zones.chance_per_20m is
  'Probabilidad por 20 unidades de mundo, donde cada separación de parcela equivale a una unidad.';

-- Catálogo editorial desplegado con la aplicación. sprite_asset es una clave
-- local del renderizador; no se interpretan URLs ni texto como código.
create table public.map_event_definitions (
  id               text primary key,
  zone_id          text not null references public.map_event_zones (id) on delete cascade,
  kind             public.garden_event_kind not null,
  weight           integer not null check (weight between 1 and 1000),
  title_en         text not null check (char_length(btrim(title_en)) between 1 and 90),
  title_es         text not null check (char_length(btrim(title_es)) between 1 and 90),
  body_en          text not null check (char_length(btrim(body_en)) between 1 and 320),
  body_es          text not null check (char_length(btrim(body_es)) between 1 and 320),
  sprite_asset     text check (length(sprite_asset) <= 48 and sprite_asset ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
  duration_seconds integer not null check (duration_seconds between 2 and 60)
);
create index map_event_definitions_zone_id_idx on public.map_event_definitions (zone_id);

alter table public.garden_rooms enable row level security;
alter table public.map_event_zones enable row level security;
alter table public.map_event_definitions enable row level security;

revoke all on table public.garden_rooms, public.map_event_zones, public.map_event_definitions
  from public, anon, authenticated;
grant select (slug, name_en, name_es, sort_order, enabled)
  on public.garden_rooms to authenticated;
grant select (id, room_slug, shape, x, z, radius, half_width, half_depth, chance_per_20m, cooldown_seconds)
  on public.map_event_zones to authenticated;
grant select (id, zone_id, kind, weight, title_en, title_es, body_en, body_es, sprite_asset, duration_seconds)
  on public.map_event_definitions to authenticated;

create policy garden_rooms_select_registered
  on public.garden_rooms for select to authenticated
  using (
    (select auth.uid()) is not null
    and (select auth.jwt() ->> 'is_anonymous') = 'false'
    and enabled
  );

create policy map_event_zones_select_registered
  on public.map_event_zones for select to authenticated
  using (
    exists (
      select 1
      from public.garden_rooms room
      where room.slug = map_event_zones.room_slug and room.enabled
    )
  );

create policy map_event_definitions_select_registered
  on public.map_event_definitions for select to authenticated
  using (
    exists (
      select 1
      from public.map_event_zones zone
      where zone.id = map_event_definitions.zone_id
    )
  );

insert into public.garden_rooms (slug, name_en, name_es, sort_order) values
  ('lantern-walk', 'Lantern Walk', 'Sendero de los faroles', 10),
  ('willow-grove', 'Willow Grove', 'Arboleda de los sauces', 20),
  ('moonlit-path', 'Moonlit Path', 'Camino de luna', 30);

insert into public.map_event_zones
  (id, room_slug, shape, x, z, radius, half_width, half_depth, chance_per_20m, cooldown_seconds)
values
  ('lantern-entrance', 'lantern-walk', 'rect', 5, 2, null, 8, 6, 0.88, 90),
  ('lantern-grove', 'lantern-walk', 'circle', 17, 1, 5, null, null, 0.70, 100),
  ('willow-entrance', 'willow-grove', 'rect', 5, 2, null, 8, 6, 0.88, 90),
  ('willow-grove-east', 'willow-grove', 'circle', 17, 1, 5, null, null, 0.70, 100),
  ('moonlit-entrance', 'moonlit-path', 'rect', 5, 2, null, 8, 6, 0.88, 90),
  ('moonlit-grove', 'moonlit-path', 'circle', 17, 1, 5, null, null, 0.70, 100);

insert into public.map_event_definitions
  (id, zone_id, kind, weight, title_en, title_es, body_en, body_es, sprite_asset, duration_seconds)
values
  ('lantern-keeper', 'lantern-entrance', 'ghost', 3,
   'The Lantern Keeper', 'La guardiana del farol',
   'I once made a little game for my friends. They still ask me about it when the lanterns come on.',
   'Una vez hice un pequeño juego para mis amigos. Aún me preguntan por él cuando se encienden los faroles.',
   'ghost', 12),
  ('lantern-fireflies', 'lantern-entrance', 'fireflies', 2,
   'A trail of lights', 'Un rastro de luces',
   'A handful of fireflies drift along the path.',
   'Unas luciérnagas flotan por el sendero.',
   'fireflies', 8),
  ('lantern-letter', 'lantern-grove', 'message', 1,
   'A folded note', 'Una nota doblada',
   'If an old idea makes you smile, that might be a good place to begin again.',
   'Si una idea antigua todavía te hace sonreír, quizá sea un buen lugar para volver a empezar.',
   'note', 12),
  ('willow-fireflies', 'willow-entrance', 'fireflies', 3,
   'Light among the leaves', 'Luz entre las hojas',
   'Fireflies gather where the path meets the grass.',
   'Las luciérnagas se reúnen donde el sendero se encuentra con el césped.',
   'fireflies', 9),
  ('willow-memory', 'willow-entrance', 'message', 2,
   'Under a leaf', 'Debajo de una hoja',
   'I kept my first drawing, even after I gave up on the app. It still makes me want to draw.',
   'Guardé mi primer dibujo aunque dejé la aplicación. Todavía me dan ganas de dibujar cuando lo veo.',
   'note', 12),
  ('willow-bench', 'willow-grove-east', 'ghost', 1,
   'A place to rest', 'Un lugar para descansar',
   'I liked to sit here after I finished for the day. There is room beside me if you want to stay a while.',
   'Me gustaba sentarme aquí al terminar el día. Hay sitio a mi lado si quieres quedarte un rato.',
   'ghost', 12),
  ('moonlit-mist', 'moonlit-entrance', 'mist', 3,
   'The mist rolls in', 'Llega la bruma',
   'A thin layer of mist settles over the grass.',
   'Una capa fina de bruma se posa sobre el césped.',
   null, 10),
  ('moonlit-walker', 'moonlit-entrance', 'ghost', 2,
   'A quiet visitor', 'Una visita tranquila',
   'Someone left a flower beside my old project. I never found out who, but I still remember it.',
   'Alguien dejó una flor junto a mi viejo proyecto. Nunca supe quién fue, pero todavía lo recuerdo.',
   'ghost', 12),
  ('moonlit-letter', 'moonlit-grove', 'message', 1,
   'A note by the path', 'Una nota junto al camino',
   'Thank you for taking a moment to visit these ideas.',
   'Gracias por dedicar un momento a visitar estas ideas.',
   'note', 10);

-- Realtime calcula los permisos por extensión al unirse a la sala y durante
-- la renovación del JWT. El cliente valida eventos y payloads al recibirlos.
-- Estas políticas sustituyen el alcance del canal único garden:1.
alter policy garden_receive_registered_presence_and_broadcasts
  on realtime.messages
  using (
    (select auth.uid()) is not null
    and (select auth.jwt() ->> 'is_anonymous') = 'false'
    and realtime.messages.extension in ('presence', 'broadcast')
    and (select realtime.topic()) like 'garden:%'
    and exists (
      select 1
      from public.garden_rooms room
      where room.slug = substring((select realtime.topic()) from 8) and room.enabled
    )
  );

alter policy garden_send_registered_presence_and_broadcasts
  on realtime.messages
  with check (
    (select auth.uid()) is not null
    and (select auth.jwt() ->> 'is_anonymous') = 'false'
    and realtime.messages.extension in ('presence', 'broadcast')
    and (select realtime.topic()) like 'garden:%'
    and exists (
      select 1
      from public.garden_rooms room
      where room.slug = substring((select realtime.topic()) from 8) and room.enabled
    )
  );

-- Aquí Yace: datos de ejemplo para desarrollo local (supabase db reset).
-- Tono: respetuoso y cálido; un proyecto abandonado es una idea que espera.
-- Incluye pares equivalentes en/es para calibrar similar_tombs (los embeddings
-- se calculan después con la Edge Function / el barrido).
-- Los triggers se omiten para poder fijar fechas y estado aprobado.

set session_replication_role = replica;

insert into public.tombs
  (slug, project_name, description, github_username, design, palette, locale,
   death_cause, death_note, memorable, repo_url, live_url,
   moderation_status, candle_count, flower_count, created_at)
values
  ('seedRecipe', 'Pantry Chef', 'An app that suggests recipes from whatever is left in your fridge.',
   'ada-dev', 'classic', 'sandstone', 'en', 'no_time', null,
   'It turned three sad carrots into soup once.', 'https://github.com/ada-dev/pantry-chef', null,
   'approved', 12, 4, now() - interval '20 days'),
  ('seedReceta', 'Recetario de sobras', 'Una app que propone recetas con lo que queda en la nevera.',
   'lucia-codes', 'slab', 'marble', 'es', 'lost_motivation', null,
   'Mi familia la usó cada domingo durante un mes.', null, null,
   'approved', 9, 6, now() - interval '19 days'),
  ('seedHabits', 'Tiny Streaks', 'A habit tracker that celebrates small wins instead of punishing missed days.',
   'mira-k', 'pixel', 'dusk', 'en', 'better_alternative', null,
   'The confetti animation still makes me smile.', 'https://github.com/mira-k/tiny-streaks', null,
   'approved', 21, 8, now() - interval '18 days'),
  ('seedHabito', 'Rachas pequeñas', 'Un registro de hábitos que celebra los logros pequeños sin castigar los días perdidos.',
   'diego-m', 'classic', 'moss', 'es', 'no_time', 'Llegó un trabajo nuevo y no volví a abrirlo.',
   null, null, null,
   'approved', 7, 3, now() - interval '17 days'),
  ('seedPlants', 'Leaf Reminder', 'Reminds you when each houseplant needs water, based on season and pot size.',
   'sam-green', 'obelisk', 'moss', 'en', 'technical_blocker', 'Push notifications on iOS beat me.',
   'Kept my fern alive for a whole winter.', null, null,
   'approved', 15, 11, now() - interval '16 days'),
  ('seedPlanta', 'Riego a tiempo', 'Avisa cuándo regar cada planta según la estación y el tamaño de la maceta.',
   'valeria-r', 'slab', 'granite', 'es', 'too_complex', null,
   'Aprendí más de botánica que de código.', null, null,
   'approved', 5, 9, now() - interval '15 days'),
  ('seedBudget', 'Split Fair', 'Split shared flat expenses fairly, with a monthly summary for everyone.',
   'noah-b', 'classic', 'slate', 'en', 'no_users', null,
   'My roommates and I never argued about the electric bill again.', 'https://github.com/noah-b/split-fair', null,
   'approved', 8, 2, now() - interval '14 days'),
  ('seedGastos', 'Cuentas claras', 'Reparte los gastos del piso compartido y envía un resumen mensual.',
   'andrea-p', 'obelisk', 'sandstone', 'es', 'better_alternative', null,
   null, null, null,
   'approved', 4, 1, now() - interval '13 days'),
  ('seedLangEx', 'Tandem Hour', 'Matches people who want to practice languages with each other over short video calls.',
   'kenji-t', 'pixel', 'granite', 'en', 'no_money', 'Video hosting costs added up quickly.',
   'Two strangers became friends on the first test call.', null, null,
   'approved', 18, 12, now() - interval '12 days'),
  ('seedIdioma', 'Intercambio de idiomas', 'Conecta a personas que quieren practicar idiomas entre sí con videollamadas cortas.',
   'sofia-l', 'classic', 'dusk', 'es', 'lost_motivation', null,
   'Practiqué japonés con alguien de Osaka.', null, null,
   'approved', 6, 5, now() - interval '11 days'),
  ('seedBooks_', 'Shelf Swap', 'A neighborhood map of little free libraries and the books inside them.',
   'ivy-reads', 'slab', 'marble', 'en', 'learned_enough', 'I wanted to learn maps, and I did.',
   'Learned how map tiles actually work.', 'https://github.com/ivy-reads/shelf-swap', null,
   'approved', 10, 14, now() - interval '10 days'),
  ('seedLibros', 'Libros del barrio', 'Un mapa de las bibliotecas libres del barrio y de los libros que guardan.',
   'pablo-n', 'pixel', 'moss', 'es', 'no_time', null,
   null, null, null,
   'approved', 3, 2, now() - interval '9 days'),
  ('seedStudy_', 'Focus Garden', 'A pomodoro timer where every finished session grows a small pixel tree.',
   'lena-z', 'pixel', 'moss', 'en', 'too_complex', null,
   'The forest from my thesis month is still in a screenshot.', null, 'https://focus-garden.example.com',
   'approved', 25, 19, now() - interval '8 days'),
  ('seedEstudi', 'Jardín de enfoque', 'Un temporizador pomodoro en el que cada sesión terminada hace crecer un árbol.',
   'mateo-g', 'obelisk', 'slate', 'es', 'technical_blocker', null,
   'Lo usé para preparar mis exámenes finales.', null, null,
   'approved', 11, 7, now() - interval '7 days'),
  ('seedPetsit', 'Paw Share', 'Neighbors trade pet sitting with each other using time credits instead of money.',
   'olu-a', 'classic', 'granite', 'en', 'no_users', null,
   null, null, null,
   'approved', 6, 10, now() - interval '6 days'),
  ('seedVolunt', 'Manos cerca', 'Une a voluntarios con pequeñas tareas de su comunidad, como hacer la compra a personas mayores.',
   'carmen-v', 'slab', 'sandstone', 'es', 'no_money', null,
   'Una vecina recibió su compra durante una semana de lluvia.', null, null,
   'approved', 14, 16, now() - interval '5 days'),
  ('seedMusic_', 'Loop Letters', 'Turn short text messages into tiny melodies you can send to friends.',
   'remy-s', 'obelisk', 'dusk', 'en', 'learned_enough', null,
   'My grandmother replied with a melody of her own.', 'https://github.com/remy-s/loop-letters', null,
   'approved', 9, 13, now() - interval '4 days'),
  ('seedClima_', 'Ropa según el clima', 'Sugiere qué ponerte cada mañana según el pronóstico de tu ciudad.',
   'ines-h', 'pixel', 'slate', 'es', 'other', 'Me mudé y el proyecto se quedó en la otra ciudad.',
   null, null, null,
   'approved', 2, 4, now() - interval '3 days'),
  ('seedWeathr', 'Dress Forecast', 'Suggests what to wear each morning based on your local forecast.',
   'theo-w', 'classic', 'marble', 'en', 'no_time', null,
   'Never got caught in the rain without a jacket that spring.', null, null,
   'approved', 4, 3, now() - interval '2 days'),
  ('seedJourna', 'Kind Words Journal', 'A private journal that asks one gentle question each evening.',
   'nadia-q', 'slab', 'dusk', 'en', 'lost_motivation', null,
   'Writing the questions helped me more than the app.', null, null,
   'approved', 17, 21, now() - interval '1 day');

insert into public.comments (tomb_id, display_name, body, encouragement, locale, moderation_status, created_at)
select t.id, c.display_name, c.body, c.encouragement::public.encouragement_kind, c.locale::public.content_locale,
       'approved', now() - c.ago
from (values
  ('seedRecipe', 'Marta', 'I would use this every week. Please bring it back!', 'would_use', 'en', interval '10 days'),
  ('seedRecipe', null, 'I had the same idea last year.', 'same_idea', 'en', interval '9 days'),
  ('seedReceta', 'Jorge', 'Me encantaría probarla. ¡Ánimo!', 'keep_going', 'es', interval '8 days'),
  ('seedHabits', 'Priya', 'Celebrating small wins is such a kind approach.', 'keep_going', 'en', interval '7 days')
) as c(slug, display_name, body, encouragement, locale, ago)
join public.tombs t on t.slug = c.slug;

-- Contadores coherentes con los comentarios de ejemplo (los triggers no corrieron).
update public.tombs t
   set revival_count   = (select count(*) from public.comments c where c.tomb_id = t.id and c.encouragement = 'keep_going'),
       same_idea_count = (select count(*) from public.comments c where c.tomb_id = t.id and c.encouragement = 'same_idea');

set session_replication_role = origin;

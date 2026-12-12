# Aquí Yace: plan de implementación (MVP)

> Documento de producto y arquitectura. Las reglas operativas para el agente que construye la app están en [`agent.md`](../agent.md). Si ambos documentos se contradicen, manda `agent.md` en lo operativo y este plan en el alcance.

---

## 1. Visión y alcance

**Visión.** Aquí Yace es un cementerio digital de proyectos abandonados. Cada proyecto es una tumba que cualquiera puede visitar para encender una vela, dejar una flor o escribir un mensaje de aliento. La meta no es lamentar el abandono sino convertirlo en comunidad: que quien enterró una idea descubra que a otros les importa, que otras personas tuvieron la misma idea, y que quizá valga la pena retomarla.

**Tono.** Respetuoso y cálido. Nunca se burla de un proyecto ni de su autor.

### Dentro del MVP

| Área | Incluye |
|---|---|
| Tumbas | Crear tumba sin cuenta: nombre, usuario de GitHub, descripción breve, causa de muerte (obligatoria, con nota opcional), lo memorable del proyecto (opcional), URL de repositorio (opcional), URL hosteada (opcional), siete diseños de lápida y paleta. El cementerio permite buscar por proyecto o usuario, filtrar por causa, diseño y año de entierro, ordenar por ofrendas o fecha, y cambiar entre cuadrícula, cuadrícula compacta y lista. Insignias "Código en GitHub" y "Sitio en vivo". Listado y detalle en tiempo real. |
| Interacciones | Velas y flores con contadores públicos. Comentarios de aliento con marca opcional ("Esta idea merece continuar", "Yo la usaría", "Yo también tuve esta idea"). Contador de ideas similares con enlaces a las tumbas parecidas. El acceso inicial con sesión anónima queda supersedido por la regla de H10 para publicar reacciones y comentarios. |
| Compartir | Imagen vertical para historias (1080×1920), imagen de vista previa para redes (1200×630) y texto de publicación editable, listo para copiar. Web Share API con alternativa de descarga y copia de enlace. |
| Cuentas | Sesión anónima invisible para crear tumbas. Inicio de sesión opcional con GitHub para ver "Mis tumbas" con sus reacciones recibidas y conservarlas entre dispositivos. H10 hace obligatoria una cuenta GitHub vinculada para cualquier reacción o comentario. |
| Cementerios públicos | Perfiles por nombre de GitHub verificado que reúnen las tumbas públicas atribuidas a ese nombre. Solo se consultan tumbas con `github_verified = true` mediante las columnas públicas permitidas por RLS. |
| Moderación | Agente ADK que cada 20 minutos revisa contenido nuevo y lo aprueba, marca u oculta. Filtro sincrónico mínimo al publicar. |
| Idiomas | Inglés por defecto, español opcional, con selector persistente. |

**Cambio de acceso en H10:** H10 reemplaza el comportamiento original del MVP que permitía interacciones con sesiones anónimas. Crear una tumba sigue permitiendo sesión anónima; publicar velas, flores o comentarios requiere una cuenta GitHub no anónima en el mapa y en todas las superficies 2D existentes. La lectura pública de tumbas y comentarios no cambia.

### Fuera del MVP (no construir)

Seguidores, notificaciones, edición de tumbas, imágenes subidas por usuarios, panel de administración propio (se usa Supabase Studio), apelaciones de moderación, traducción automática del contenido de usuarios, más idiomas.

### Decisiones tomadas donde el enunciado no era explícito

| Decisión | Motivo |
|---|---|
| Next.js (App Router) + TypeScript estricto, desplegado en Vercel. | Encaja con `@supabase/ssr` y con el rol pedido; Vercel es el despliegue nativo de Next.js. |
| La creación de tumbas "sin cuenta" se implementa con **sesiones anónimas de Supabase Auth** protegidas con Cloudflare Turnstile. | Da un `auth.uid()` por visitante para RLS y límites anti-spam, sin pedir datos, y permite convertir la sesión en cuenta sin perder tumbas. H10 mantiene este flujo de creación, pero requiere GitHub para todas las interacciones. |
| El inicio de sesión es solo con **GitHub OAuth**. | El público son desarrolladores y evita guardar contraseñas. |
| Se agrega un campo **descripción** (máx. 500 caracteres) a la tumba. | El enunciado pide moderar descripciones y sin ella no se puede calcular la similitud de ideas. |
| **Causa de muerte** obligatoria como lista cerrada + nota libre opcional; **lo memorable** opcional. | Pedido del dueño del producto. La lista cerrada mantiene el dato conciso y traducible; lo memorable es opcional para no frenar la creación. |
| "Sus reacciones" en "Mis tumbas" = reacciones **recibidas** por las tumbas del usuario. | Es lo que motiva a retomar un proyecto. |
| Una vela y una flor por actor autenticado, por tumba y por día. | Mantiene los contadores significativos y limita el spam. Tras H10, el actor debe ser una cuenta GitHub no anónima. |
| La similitud de ideas usa **embeddings multilingües (Gemini) + pgvector**. | Detecta "recipe app" ≈ "app de recetas" entre idiomas; la similitud de texto no lo hace. |
| El usuario de GitHub escrito por el creador se muestra como texto no verificado, salvo que el creador inicie sesión con esa misma cuenta de GitHub. | Evita suplantaciones sin consultar ni guardar datos de perfil de GitHub. |
| Los cementerios públicos agrupan únicamente tumbas con `github_verified = true`; la marca se establece al crear la tumba con una identidad GitHub coincidente y se recalcula al sincronizar una cuenta. | Evita enlazar nombres escritos por terceros sin agregar tablas ni consultar la API de GitHub. La verificación es la registrada en cada tumba y no representa una consulta en vivo a GitHub. |
| El dueño con sesión de GitHub puede eliminar su tumba. | Es la mitigación mínima del riesgo de privacidad (sección 7). |
| Sin imágenes subidas por usuarios. | Moderar imágenes queda fuera del alcance; Storage se usa para las imágenes de compartir. |

---

## 2. Arquitectura y uso de Supabase

```
Navegador (Next.js)
  ├── lecturas ─────────────► Supabase Database (PostgREST, RLS)
  ├── realtime ─────────────► Supabase Realtime (Broadcast privado de DB, solo ids)
  ├── sesión ───────────────► Supabase Auth (anónima + GitHub)
  ├── velas/flores ─────────► RPC react() (SECURITY DEFINER)
  └── crear/comentar/compartir/eliminar ─► Supabase Edge Functions
                                              ├── Database (service role)
                                              ├── Storage (share-cards)
                                              └── Gemini (embeddings)

Supabase Cron (cada 20 min) ─► Edge Function moderation-sweep ─► Agente ADK (Gemini) ─► Database
```

| Función de Supabase | Uso significativo en el MVP |
|---|---|
| **Database** | Tumbas, comentarios, reacciones, registro de moderación, tickets de reclamo, pgvector para similitud, RLS en todas las tablas, triggers de contadores y de Realtime. |
| **Auth** | Sesiones anónimas con captcha, GitHub OAuth, vinculación de identidad anónima → GitHub, `auth.uid()` en todas las políticas. |
| **Realtime** | Broadcast privado desde triggers de base de datos a `graveyard` y `tomb:{id}`, con payload `{id}`. Las salas privadas `garden:<slug>` llevan el estado efímero de avatares de cuentas no anónimas. |
| **Storage** | Bucket `share-cards` con las imágenes de historia y vista previa; bucket `assets` con las fuentes que usa el generador. |
| **Edge Functions** | `tomb`, `comment`, `share-card`, `moderation-sweep`. Validación, límites, embeddings, generación de imágenes y el agente de moderación. |
| **Cron** (pg_cron + pg_net) | Dispara `moderation-sweep` cada 20 minutos y la limpieza diaria de usuarios anónimos sin contenido. |

---

## 3. Modelo de datos

Todas las tablas viven en el esquema `public` con RLS activado. Los nombres de tablas y columnas están en inglés.

El esquema vive en `supabase/migrations/` y está aplicado en el proyecto Supabase `aquiyace`. Los valores categóricos son **enums** de Postgres (4 bytes, validados por la base y tipados en `lib/database.types.ts`). Todos los textos se guardan recortados (`= btrim(...)`) y sin caracteres de control donde no hacen falta.

### 3.1 `tombs`

| Columna | Tipo | Reglas | Por qué |
|---|---|---|---|
| `id` | `uuid` PK | `gen_random_uuid()` | Identificador interno. |
| `slug` | `text` unique | `^[A-Za-z0-9_-]{10}$` (nanoid) | URL corta y no enumerable para compartir. |
| `owner_id` | `uuid` → `auth.users` | `on delete set null` | Dueño (anónimo o con GitHub). Nunca expuesto públicamente. |
| `project_name` | `text` | 2–80 caracteres | Nombre del proyecto. |
| `description` | `text` null | 1–500 caracteres | Qué era la idea; base de la similitud. |
| `memorable` | `text` null | 1–280 caracteres | **Lo memorable** del proyecto (epitafio), escrito por quien lo entierra. Se modera. |
| `death_cause` | enum `death_cause` | obligatorio: `lost_motivation`, `no_time`, `too_complex`, `no_users`, `no_money`, `better_alternative`, `technical_blocker`, `learned_enough`, `other` | **Causa de muerte** elegida por quien crea la tumba. Enum para que sea concisa, traducible y agregable. |
| `death_note` | `text` null | 1–280 caracteres | La causa en palabras propias (opcional). Se modera. |
| `github_username` | `text` | regex de usuario GitHub (1–39, alfanumérico y guiones simples) | Requerido por el enunciado. |
| `github_verified` | `boolean` | default `false` | `true` solo si el dueño inició sesión con esa cuenta de GitHub. |
| `repo_url` | `text` null | `^https://github\.com/<owner>/<repo>/?$` | Solo repos de GitHub, para la insignia. |
| `live_url` | `text` null | `https://`, ≤ 200, sin credenciales, sin IP ni `localhost` | Insignia "Sitio en vivo". |
| `design` | enum `tomb_design` | `arch`, `cross`, `celtic`, `old`, `obelisk`, `gothic`, `slab`; `classic` y `pixel` se conservan para tumbas existentes | Diseño de lápida (ver `DESIGN.md`). |
| `palette` | enum `tomb_palette` | `granite`, `marble`, `sandstone`, `slate`, `moss`, `dusk` | Paleta aprobada. |
| `locale` | enum `content_locale` | `en` o `es` | Idioma en que se escribió el contenido (para moderar y para `lang`). |
| `candle_count`, `flower_count` | `int` | ≥ 0 | Contadores desnormalizados para lectura barata. |
| `revival_count`, `same_idea_count` | `int` | ≥ 0 | Comentarios no ocultos con marca "merece continuar" / "yo también tuve esta idea". |
| `embedding` | `halfvec(768)` null | índice HNSW `halfvec_cosine_ops` | Similitud de ideas. `halfvec` ocupa la mitad que `vector` sin pérdida útil. Nunca expuesto. |
| `moderation_status` | enum `moderation_status` | `pending`, `approved`, `flagged`, `hidden` | Estado de moderación. |
| `moderation_attempts` | `smallint` | ≥ 0 | Reintentos del agente. |
| `moderation_lease_until` | `timestamptz` null | | Evita que dos ejecuciones revisen lo mismo. |
| `created_at` | `timestamptz` | `now()` | Fecha de entierro mostrada en la lápida. |

Un trigger `before insert` fuerza `moderation_status = 'pending'` y contadores en 0 aunque quien inserte (service role) envíe otra cosa.

Índices: listado público `(created_at desc, id desc) where moderation_status <> 'hidden'`; `(owner_id, created_at desc)` para "Mis tumbas" y el límite de frecuencia; cola `(created_at) where moderation_status = 'pending'`; HNSW sobre `embedding`.

### 3.2 `comments`

| Columna | Tipo | Reglas |
|---|---|---|
| `id` | `uuid` PK | |
| `tomb_id` | `uuid` → `tombs` | `on delete cascade` |
| `author_id` | `uuid` → `auth.users` | `on delete set null`; nunca expuesto |
| `display_name` | `text` null | ≤ 40; vacío se muestra como "Anonymous visitor" / "Visitante anónimo" |
| `body` | `text` | 1–500 caracteres |
| `encouragement` | `text` null | `keep_going`, `would_use`, `same_idea` |
| `locale` | `text` | `en` o `es` |
| `moderation_status`, `moderation_attempts`, `moderation_lease_until` | | igual que `tombs` |
| `created_at` | `timestamptz` | |

Por qué la marca va en el comentario y no aparte: el enunciado la asocia al comentario de aliento, y un trigger mantiene `revival_count` y `same_idea_count` en la tumba.

### 3.3 `reactions`

| Columna | Tipo | Reglas |
|---|---|---|
| `tomb_id` | `uuid` → `tombs` | `on delete cascade` |
| `actor_id` | `uuid` → `auth.users` | `on delete cascade` |
| `kind` | enum `reaction_kind` | `candle` o `flower` |
| `day` | `date` | `(now() at time zone 'utc')::date` |
| | | **PK** `(tomb_id, actor_id, kind, day)` |

Por qué: la clave primaria compuesta impone "una por día" en la base de datos y evita un id sustituto que no aporta nada. El trigger `after insert` incrementa el contador; los contadores son históricos y no se decrementan si se borra un usuario anónimo. Índice `(actor_id, day)` para el límite diario.

### 3.4 Tablas internas (sin acceso desde el cliente)

- `moderation_log(id, target_id, target, decision, category, confidence, model, reason, created_at)`: auditoría de cada decisión del agente. `category` es un enum con las categorías de `agent.md` más `mockery`, `profanity` y `max_attempts`. Se revisa desde Supabase Studio.
- `claim_tickets(anon_user_id PK, ticket_hash, expires_at)`: un ticket vigente por usuario anónimo; solo se guarda el SHA-256 (32 bytes) y se borra al canjearlo.

### 3.5 Privilegios de columna y RLS

Se revoca `select` sobre las tablas a `anon` y `authenticated` y se concede solo por columnas públicas. `owner_id`, `author_id`, `embedding`, `moderation_*` nunca son legibles por el cliente.

| Tabla | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `tombs` | `anon`, `authenticated`: `moderation_status <> 'hidden'` | ninguno (Edge Function `tomb`) | ninguno | ninguno (Edge Function `tomb`) |
| `comments` | `moderation_status <> 'hidden'` y tumba visible | ninguno (Edge Function `comment`) | ninguno | ninguno |
| `reactions` | cuentas `authenticated` no anónimas: `actor_id = auth.uid()` | ninguno (RPC `react`) | ninguno | ninguno |
| `moderation_log`, `claim_tickets` | denegado (política `using (false)`) | denegado | denegado | denegado |
| `storage.objects` (`share-cards`, `assets`) | buckets públicos por URL; sin listado | ninguno (service role) | ninguno | ninguno |

Con privilegios por columna, `select('*')` falla para los clientes: hay que listar las columnas.

Por qué las escrituras de texto pasan por Edge Functions y no por RLS directo: necesitan validación, límites de frecuencia, filtro previo, embeddings y generación de imágenes, que no caben en una política. Aun así, la base de datos aplica por su cuenta los límites (triggers) y las validaciones (checks), como defensa en profundidad.

### 3.6 Funciones RPC

La lógica privilegiada (`security definer`) vive en el esquema `private`, que la API REST no expone. En `public` hay envoltorios `security invoker` con la misma firma, que son los que se llaman por `/rest/v1/rpc/...`.

| Función | Quién | Qué hace |
|---|---|---|
| `react(p_tomb_id, p_kind)` | Cuenta `authenticated` no anónima | Verifica que la tumba sea visible, rechaza sesiones anónimas, aplica máximo 100 reacciones por actor y día, inserta con `on conflict do nothing` y devuelve `{inserted, candle_count, flower_count}`. |
| `similar_tombs(p_tomb_id, p_limit default 3)` | `anon`, `authenticated` | Devuelve `{similar_count, tombs[]}`: tumbas visibles con distancia coseno ≤ 0.18 (similitud ≥ 0.82, umbral calibrado en el hito 4) más las marcas "same idea". `null` si la tumba está oculta. |
| `my_tombs()` | `authenticated` no anónimo | Tumbas del usuario, incluidas las ocultas (con aviso), con contadores y número de comentarios visibles. |
| `sync_github_verification()` | `authenticated` no anónimo | Recalcula `github_verified` tras `linkIdentity`. |
| `create_claim_ticket()` | `authenticated` anónimo | Crea un ticket de un solo uso (15 min) y devuelve el valor en claro una vez. |
| `redeem_claim_ticket(p_ticket)` | `authenticated` no anónimo | Traspasa tumbas, comentarios y reacciones del usuario anónimo al actual y recalcula `github_verified`. |
| `claim_moderation_batch(p_limit)` | `service_role` | Pasa a `flagged` lo que falló 3 veces y toma con `for update skip locked` hasta N tumbas y N comentarios `pending`, con lease de 10 min. Incluye `memorable` y `death_note` en los textos a revisar. |
| `apply_moderation_decision(...)` | `service_role` | Aplica la decisión del agente y la registra en `moderation_log` en una sola transacción. |

Todas fijan `search_path = ''`. Los errores usan como mensaje una clave de i18n (`rate_limited`, `tomb_not_found`, `invalid_ticket`, ...).

### 3.7 Triggers

- Valores seguros y límites al insertar: 3 tumbas por hora por dueño y 10 comentarios cada 10 minutos por autor.
- Contadores: `reactions` → `candle_count`/`flower_count`; `comments` → `revival_count`/`same_idea_count` (se descuentan si el comentario se oculta).
- Realtime: Broadcast **privado** desde triggers con payload mínimo `{id}`. `tombs` emite `tomb_created`, `tomb_updated` (contadores o estado) y `tomb_removed` al tema `graveyard`. `comments` emite `comment_created`, `comment_updated` y `comment_removed` a `tomb:{tomb_id}`. El cliente vuelve a pedir la fila con RLS. Las salas `garden:<slug>` usan Presence y Broadcast para el estado efímero de avatares.

### 3.8 Tareas programadas y Storage

- `cleanup-anonymous-users` (pg_cron, diario 04:17 UTC): borra usuarios anónimos de más de 30 días sin tumbas ni comentarios.
- Buckets `share-cards` (PNG, ≤ 1 MB) y `assets` (TTF/OTF, ≤ 2 MB), públicos por URL y solo escribibles por el service role.

### 3.9 Verificación

- `supabase/tests/database/security.test.sql` (pgTAP, 30 pruebas): visibilidad, columnas privadas, escrituras denegadas, límites, tickets y validaciones.
- Asesor de seguridad de Supabase: 0 avisos.

---

## 4. Flujos principales

### 4.1 Crear una tumba sin cuenta

1. El visitante abre `/bury` (o `/es/bury`).
2. Completa el formulario con vista previa en vivo de la lápida (diseño y paleta). Elige la causa de muerte de una lista traducida (y puede contarla con sus palabras) y, si quiere, escribe lo memorable del proyecto, que se graba en la lápida como epitafio. El idioma del contenido toma por defecto el idioma de la interfaz.
3. Al enviar, si no hay sesión, el cliente ejecuta `signInAnonymously({ options: { captchaToken } })` con Turnstile.
4. El cliente llama a la Edge Function `tomb` (POST) con el JWT.
5. La función: valida con zod; rechaza si el usuario tiene ≥ 3 tumbas en la última hora; aplica el filtro previo (lista de bloqueo en/es); genera `slug`; calcula el embedding (si falla, queda `null` y el barrido lo completa); marca `github_verified` si la sesión está vinculada a GitHub con el mismo usuario e inserta con `moderation_status = 'pending'`. Crear la tumba no depende del generador gráfico; `share-card` renderiza y guarda cada variante cuando se solicita.
6. El trigger emite Broadcast a `graveyard`; la tumba aparece en vivo para todos.
7. Redirección a `/t/{slug}` con un aviso: "Sign in with GitHub to keep your tombs on any device."

Errores visibles y traducidos: validación, límite alcanzado, contenido rechazado por el filtro, fallo de red con reintento.

### 4.2 Interactuar

- **Vela / flor**: los botones del mapa y de las superficies 2D requieren una cuenta GitHub no anónima; una sesión anónima recibe el flujo de inicio de sesión. `rpc('react')` vuelve a verificarlo, aplica actualización optimista y, si `inserted = false`, revierte y muestra "You already lit a candle here today".
- **Comentario**: los formularios del mapa y de las superficies 2D requieren una cuenta GitHub no anónima. La Edge Function `comment` vuelve a verificarla, valida con zod, aplica ≤ 10 comentarios / 10 min por actor, filtro previo y máx. 1 enlace; inserta `pending` y emite solo el id a `tomb:{id}`. La lectura de tumbas y comentarios sigue siendo pública según RLS.
- **Ideas similares**: el detalle de la tumba llama a `similar_tombs` y muestra "N people had a similar idea" (tumbas similares + marcas "same idea") con enlaces a hasta 3 tumbas y la frase "Maybe it's time to bring it back."
- **Realtime**: el listado se suscribe al canal privado `graveyard`; el detalle, además, a `tomb:{id}`. Sus políticas permiten recibir los eventos públicos de lectura, pero solo el servidor puede emitirlos. Los ids recibidos se agrupan (300 ms) y se piden por REST.

### 4.3 Iniciar sesión

1. "Sign in with GitHub" en la cabecera.
2. Si la sesión actual es anónima: `linkIdentity({ provider: 'github' })` (requiere activar *manual linking*). El `uid` se conserva y las tumbas también.
3. Si GitHub responde que esa identidad ya pertenece a otro usuario: el cliente llama a `create_claim_ticket()`, guarda el ticket en `sessionStorage`, inicia sesión con `signInWithOAuth` y, al volver a `/auth/callback`, llama a `redeem_claim_ticket(ticket)` y borra el ticket.
4. En ambos casos se recalcula `github_verified` comparando `github_username` con `identity_data->>'user_name'` de la identidad GitHub. No se guarda ningún otro dato de GitHub.
5. `/me` muestra "Mis tumbas" vía `my_tombs()`: contadores recibidos, últimos comentarios visibles, estado de moderación propio y botón "Delete tomb" (Edge Function `tomb`, DELETE, que también borra las imágenes de Storage).

### 4.4 Cambiar idioma

- `next-intl` con `localePrefix: 'as-needed'`: inglés en `/`, español en `/es`.
- El selector de la cabecera cambia la ruta, guarda la cookie `NEXT_LOCALE` y actualiza `<html lang>`.
- El contenido de usuarios no se traduce; se renderiza con `lang` igual al `locale` con que se escribió.

### 4.5 Compartir

1. Botón "Share" en el detalle.
2. El cliente pide a la Edge Function `share-card` la imagen `story` en el idioma actual. La función devuelve la URL pública si ya existe en `share-cards/{tomb_id}/story-{locale}.png`; si no, la genera con `@vercel/og` (lápida, nombre, descripción recortada, fecha de entierro, `aquiyace` + slug), la sube y devuelve la URL.
3. Si `navigator.canShare({ files })`: Web Share con el archivo (historias de Instagram, WhatsApp, etc.). Si no: descarga del PNG + copiar enlace.
4. `/t/{slug}` declara `og:image` con `share-cards/{tomb_id}/og-{locale}.png`; la variante se genera bajo demanda y queda cacheada en Storage.
5. Las imágenes no incluyen contadores, para no quedar desactualizadas. Se borran si la tumba se oculta o se elimina.
6. Al preparar la imagen se genera también un texto breve y bilingüe para la publicación. El creador puede editarlo, copiarlo o incluirlo al compartir la imagen; el texto incluye el enlace canónico de la tumba.

### 4.6 Cementerios públicos

Los nombres de GitHub no verificados se muestran como texto y no enlazan a un perfil. Los verificados enlazan a `/u/[username]`, una página localizada que reúne tumbas visibles con ese nombre y `github_verified = true`. La lectura usa las columnas públicas existentes bajo RLS; no consulta `owner_id`, UUID de Auth, correos ni metadatos privados. La marca de verificación refleja el estado guardado en la tumba y se recalcula cuando la cuenta se sincroniza. Si no hay tumbas públicas verificadas, la ruta responde como no encontrada.

---

## 5. Moderación cada 20 minutos

### 5.1 Capas

1. **Filtro sincrónico** (Edge Functions `tomb` y `comment`): lista de bloqueo normalizada en/es, límite de enlaces y de frecuencia. Rechaza al instante lo evidente.
2. **Barrido del agente** (cada 20 min): revisa todo lo `pending` y decide `approve`, `flag` o `hide`.
3. **Revisión humana**: lo `flagged` y el `moderation_log` se revisan en Supabase Studio.

El contenido `pending` es visible mientras espera revisión: así el cementerio se siente vivo en tiempo real. La ventana de exposición máxima (~20 min) se acota con la capa 1.

### 5.2 Programación

```sql
select cron.schedule(
  'moderation-sweep',
  '*/20 * * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/moderation-sweep',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'publishable_key'),
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'moderation_cron_secret')
    ),
    body    := '{}'::jsonb
  );
  $$
);
```

La función rechaza cualquier llamada sin `x-cron-secret` válido.

### 5.3 Ejecución

1. `claim_moderation_batch(200)` toma tumbas y comentarios pendientes con lease.
2. Se arma un lote por cada 25 elementos, como JSON con `id`, `type`, `fields` (texto) y `locale`.
3. Un **agente ADK** (`LlmAgent` de `@google/adk` para TypeScript, modelo Gemini Flash configurable con `MODERATION_MODEL`) recibe la política de contenido (sección 5 de `agent.md`) y devuelve, con esquema de salida estricto: `{ id, type, decision, category, confidence, reason }`.
4. **El agente decide; el código aplica.** El agente no tiene herramientas ni acceso a la base de datos. La función valida la salida y aplica:
   - `hide` si la categoría es prohibida con `confidence ≥ 0.8`.
   - `flag` si `0.5 ≤ confidence < 0.8`, o si es lenguaje inapropiado sin un blanco concreto, o burla leve hacia el proyecto.
   - `approve` en el resto.
5. Por cada decisión: actualiza `moderation_status`, escribe en `moderation_log`, y si es `hide` dispara el Broadcast `removed` y borra las imágenes de compartir.
6. Completa embeddings que falten.
7. Si el modelo falla, el lease expira y el elemento se reintenta en el siguiente barrido. Al tercer fallo pasa a `flagged`.

**Prompt injection:** el contenido de usuario se envía solo como datos JSON delimitados, y la instrucción del agente ordena ignorar cualquier instrucción contenida en ellos. Una salida que no cumple el esquema se descarta completa.

**Presentación:** `flagged` se muestra colapsado con el aviso "This message was flagged for review" y la opción de expandirlo; `hidden` no se muestra (el dueño lo ve en `/me` con el aviso "Hidden by moderation").

**Compatibilidad:** si en el hito 7 `@google/adk` no funciona en el runtime Deno de Edge Functions, el agente ADK se despliega en Python en Cloud Run y `moderation-sweep` lo invoca por HTTP con un secreto compartido. El resto del diseño no cambia.

---

## 6. Hitos antes de publicar

Cada hito termina con `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build` en verde, y con push a la rama del hito y PR a `main`.

| # | Hito | Criterios de aceptación verificables |
|---|---|---|
| H0 | Base del repositorio | Next.js + TS estricto + pnpm + ESLint + Prettier + `next-intl`. `/` en inglés y `/es` en español renderizan. `agent.md` y este plan en el repo. CI de GitHub Actions corre lint, typecheck, test y build. Supabase CLI inicializado (`supabase/`). |
| H1 | Base de datos | Migraciones de las secciones 3.1 a 3.7 aplican desde cero con `supabase db reset`. Pruebas pgTAP: `anon` no lee filas `hidden`; no lee `owner_id`, `author_id` ni `embedding`; no inserta en ninguna tabla; `react` respeta el límite diario. `get_advisors` (security) sin avisos. |
| H2 | Crear tumba | Un visitante sin cuenta crea una tumba en ≤ 3 pasos. Los 7 diseños × 6 paletas se ven y pasan la prueba de contraste. Datos inválidos muestran error traducido. La cuarta tumba en una hora es rechazada. |
| H3 | Cementerio en tiempo real | Con dos navegadores abiertos, una tumba creada en uno aparece en el otro en < 3 s sin recargar. La búsqueda, los filtros y las tres vistas funcionan sobre el listado; la vista elegida se recuerda. Una tumba ocultada por moderación desaparece en vivo. Prueba automatizada: un mensaje Broadcast falso con un `id` inexistente no muestra nada. Al conectarse el primer cliente se comprueba que `realtime.messages` recibe los mensajes de los triggers. |
| H4 | Interacciones | El MVP original validó los contadores en vivo, la segunda vela diaria y los comentarios usando sesiones anónimas. Tras H10, esas mismas acciones requieren una cuenta GitHub no anónima; RPC `react` y Edge Function `comment` rechazan sesiones anónimas. Comentarios con marca incrementan `revival_count`/`same_idea_count`. Con un conjunto semilla de 20 ideas (en/es), `similar_tombs` encuentra los pares equivalentes entre idiomas; el umbral queda documentado. La lectura pública no requiere cuenta. |
| H5 | Cuentas | Tumba creada anónimamente sigue en `/me` tras vincular GitHub (camino `linkIdentity`) y tras el camino del ticket. `github_verified` se activa solo si coincide el usuario. Eliminar borra la fila y los archivos de Storage. |
| H6 | Compartir | La imagen de historia mide 1080×1920 y la de vista previa 1200×630, en ambos idiomas. El enlace compartido muestra la vista previa en un validador de Open Graph. En escritorio sin Web Share se ofrece descarga + copiar enlace. |
| H7 | Moderación | El cron aparece en `cron.job` y se ejecuta cada 20 min. Con un conjunto de prueba (odio, spam, doxxing, burla leve, aliento normal en en/es) las decisiones coinciden con lo esperado en ≥ 90 %; todo queda en `moderation_log`. Lo oculto desaparece en vivo de otros navegadores. Una llamada sin `x-cron-secret` recibe 401. |
| H8 | Preparación para publicar | axe sin violaciones *serious* ni *critical* en `/`, `/bury`, `/t/[slug]`, `/me` en ambos idiomas. Prueba de claves i18n: `en.json` y `es.json` tienen exactamente las mismas claves. Navegación completa por teclado. `prefers-reduced-motion` desactiva animaciones de llama. Ningún secreto en el bundle del cliente (búsqueda de `service_role`, `sb_secret_`, `GEMINI`). Políticas de privacidad y de contenido publicadas en ambos idiomas. |
| H9 | Publicaciones y cementerios | La vista de compartir presenta texto editable en inglés y español, lo copia con el enlace canónico y lo incluye en Web Share. "Mis tumbas" muestra una lápida visual, estado y ofrendas por proyecto. Un fantasma decorativo aparece al pasar el cursor o al enfocar una tumba, es accesible como decoración y queda estático con movimiento reducido. Los perfiles solo muestran tumbas verificadas y visibles a través de las columnas públicas existentes bajo RLS; no revelan datos privados. Las pruebas existentes de RLS siguen excluyendo tumbas ocultas y columnas privadas. |

---

## 7. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Contenido de odio, acoso o dañino | Daña a personas y al tono de la comunidad | Filtro sincrónico + agente cada 20 min + revisión humana de lo marcado. Payloads de Realtime sin texto. Política de contenido publicada. |
| Ventana de 20 min con contenido sin revisar | Exposición temporal | Filtro sincrónico; `hide` se propaga en vivo; los enlaces llevan `rel="nofollow ugc noopener noreferrer"`. |
| Spam de velas y flores | Contadores sin sentido | Cuenta GitHub no anónima para interactuar, una reacción de cada tipo por tumba y día en BD y máximo 100 por actor y día en `react`. El captcha y el límite de altas anónimas protegen la creación de tumbas. |
| Spam de tumbas y comentarios | Ruido y enlaces maliciosos | Límites por actor en Edge Functions, máximo 1 enlace por comentario, `live_url` solo `https` sin IP ni credenciales, categoría `spam` en el agente. |
| Suplantación de usuarios de GitHub | Atribuir un proyecto a otra persona | Usuario mostrado como no verificado salvo coincidencia con la identidad GitHub del dueño; categoría `impersonation`. |
| Privacidad de datos de GitHub | Guardar más de lo necesario | Solo se guarda el `user_name` escrito o vinculado; no se consulta la API de GitHub, ni avatares, ni correos. `owner_id`/`author_id` no expuestos. Eliminación de tumba por el dueño. |
| Acumulación de usuarios anónimos | Datos personales innecesarios | Cron diario que borra usuarios anónimos de más de 30 días sin tumbas ni comentarios. |
| Prompt injection al moderador | El contenido manipula la decisión | Datos delimitados, salida con esquema estricto, agente sin herramientas, umbrales aplicados por código. |
| Costo de Gemini | Gasto imprevisto | Lotes de 25, modelo Flash, embeddings solo al crear; límite de gasto en Google Cloud. |
| Fuga de secretos | Compromiso total | Clave secreta y `GEMINI_API_KEY` solo como secretos de Edge Functions; comprobación del bundle en H8. |

---

## 8. Hito posterior al MVP: jardín conmemorativo HD-2D

El jardín se añade al cementerio público en cuadrícula, lista y detalle. Reutiliza las tumbas existentes como fuente de verdad. Las reacciones y los comentarios del jardín y del cementerio 2D requieren una cuenta de GitHub vinculada. La creación de tumbas sigue disponible para las sesiones anónimas.

### 8.1 Experiencia y renderizado

- Ruta localizada `/garden` y `/es/garden`. Una página de servidor comprueba las claims con `supabase.auth.getClaims()` y confirma con `getUser()` que la cuenta tiene una identidad GitHub antes de entregar el mapa.
- Three.js y React Three Fiber renderizan terreno y lápidas en 3D con texturas nítidas, luces de ambiente y sprites 2D que miran hacia la cámara. Cargar el lienzo en el cliente y reservar HTML para los controles, las instrucciones y las interacciones.
- La escena ocupa toda la ventana. La barra superior incluye un acceso al cementerio sin avatar, la selección de jardín y el acceso al tour. El tour explica cómo caminar y cómo leer y dejar ofrendas al acercarse a una tumba.
- El jugador camina con teclado o controles táctiles; combinar dos direcciones permite andar en diagonal. La cámara acompaña al personaje y apunta a su posición actual para mantenerlo centrado. La simulación local lo mantiene dentro del terreno y la acción de proximidad abre los datos de la tumba. La vista sin avatar permite seguir moviendo la cámara y leyendo las tumbas. Los sprites usan poses alternas de pasos y respetan `prefers-reduced-motion`.
- Cada visitante puede elegir entre ocho combinaciones de chaqueta y accesorio. La selección se guarda localmente y se comparte como un índice visual en Presence, sin nombres, fotos ni datos del perfil. Los saludos efímeros de una lista permitida incluyen saludo, corazón, flor y destellos, cada uno con una animación propia. No hay chat libre.
- Al dejar una flor, el mapa confirma la acción y dibuja un ramo pixelado más visible junto a la lápida. El ramo crece ligeramente según la cantidad acumulada.
- El ambiente comparte una hora de referencia (`America/El_Salvador`), cambia por hora y estación, y elige lluvia diaria estable por sala. No consulta ubicación ni un servicio meteorológico; quienes visitan la misma sala ven el mismo ciclo ambiental.

### 8.2 Parcelas y tumbas existentes

- `tombs` sigue siendo la fuente de verdad para nombre, diseño, paleta, dedicatoria, causa, fecha y ofrendas.
- Agregar `graveyard_plots` con una relación uno a uno por tumba y columnas `tomb_id`, `slot_index`, `plot_x`, `plot_z` y `rotation`. Una migración asigna parcelas a las tumbas existentes en orden determinista y conserva su posición; la creación de tumbas nuevas reserva la siguiente parcela libre de forma atómica. Una tumba moderada como `hidden` deja de mostrarse, pero su parcela no se reasigna a otra tumba.
- La tabla activa RLS en la misma migración, no permite escrituras directas del cliente y solo deja leer ubicaciones a cuentas no anónimas para tumbas visibles. Las consultas usan columnas explícitas.
- `garden_rooms(slug, name_en, name_es, sort_order, enabled)` ofrece instancias distintas del mismo catálogo. Inicialmente, Sendero de los faroles, Arboleda de los sauces y Camino de luna. Los visitantes de cada sala se ven entre sí, y las ofrendas quedan asociadas a la tumba compartida.

### 8.3 Acceso y tiempo real

- El proveedor sigue siendo Supabase Auth con GitHub OAuth. Comprobar las claims y la identidad GitHub en la ruta de servidor y, como defensa en profundidad, `is_anonymous = false` en RLS, RPC `react` y Edge Function `comment`. Mantener GitHub como único proveedor permanente habilitado en Supabase Auth; el rol `authenticated` por sí solo no basta, porque también lo usan las sesiones anónimas.
- Velas y flores reutilizan `reactions` y `react`; las notas reutilizan `comments` y la Edge Function `comment`, con sus límites y moderación. No se introduce un sistema de mensajes paralelo. En el mapa no se anuncia ni se difunde texto de usuario por Realtime.
- Supabase Realtime transporta los avatares por WebSocket en el canal privado `garden:<slug>`. Las políticas RLS de `realtime.messages` exigen una cuenta no anónima y una sala habilitada. Presence registra quién está conectado y su índice de apariencia permitido. Broadcast envía posición (`x`, `z`), dirección y emotes cerrados (`wave`, `heart`, `flower`, `sparkles`); la frecuencia se adapta al número de participantes para limitar el fan-out a unos 20 eventos por segundo por sala. La interfaz interpola el movimiento entre actualizaciones. El cliente acepta solo las claves, tipos y rangos previstos, ya que Supabase comprueba los permisos por extensión al autorizar el acceso al canal.
- Las posiciones no se escriben en PostgreSQL y desaparecen al salir. Los eventos actuales de base de datos para tumbas y comentarios conservan su payload `{id}`; el cliente vuelve a leer el registro bajo RLS. No se exponen UUID de usuario ni identificadores de GitHub en los mensajes de movimiento.
- `agent.md` permite expresamente esta excepción acotada para mensajes de avatar tipados, pequeños, temporales y privados; la regla de payload `{id}` se mantiene para los Broadcast originados en triggers de base de datos.

### 8.4 Encuentros

- `map_event_zones` asigna a una sala círculos y rectángulos en las coordenadas `x,z` de las parcelas. La configuración define la probabilidad por cada 20 unidades de mundo y el tiempo de espera tras un encuentro. `map_event_definitions` añade textos curados en ambos idiomas, peso de selección, duración y clave opcional de recurso visual.
- El motor toma dos posiciones confirmadas del personaje y mide la longitud del segmento que queda dentro de la zona. Para ese tramo de longitud `d`, la probabilidad es `1 - (1 - r)^(d / 20)`, donde `r` es la probabilidad configurada. Detenerse o reaparecer no cuenta como distancia.
- Cuando se activa una zona, el motor elige un evento según su peso y favorece una variante distinta de la anterior cuando está disponible. Una espera general evita encuentros simultáneos y cada zona tiene su propia pausa. La bruma, las luciérnagas, los personajes amistosos y los mensajes se muestran localmente. Algunas visitas fantasmales existentes pueden convertirse en una escena de recuerdo o una presencia que observa una lápida cercana, con texto amable y sin sustos. Si más adelante se guarda progreso narrativo, una Edge Function validará la cuenta y la espera de forma independiente.

### 8.5 Rendimiento, moderación y accesibilidad

- Compartir geometrías y materiales entre elementos repetidos y limitar los efectos a la zona visible. Mantener resolución y sombras moderadas en móviles; lluvia como capa ligera y hojas o pétalos como pocas instancias; pausar partículas con movimiento reducido. Usar un directorio HTML como alternativa cuando no se pueda iniciar la escena. El límite de fan-out se calcula por sala; confirmar el consumo agregado y el plan de Realtime del proyecto antes de abrir las salas a mucha concurrencia.
- Paginar la lectura de tumbas en el servidor y pasar a consultas espaciales por área cuando crezca el catálogo. Mantener pequeños los mensajes de posición, limpiar canales al cambiar de sala y recuperar la presencia al reconectar. Medir consumo y fluidez con el volumen de usuarios objetivo antes de fijar límites de sala.
- Mantener las reglas de tono de `agent.md`: sin iconografía religiosa ni motivos macabros. Los gestos son una enumeración cerrada; no se admiten texto, enlaces, imágenes subidas ni acciones que bloqueen o acosen a otros visitantes. Las notas conservan la moderación existente y la visibilidad de `flagged`/`hidden` definida en la sección 5.
- Toda acción de mapa funciona con teclado y táctil; incluir alternativa HTML accesible para localizar y abrir tumbas, foco visible, objetivos táctiles amplios y soporte para `prefers-reduced-motion`. Si la escena interactiva no se puede iniciar, ofrecer esa alternativa en vez de bloquear el acceso al contenido.

### 8.6 Criterios de aceptación de H10

1. Cada sala muestra una vez las tumbas visibles que ya estaban en la base. Una tumba nueva recibe una parcela libre y las existentes conservan su lugar.
2. Una cuenta de GitHub puede entrar en una sala habilitada. RLS rechaza el acceso de las sesiones anónimas al mapa, sus tablas y sus canales privados. La RPC y Edge Function rechazan sus reacciones y notas. La lectura pública y la creación de tumbas siguen disponibles.
3. Dos cuentas en navegadores distintos se ven en la misma sala y se pueden saludar. Al cambiar de sala o desconectarse, dejan de verse. El tráfico de posición no crea ni actualiza filas persistentes.
4. Las velas, flores y notas mantienen los límites, la visibilidad y el flujo de moderación existentes. Ningún canal de avatares contiene texto libre, UUID, correo, nombre real ni perfil de GitHub.
5. La escena llena la pantalla en móvil y escritorio. La vista superior permite volver al cementerio sin avatar, cambiar de sala y reabrir el tour. Las tumbas se pueden recorrer y activar con teclado y táctil, se respeta el movimiento reducido y el directorio funciona si la escena interactiva no está disponible.
6. Los encuentros aparecen durante el recorrido dentro de las zonas y respetan el tiempo de espera. El contador de fotogramas no interviene en la probabilidad.
7. La evaluación de rendimiento usa un objetivo de 30 FPS en el móvil de referencia y 60 FPS en escritorio con un volumen acordado de tumbas y visitantes.

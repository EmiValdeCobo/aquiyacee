# Aquí Yace

> *Here lie the ideas that are waiting for someone.*
> *Aquí yacen las ideas que esperan a alguien.*

**Aquí Yace** es un cementerio digital de proyectos abandonados: apps, startups, side projects y herramientas open source. Cada proyecto recibe una lápida con su nombre, sus años de vida, su causa de muerte y quién lo "mató". Cualquiera puede visitar y leer las tumbas; para dejar una vela, una flor o un mensaje de aliento se necesita iniciar sesión con GitHub.

![Cementerio en escritorio](docs/screenshots/graveyard-desktop.png)

<p align="center">
  <img src="docs/screenshots/graveyard-mobile.png" alt="Cementerio en móvil" width="300">
</p>

---

## Por qué nació

Casi todas las personas que construyen software tienen una carpeta llena de proyectos que nunca terminaron. Se abandonan en silencio, con algo de culpa, y nadie se entera de que existieron.

Aquí Yace convierte ese abandono en comunidad. Enterrar un proyecto aquí es darle un cierre digno y, al mismo tiempo, una segunda oportunidad: quien lo dejó descubre que a otras personas les importa, que otras tuvieron la misma idea, y que quizá valga la pena retomarla. Un proyecto abandonado no es un fracaso: es una idea que espera.

El tono es respetuoso y cálido. Hay ironía, pero nunca burla hacia quien construyó el proyecto.

## Qué hace

| Función | Descripción |
|---|---|
| **Enterrar un proyecto** | Sin cuenta: nombre, usuario de GitHub, descripción, causa de muerte, lo memorable, enlaces al repo o al sitio, diseño de lápida y paleta. |
| **Mapa conmemorativo** | Mapa isométrico 2.5D con las tumbas existentes, navegación por teclado o controles táctiles y avatares de visitantes conectados. Requiere iniciar sesión con GitHub. |
| **Velas y flores** | Una de cada una por cuenta, por tumba y por día. Contadores públicos en tiempo real. Requiere iniciar sesión con GitHub. |
| **Mensajes de aliento** | Comentarios con marcas como "Esta idea merece continuar" o "Yo la usaría". Requiere iniciar sesión con GitHub. |
| **Ideas similares** | Detecta proyectos parecidos entre idiomas ("recipe app" ≈ "app de recetas") con embeddings y pgvector. |
| **Compartir** | Imagen vertical para historias (1080×1920) y vista previa para redes (1200×630). |
| **Mis tumbas** | Con GitHub ves las reacciones que recibieron tus proyectos y las conservas entre dispositivos. |
| **Moderación** | Un agente revisa el contenido nuevo cada 20 minutos y lo aprueba, marca u oculta. |
| **Idiomas** | Inglés por defecto (`/`) y español (`/es`). |

## Estado del proyecto

El repositorio contiene:

- `index.html`: prototipo visual navegable que aparece en las capturas.
- `app/` y `components/`: aplicación Next.js, feed y detalle de tumbas, y mapa conmemorativo `/garden` (`/es/garden` en español).
- `supabase/migrations/`: esquema de base de datos, seguridad (RLS), funciones, storage y cron.
- `supabase/tests/`: pruebas pgTAP de seguridad.
- `lib/database.types.ts`: tipos de TypeScript generados del esquema.
- `docs/PLAN.md`, `agent.md`, `DESIGN.md`: plan, guía de desarrollo y guía de diseño.

El mapa reutiliza las tumbas guardadas como fuente de verdad. La ubicación de cada tumba es persistente; las posiciones y gestos de avatares se transmiten de forma efímera por Supabase Realtime. El plan de producto y arquitectura está en [`docs/PLAN.md`](docs/PLAN.md).

## Stack

Next.js (App Router) + React + TypeScript · SVG/CSS isométrico 2.5D · Supabase (Database, Auth, Realtime/WebSockets, Storage, Edge Functions, Cron) · pgvector · next-intl · zod · Cloudflare Turnstile · Google ADK + Gemini · Vercel · pnpm.

---

## Uso local

### Requisitos

- [Git](https://git-scm.com/)
- [Node.js](https://nodejs.org/) 20 o superior y [pnpm](https://pnpm.io/) (`npm i -g pnpm`)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (para Supabase local)
- [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)

### 1. Clonar

```powershell
git clone <url-del-repo> aquiyace
cd aquiyace
```

### 2. Ver el prototipo

El prototipo es un solo archivo HTML. Ábrelo directamente en el navegador o sírvelo:

```powershell
npx serve .
```

Luego visita `http://localhost:3000`.

### 3. Levantar la base de datos local

Con Docker abierto:

```powershell
supabase start
```

```powershell
supabase db reset
```

`db reset` aplica todas las migraciones de `supabase/migrations/`. Al terminar, `supabase status` muestra la URL de la API, la clave publicable y Supabase Studio (normalmente `http://localhost:54323`).

### 4. Correr las pruebas de la base de datos

```powershell
supabase test db
```

### 5. Regenerar los tipos (tras cambiar el esquema)

```powershell
supabase gen types typescript --local > lib/database.types.ts
```

Los cambios de esquema se hacen siempre con una migración nueva (`supabase migration new <nombre>`); nunca se edita una migración ya aplicada.

---

## Configuración

Crea un `.env.local` en la raíz (nunca lo subas al repo):

| Variable | Dónde | Pública |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `.env.local` / Vercel | Sí |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `.env.local` / Vercel | Sí |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | `.env.local` / Vercel | Sí |
| `NEXT_PUBLIC_SITE_URL` | `.env.local` / Vercel | Sí |
| `GEMINI_API_KEY`, `MODERATION_MODEL` | `supabase secrets set` | No |
| `MODERATION_CRON_SECRET` | `supabase secrets set` + Supabase Vault | No |
| Secreto de Turnstile, client secret de GitHub | Panel de Supabase → Auth | No |

En local, los valores de Supabase salen de `supabase status`. Para iniciar sesión con GitHub, crea una OAuth App en GitHub con callback `http://localhost:54321/auth/v1/callback` y configúrala en Auth.

## Documentación

- [`docs/PLAN.md`](docs/PLAN.md): alcance, arquitectura y modelo de datos.
- [`agent.md`](agent.md): reglas de desarrollo, tono, stack y flujo de git.
- [`DESIGN.md`](DESIGN.md): paleta, tipografía y principios visuales.
- [`docs/LEGAL.md`](docs/LEGAL.md): licencias, marca, contenido de usuarios y pendientes legales.

## Licencia

El código está bajo la [licencia MIT](LICENSE). El nombre "Aquí Yace", el logo y los íconos no están incluidos en esa licencia. Las dependencias y fuentes de terceros conservan sus propias licencias: ver [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

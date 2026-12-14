# Third-party notices / Avisos de terceros

Aquí Yace uses the following third-party material. Each keeps its own license.
Aquí Yace usa el siguiente material de terceros. Cada uno conserva su licencia.

## Fonts / Fuentes

| Asset | License | File |
|---|---|---|
| Pixelify Sans | SIL Open Font License 1.1 | [`public/fonts/OFL-Pixelify-Sans.txt`](public/fonts/OFL-Pixelify-Sans.txt) |

The OFL allows bundling and serving the font with the app. It must not be sold on its own, and the license file must stay next to it.

## npm dependencies (production) / Dependencias npm (producción)

Inventory generated with `pnpm licenses list --prod` on 2026-12-13. All licenses are permissive; none is copyleft (GPL/AGPL) for the code we ship.

| License | Packages | Examples |
|---|---|---|
| MIT | 101 | next, react, react-dom, three, @react-three/fiber, zod, next-intl |
| Apache-2.0 | 11 | @supabase/*, @swc/*, @dimforge/rapier3d-compat |
| ISC | 5 | semver, lru-cache, picocolors |
| BSD-3-Clause | 3 | intl-messageformat, ieee754, source-map-js |
| 0BSD | 1 | tslib |
| CC-BY-4.0 | 1 | caniuse-lite (build-time browser data) |
| Apache-2.0 AND LGPL-3.0-or-later | 1 | @img/sharp-win32-x64 (libvips binary used by Next.js image optimisation; dynamically linked, unmodified) |

Notes:

- **Apache-2.0**: keep the packages' `LICENSE`/`NOTICE` files (pnpm does this inside `node_modules`). Required attribution is satisfied by this file.
- **LGPL-3.0 (libvips via sharp)**: we use it unmodified as a separate shared library. If it is ever modified or statically linked, we must publish those changes.
- **CC-BY-4.0 (caniuse-lite)**: data © caniuse.com contributors, used under CC BY 4.0.

Regenerate the full list at any time:

```powershell
pnpm licenses list --prod
```

Re-run it whenever a dependency is added, and check that no GPL/AGPL/SSPL package appears.

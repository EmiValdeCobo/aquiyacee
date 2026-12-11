# Aquí Yace — Design guide

The source of truth for how Aquí Yace looks, reads and behaves. Read it before changing any screen.

## 1. What it is and who it's for

**Aquí Yace** is a cemetery for dead projects: apps, startups, side projects, open-source tools. Each project gets a headstone, a cause of death, the person who "killed" it, and a place where others light candles, leave flowers and write condolences.

**Audience: people aged 18 to 40.** They build, use or remember digital products: students, developers, designers, founders, people who work in tech, and people who grew up with the internet.
- They know memes, dark humor and internet culture. Irony works; cringe doesn't.
- Most of them use a phone, and they share in stories (Instagram, TikTok, X). Every grave must look good as a 9:16 screenshot.
- They spot generic AI-made pages straight away. Generic design costs trust.
- Many are bilingual. **English is the primary language, Spanish is second.**

**The page's main job:** make someone stop at a grave, feel something (a laugh or nostalgia), leave an offering, and share it.

## 2. Principles

1. **The headstone is the hero.** Text supports the stone and never competes with it. The grid shows only: the stone, the name, the years, who killed it, and the offerings.
2. **One memorable thing: the candlelight.** The flickering flame is the only motion that plays without the user doing anything. Everything else stays still and quiet.
3. **The whole ground is grass.** No flat black or grey backgrounds. Panels are translucent dark green over the grass.
4. **Respectful irony.** Copy can be funny ("Nine lives. Zero liquidity.") but never mocks the people who built the project.
5. **Every action answers back.** A candle you lit glows more. A sent comment appears straight away. A downloaded image shows "Image downloaded".

## 3. Color palette

All colors live as CSS variables in `:root`. Don't hardcode hex values in components.

| Group | Token | Hex | Use |
|---|---|---|---|
| Grass | `--grass-deep` | `#18261A` | Shadows, darkest ground |
| | `--grass-dark` | `#22361F` | Grass blades, vignette |
| | `--grass` | `#2F4A2A` | Page base |
| | `--grass-light` | `#4E6B3E` | Blades, highlights |
| | `--moss` | `#6F8A4F` | Moss on headstones (ties stone to grass) |
| New stone | `--stone-light` | `#C3C0B4` | Lit face |
| | `--stone` | `#99968A` | Body |
| | `--stone-dark` | `#6A675E` | Edges, carved lines |
| | `--stone-shadow` | `#3A3934` | Deep shadow |
| | `--engrave` | `#2B2A26` | Text carved into stone |
| Old stone | `--old-light` / `--old` / `--old-dark` | `#9C9A86` / `#7A7866` / `#55533F` | Weathered, greenish headstones |
| Marble | `--marble` / `--marble-dark` | `#DCD8CC` / `#A9A498` | Crosses, obelisks, titles, active controls |
| Offerings | `--wax` | `#EFE6CF` | Candle body |
| | `--candle` | `#F2B84B` | Flame, primary button, focus ring, accents |
| | `--flower` / `--flower-soft` | `#D9667A` / `#F0A3B0` | Flowers, "killed by" username |
| | `--stem` | `#3F6B35` | Flower stems |

Rules:
- **Gold (`--candle`) is the only warm accent.** Use it for the one primary action on a screen, focus and offerings. Never as decoration.
- Pink (`--flower-soft`) is used only for the killer's @username and flowers.
- Stones are warm, slightly green greys, so they belong on the grass. A new stone color must pass a check: does it look right against `--grass`?
- Text on panels: `--text #ECE8DC`, secondary `--muted #AEB2A0`. Keep a contrast of at least 4.5:1.

## 4. Typography

| Role | Typeface | Notes |
|---|---|---|
| Engraving, titles, epitaphs | **IM Fell English** (+ SC for "R.I.P.") | Looks carved and printed. Use only for things written *on* or *about* the grave. |
| Interface | **Instrument Sans** 400/500/600 | Buttons, filters, metadata, comments. |

- Scale 1.25: `.8 / .9 / 1 / 1.25 / 1.56 / 2.44rem` (`--t-xs` … `--t-2xl`).
- Sentence case everywhere. **No ALL-CAPS labels.** Only "R.I.P." uses small caps with letter-spacing, because that is how it's carved.
- Lines under 60–70 characters (`max-width: 60ch`). Epitaphs in italic serif.
- Counters use `font-variant-numeric: tabular-nums` so they don't jump when they change.

## 5. Headstones

Seven styles, drawn as SVG in a 200×260 viewBox. Each one declares the band (`text: [top%, bottom%]`) where the epitaph is engraved.

| id | EN | ES |
|---|---|---|
| `arch` | Classic arch | Arco clásico |
| `cross` | Cross | Cruz |
| `celtic` | Celtic cross | Cruz celta |
| `old` | Old & weathered (tilted −3°, cracks, moss) | Antigua |
| `obelisk` | Obelisk | Obelisco |
| `gothic` | Gothic | Gótica |
| `slab` | Flat slab | Lápida plana |

- Every stone sits on a grass mound and has moss tufts at its base.
- Names clamp to 2 lines. Never let text overflow the stone.
- **Offerings are visible on the ground in front of the stone.** The number drawn grows with the count on a log scale: up to 3 in the grid, 6 on the grave page and 5 in shared images. The candle you lit glows brighter.

## 6. Screens and views

### Graveyard
- Top bar: logo · search (project or @user) · Filters (with an active-filter count) · EN/ES · "+ Bury a project".
- Sort: Most candles · Most flowers · Recently gone · Longest gone · Longest life.
- **Views:**
  - **Grid** (default): large stones with offerings, for browsing and feeling.
  - **Compact grid**: about twice as many stones per row, for scanning. On phones it shows 3 columns and hides the offering buttons.
  - **List**: one row per grave with a small stone, name, years, cause, killer, epitaph and offering buttons, for searching and comparing.
  - The chosen view is remembered.
- Filters live in a drawer: cause of death, project type, headstone style, year of death. Each active filter appears as a removable tag. The drawer's main button says how many graves it will show ("Show 6 graves").
- An empty result explains why and offers "Clear filters".

### Grave page (`#/grave/<id>`)
It has its own URL so it can be shared. In order:
1. The large stone with its offerings.
2. The name, the years, how long it lived, and who killed it.
3. Facts: project type and headstone style.
4. The epitaph.
5. **What it was**: the description.
6. **In memoriam**: what it will be remembered for, shown in a gold-tinted box.
7. **Cause of death**: the category plus the real reason.
8. **Offerings**: light a candle or leave a flower.
9. **Share**: Share as story (1080×1920), Download PNG (1080×1080), Copy link.
10. **Condolences**: the comments and a form to post one.

On phones it is full screen, with the scene on top and the details below.

## 7. Language (EN first, ES second)

- Every string goes through the `I18N` / `LABELS` dictionaries. **Write each new string in English first, then Spanish.** Never hardcode copy in markup.
- The brand "Aquí Yace" and "R.I.P." are not translated. "In memoriam" stays as is in both languages.
- Sample tone: EN "Killed by @user" / ES "Lo mató @user".

## 8. Motion

- Ambient motion: only the candle flame flicker and its glow.
- Motion caused by the user: the drawer slides in, the toast rises, offering buttons press down. No fade-up on every section and no hover lift on cards.
- When the user asks for reduced motion (`prefers-reduced-motion: reduce`), all animation is turned off.

## 9. Accessibility floor

- A visible `:focus-visible` ring in gold on everything you can interact with.
- Touch targets of at least 36–44 px.
- Toggles use `aria-pressed`. The grave page is a modal `<dialog>`. The filters drawer closes with Esc.
- Every icon-only button has an `aria-label` in the current language.

## 10. Anti AI slop checklist

Before shipping any change, check that **none** of these are present:

- [ ] ALL-CAPS tracked "eyebrow" labels above headings.
- [ ] One word in a headline singled out with color, italic or bold.
- [ ] Numbered markers (01 / 02 / 03) on content that isn't a sequence.
- [ ] Identical rounded cards with the same grey shadow and the same radius on everything.
- [ ] Gradient washes or glows used only as decoration (the only allowed glow is candlelight).
- [ ] Cream background with a terracotta accent, or near-black with a neon accent.
- [ ] Meta strings joined by " · " used as decoration. They are allowed only for real metadata such as years · cause · killer.
- [ ] Monospace font for small labels; "→" tacked onto buttons.
- [ ] Fade-and-slide-up animation on every section; hover lift on every card.
- [ ] Emojis used as icons. Draw the icon or use none.
- [ ] Generic copy: "Unlock", "Seamless", "Elevate", "Discover the power of…". Buttons must say exactly what they do ("Light a candle", "Download PNG").
- [ ] Stock filler text or "Lorem ipsum". Graves must have real-sounding projects, epitaphs and causes.
- [ ] Error or empty states that only set a mood. They must say what happened and what to do next.
- [ ] Defaults chosen without asking "would this look the same on any other site?" If yes, change it.

**Remove one accessory:** before you finish, take away one decorative element that doesn't serve the grave.

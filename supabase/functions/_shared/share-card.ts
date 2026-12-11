// Share-card rendering (og_edge / satori) and caching in Storage.
// Images never include counters (they would go stale).
import React from "react";
import { ImageResponse } from "og_edge";
import { admin, SHARE_BUCKET, supabaseUrl } from "./supabase-admin.ts";

export type ShareKind = "story" | "og";
export type Locale = "en" | "es";

export interface CardTomb {
  id: string;
  slug: string;
  project_name: string;
  description: string | null;
  memorable: string | null;
  github_username: string;
  github_verified: boolean;
  design: "classic" | "slab" | "obelisk" | "pixel";
  palette: "granite" | "marble" | "sandstone" | "slate" | "moss" | "dusk";
  created_at: string;
}

export const CARD_COLUMNS =
  "id, slug, project_name, description, memorable, github_username, github_verified, design, palette, created_at, moderation_status";

const SIZES: Record<ShareKind, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  og: { width: 1200, height: 630 },
};

// Approved palettes (agent.md 5.2).
const PALETTES = {
  granite: { stone: "#8A8F98", text: "#15171C", border: "#B4B8BF" },
  marble: { stone: "#E4E1DA", text: "#2A2A2E", border: "#F5F3EE" },
  sandstone: { stone: "#C9A97E", text: "#2B2118", border: "#E0C9A6" },
  slate: { stone: "#4A5363", text: "#EEF0F3", border: "#8C96A8" },
  moss: { stone: "#5E6B55", text: "#F1EFE6", border: "#9AA98F" },
  dusk: { stone: "#6E6487", text: "#F4F1FA", border: "#A69CC0" },
} as const;

const NIGHT = "#0F1115";
const BONE = "#ECE8E1";
const ASH = "#A29E96";
const CANDLE = "#F2B35B";

const COPY = {
  en: {
    hereLies: "Here lies",
    buried: (d: string) => `Laid to rest ${d}`,
    tagline: "An idea waiting for someone.",
    verified: "verified",
  },
  es: {
    hereLies: "Aquí yace",
    buried: (d: string) => `Descansa desde el ${d}`,
    tagline: "Una idea que espera a alguien.",
    verified: "verificado",
  },
} as const;

// Fonts live in the public `assets` bucket. Missing fonts fall back to the
// og_edge default so a card is still produced.
const FONT_FILES = [
  { name: "Serif", file: "fonts/CormorantGaramond-SemiBold.ttf", weight: 600 as const },
  { name: "Pixel", file: "fonts/PixelifySans-Regular.ttf", weight: 400 as const },
  { name: "Sans", file: "fonts/Inter-Regular.ttf", weight: 400 as const },
];

type Font = { name: string; data: ArrayBuffer; weight: 400 | 600; style: "normal" };
let fontsPromise: Promise<Font[]> | null = null;

function loadFonts(): Promise<Font[]> {
  if (!fontsPromise) {
    const base = `${supabaseUrl()}/storage/v1/object/public/assets/`;
    fontsPromise = Promise.all(
      FONT_FILES.map(async (f) => {
        try {
          const res = await fetch(base + f.file, { signal: AbortSignal.timeout(5000) });
          if (!res.ok) {
            await res.body?.cancel();
            return null;
          }
          return { name: f.name, data: await res.arrayBuffer(), weight: f.weight, style: "normal" as const };
        } catch {
          return null;
        }
      }),
    ).then((list) => {
      const ok = list.filter((f): f is Font => f !== null);
      if (ok.length < FONT_FILES.length) fontsPromise = null; // retry next time
      return ok;
    });
  }
  return fontsPromise;
}

function clip(text: string | null, max: number): string | null {
  if (!text) return null;
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

function stoneRadius(design: CardTomb["design"], w: number): string {
  switch (design) {
    case "classic":
      return `${w / 2}px ${w / 2}px 12px 12px`;
    case "obelisk":
      return `${w / 3}px ${w / 3}px 8px 8px`;
    case "pixel":
      return "0px";
    default:
      return "18px";
  }
}

const h = React.createElement;

function candle(scale: number) {
  return h(
    "div",
    { style: { display: "flex", flexDirection: "column", alignItems: "center" } },
    h("div", {
      style: {
        width: 18 * scale,
        height: 30 * scale,
        background: CANDLE,
        borderRadius: `${9 * scale}px ${9 * scale}px ${9 * scale}px ${9 * scale}px`,
      },
    }),
    h("div", { style: { width: 26 * scale, height: 56 * scale, background: BONE, marginTop: 6 * scale } }),
  );
}

function card(t: CardTomb, kind: ShareKind, locale: Locale, hasFonts: (n: string) => boolean) {
  const copy = COPY[locale];
  const pal = PALETTES[t.palette];
  const story = kind === "story";
  const engrave = t.design === "pixel" && hasFonts("Pixel") ? "Pixel" : hasFonts("Serif") ? "Serif" : undefined;
  const sans = hasFonts("Sans") ? "Sans" : undefined;
  const date = new Intl.DateTimeFormat(locale === "es" ? "es" : "en", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(t.created_at));

  const stoneW = story ? (t.design === "obelisk" ? 560 : t.design === "slab" ? 900 : 760) : t.design === "slab" ? 620 : 460;
  const stoneH = story ? (t.design === "slab" ? 900 : 1180) : 520;
  const nameSize = story ? 84 : 52;
  const bodySize = story ? 40 : 24;
  const epitaph = clip(t.memorable ?? t.description, story ? 160 : 90);

  const stone = h(
    "div",
    {
      style: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: stoneW,
        height: stoneH,
        padding: story ? 64 : 32,
        background: pal.stone,
        color: pal.text,
        border: `${story ? 8 : 5}px solid ${pal.border}`,
        borderRadius: stoneRadius(t.design, stoneW),
        textAlign: "center",
        fontFamily: engrave,
      },
    },
    h("div", { style: { fontSize: bodySize, opacity: 0.85, marginBottom: story ? 24 : 10 } }, copy.hereLies),
    h(
      "div",
      { style: { fontSize: nameSize, fontWeight: 600, lineHeight: 1.1, maxWidth: stoneW - 80 } },
      clip(t.project_name, 80)!,
    ),
    h(
      "div",
      { style: { display: "flex", fontSize: bodySize, marginTop: story ? 28 : 12, fontFamily: sans } },
      `@${t.github_username}${t.github_verified ? ` · ${copy.verified}` : ""}`,
    ),
    epitaph
      ? h(
        "div",
        {
          style: {
            fontSize: bodySize,
            fontStyle: "italic",
            marginTop: story ? 40 : 14,
            lineHeight: 1.3,
            maxWidth: stoneW - 120,
          },
        },
        epitaph,
      )
      : null,
    h(
      "div",
      { style: { fontSize: story ? 32 : 20, marginTop: story ? 40 : 14, opacity: 0.85, fontFamily: sans } },
      copy.buried(date),
    ),
  );

  const footer = h(
    "div",
    {
      style: {
        display: "flex",
        flexDirection: story ? "column" : "row",
        alignItems: "center",
        gap: story ? 12 : 24,
        color: ASH,
        fontSize: story ? 36 : 22,
        fontFamily: sans,
      },
    },
    h("div", { style: { color: BONE } }, copy.tagline),
    h("div", null, `aquiyace · ${t.slug}`),
  );

  return h(
    "div",
    {
      style: {
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: story ? "column" : "row",
        alignItems: "center",
        justifyContent: story ? "space-evenly" : "space-around",
        background: NIGHT,
        padding: story ? 60 : 40,
      },
    },
    story ? null : candle(1),
    h(
      "div",
      { style: { display: "flex", flexDirection: "column", alignItems: "center", gap: story ? 48 : 20 } },
      stone,
      story ? h("div", { style: { display: "flex", gap: 80 } }, candle(1.6), candle(1.6)) : null,
    ),
    footer,
  );
}

export async function renderCard(t: CardTomb, kind: ShareKind, locale: Locale): Promise<Uint8Array> {
  const fonts = await loadFonts();
  const names = new Set(fonts.map((f) => f.name));
  const res = new ImageResponse(card(t, kind, locale, (n) => names.has(n)), {
    ...SIZES[kind],
    fonts: fonts.length ? fonts : undefined,
  });
  return new Uint8Array(await res.arrayBuffer());
}

export function cardPath(tombId: string, kind: ShareKind, locale: Locale): string {
  return `${tombId}/${kind}-${locale}.png`;
}

export function publicCardUrl(tombId: string, kind: ShareKind, locale: Locale): string {
  return admin().storage.from(SHARE_BUCKET).getPublicUrl(cardPath(tombId, kind, locale)).data.publicUrl;
}

async function exists(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(4000) });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

/** Returns the cached public URL, generating and uploading the PNG if needed. */
export async function ensureCard(t: CardTomb, kind: ShareKind, locale: Locale): Promise<string> {
  const url = publicCardUrl(t.id, kind, locale);
  if (await exists(url)) return url;
  const png = await renderCard(t, kind, locale);
  const { error } = await admin()
    .storage.from(SHARE_BUCKET)
    .upload(cardPath(t.id, kind, locale), png, {
      contentType: "image/png",
      cacheControl: "31536000",
      upsert: false,
    });
  // A concurrent request may have uploaded it first: that is fine.
  if (error && !/exists|duplicate/i.test(error.message)) throw new Error("upload_failed");
  return url;
}

/** Background generation of every card for a new tomb. Never throws. */
export async function generateAllCards(t: CardTomb): Promise<void> {
  const jobs: Promise<unknown>[] = [];
  for (const kind of ["og", "story"] as const) {
    for (const locale of ["en", "es"] as const) jobs.push(ensureCard(t, kind, locale));
  }
  const results = await Promise.allSettled(jobs);
  if (results.some((r) => r.status === "rejected")) console.error("[share-card] background generation failed");
}

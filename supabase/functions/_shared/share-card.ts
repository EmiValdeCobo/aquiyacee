// Share-card rendering (@vercel/og) and caching in Storage.
// Images never include counters (they would go stale).
import React from "react";
import { ImageResponse } from "@vercel/og";
import { admin, SHARE_BUCKET, supabaseUrl } from "./supabase-admin.ts";
import type { CardTomb } from "./tomb-types.ts";

export type ShareKind = "story" | "og";
export type Locale = "en" | "es";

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
const CANDLE = "#F2B35B";
const FLOWER = "#D9A3B6";
const CREAM_FLOWER = "#E9DDBE";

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

// Fonts live in the public `assets` bucket. Missing fonts use ImageResponse's
// built-in fallback so a card is still produced.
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

type StoneShapeStyle = { borderRadius?: string; clipPath?: string; transform?: string };

function stoneShapeStyle(design: CardTomb["design"], width: number): StoneShapeStyle {
  switch (design) {
    case "arch":
    case "classic":
      return { borderRadius: `${width / 2}px ${width / 2}px 12px 12px` };
    case "cross":
    case "celtic":
      return {
        clipPath: "polygon(39% 0,61% 0,61% 31%,95% 31%,95% 51%,61% 51%,61% 61%,78% 61%,78% 100%,22% 100%,22% 61%,39% 61%,39% 51%,5% 51%,5% 31%,39% 31%)",
      };
    case "gothic":
      return { clipPath: "polygon(50% 0,100% 31%,100% 100%,0 100%,0 31%)" };
    case "old":
      return { borderRadius: "48% 44% 46% 43% / 24% 20% 8% 9%", transform: "rotate(-3deg)" };
    case "obelisk":
      return { clipPath: "polygon(50% 0,100% 28%,100% 100%,0 100%,0 28%)" };
    case "pixel":
      return { borderRadius: "0px" };
    case "slab":
      return { borderRadius: "10px" };
    default:
      return { borderRadius: "18px" };
  }
}

const h = React.createElement;

function candle(scale: number) {
  return h(
    "div",
    {
      style: {
        position: "relative",
        display: "flex",
        width: 92 * scale,
        height: 166 * scale,
        alignItems: "flex-end",
        justifyContent: "center",
      },
    },
    h("div", {
      style: {
        position: "absolute",
        left: 8 * scale,
        top: 0,
        width: 76 * scale,
        height: 76 * scale,
        borderRadius: "50%",
        background: "rgba(242,179,91,0.16)",
      },
    }),
    h("div", {
      style: {
        position: "absolute",
        left: 37 * scale,
        top: 13 * scale,
        width: 19 * scale,
        height: 35 * scale,
        background: "linear-gradient(180deg,#FFF1BD 0%,#F2B35B 88%)",
        borderRadius: "55% 55% 48% 48%",
      },
    }),
    h("div", {
      style: {
        position: "absolute",
        left: 43 * scale,
        top: 34 * scale,
        width: 7 * scale,
        height: 14 * scale,
        background: "#FFF8DD",
        borderRadius: "50%",
      },
    }),
    h("div", {
      style: {
        position: "absolute",
        left: 31 * scale,
        bottom: 13 * scale,
        width: 31 * scale,
        height: 91 * scale,
        background: "linear-gradient(90deg,#C9C4B8 0%,#F0ECE2 35%,#D8D2C4 100%)",
        borderRadius: "8px 8px 5px 5px",
        border: "1px solid rgba(15,17,21,0.22)",
      },
    }),
    h("div", {
      style: {
        position: "absolute",
        left: 23 * scale,
        bottom: 5 * scale,
        width: 47 * scale,
        height: 12 * scale,
        background: "#75806D",
        borderRadius: "50%",
      },
    }),
  );
}

function flower(scale: number, petalColor: string) {
  return h(
    "svg",
    { width: 58 * scale, height: 78 * scale, viewBox: "0 0 58 78", style: { position: "relative", overflow: "visible" } },
    h("path", { d: "M29 31 C27 44 32 57 29 74", fill: "none", stroke: "#718A5A", strokeWidth: 3, strokeLinecap: "round" }),
    h("path", { d: "M29 52 C20 43 16 47 19 54 C23 59 27 57 29 56", fill: "#829967" }),
    h("circle", { cx: 29, cy: 13, r: 9, fill: petalColor }),
    h("circle", { cx: 42, cy: 23, r: 9, fill: petalColor }),
    h("circle", { cx: 37, cy: 38, r: 9, fill: petalColor }),
    h("circle", { cx: 21, cy: 38, r: 9, fill: petalColor }),
    h("circle", { cx: 16, cy: 23, r: 9, fill: petalColor }),
    h("circle", { cx: 29, cy: 26, r: 7, fill: "#E9BB69" }),
  );
}

function distantGrave(key: string, left: number, bottom: number, width: number, height: number) {
  return h("div", {
    key,
    style: {
      position: "absolute",
      left,
      bottom,
      width,
      height,
      border: "3px solid rgba(185,196,169,0.2)",
      borderRadius: `${width / 2}px ${width / 2}px 8px 8px`,
      background: "linear-gradient(145deg,rgba(167,183,151,0.18),rgba(47,68,53,0.25))",
    },
  });
}

function grassBlades(story: boolean) {
  const specs = story
    ? [[42, 120, 34], [104, 220, 24], [178, 80, 38], [271, 160, 25], [362, 65, 31], [457, 185, 28], [548, 92, 36], [650, 190, 26], [742, 76, 34], [834, 172, 29], [924, 95, 38], [1012, 205, 24]]
    : [[25, 90, 27], [142, 120, 20], [268, 63, 31], [404, 107, 25], [532, 54, 28], [674, 116, 22], [810, 70, 32], [948, 125, 24], [1082, 58, 29], [1171, 96, 22]];
  return specs.map(([left, bottom, height], index) => h("div", {
    key: `grass-${index}`,
    style: {
      position: "absolute",
      left,
      bottom,
      width: 7,
      height,
      background: index % 2 ? "#637E50" : "#78945E",
      borderRadius: "100% 0 100% 0",
      transform: index % 2 ? "rotate(22deg)" : "rotate(-18deg)",
      opacity: 0.8,
    },
  }));
}

function sceneBackdrop(story: boolean) {
  const stars = story
    ? [[92, 188], [252, 116], [416, 202], [620, 132], [806, 210], [980, 115], [181, 350], [898, 390]]
    : [[86, 72], [254, 42], [496, 96], [706, 51], [1010, 118], [1118, 63]];
  const groundHeight = story ? 880 : 350;
  const groundWidth = story ? 1320 : 1450;
  return [
    h("div", {
      key: "sky",
      style: {
        position: "absolute", left: 0, top: 0, width: "100%", height: "100%",
        background: "linear-gradient(180deg,#111C18 0%,#1A2C22 37%,#294234 70%,#20382A 100%)",
      },
    }),
    h("div", {
      key: "moon-halo",
      style: {
        position: "absolute", right: story ? 55 : 170, top: story ? 95 : -105,
        width: story ? 400 : 290, height: story ? 400 : 290, borderRadius: "50%",
        background: "rgba(177,195,157,0.08)",
      },
    }),
    h("div", {
      key: "moon",
      style: {
        position: "absolute", right: story ? 177 : 270, top: story ? 215 : -15,
        width: story ? 130 : 86, height: story ? 130 : 86, borderRadius: "50%",
        background: "#B6C09C", opacity: 0.72,
      },
    }),
    ...stars.map(([left, top], index) => h("div", {
      key: `star-${index}`,
      style: {
        position: "absolute", left, top, width: index % 3 === 0 ? 8 : 5, height: index % 3 === 0 ? 8 : 5,
        borderRadius: "50%", background: "#E8E4CC", opacity: index % 2 ? 0.42 : 0.65,
      },
    })),
    h("div", {
      key: "back-hill",
      style: {
        position: "absolute", left: story ? -145 : -100, bottom: story ? 330 : 100,
        width: story ? 1370 : 1410, height: story ? 570 : 300,
        borderRadius: "50% 50% 0 0 / 35% 35% 0 0",
        background: "linear-gradient(180deg,#304B39 0%,#263F30 100%)",
      },
    }),
    distantGrave("grave-far-left", story ? 76 : 660, story ? 430 : 146, story ? 104 : 70, story ? 210 : 160),
    distantGrave("grave-far-right", story ? 900 : 1050, story ? 470 : 130, story ? 82 : 54, story ? 170 : 130),
    h("div", {
      key: "lawn",
      style: {
        position: "absolute", left: story ? -120 : -130, bottom: story ? -130 : -100,
        width: groundWidth, height: groundHeight, borderRadius: "50% 50% 0 0 / 17% 17% 0 0",
        background: "linear-gradient(180deg,#466141 0%,#304A35 28%,#20382B 100%)",
      },
    }),
  ];
}

function card(t: CardTomb, kind: ShareKind, locale: Locale, hasFonts: (n: string) => boolean) {
  const copy = COPY[locale];
  const pal = PALETTES[t.palette];
  const story = kind === "story";
  const engrave = t.design === "pixel" && hasFonts("Pixel")
    ? "Pixel"
    : hasFonts("Serif")
    ? "Serif"
    : "Noto Sans";
  const sans = hasFonts("Sans") ? "Sans" : "Noto Sans";
  const date = new Intl.DateTimeFormat(locale === "es" ? "es" : "en", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(t.created_at));

  const stoneW = story ? (t.design === "obelisk" ? 540 : t.design === "slab" ? 850 : 720) : t.design === "slab" ? 550 : 420;
  const stoneH = story ? (t.design === "slab" ? 840 : 970) : t.design === "slab" ? 450 : 500;
  const nameSize = story ? 72 : 45;
  const bodySize = story ? 32 : 22;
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
        padding: story ? 54 : 26,
        background: `linear-gradient(145deg,${pal.border} 0%,${pal.stone} 28%,${pal.stone} 100%)`,
        color: pal.text,
        border: `${story ? 8 : 5}px solid ${pal.border}`,
        ...stoneShapeStyle(t.design, stoneW),
        textAlign: "center",
        fontFamily: engrave,
      },
    },
    h("div", { style: { fontSize: bodySize, opacity: 0.85, marginBottom: story ? 22 : 10 } }, copy.hereLies),
    h(
      "div",
      { style: { fontSize: nameSize, fontWeight: 600, lineHeight: 1.1, maxWidth: stoneW - 80 } },
      clip(t.project_name, 80)!,
    ),
    h(
      "div",
      { style: { display: "flex", fontSize: bodySize, marginTop: story ? 24 : 12, fontFamily: sans } },
      `@${t.github_username}${t.github_verified ? ` · ${copy.verified}` : ""}`,
    ),
    epitaph
      ? h(
        "div",
        {
          style: {
            fontSize: bodySize,
            fontStyle: "italic",
            marginTop: story ? 30 : 14,
            lineHeight: 1.3,
            maxWidth: stoneW - 120,
          },
        },
        epitaph,
      )
      : null,
    h(
      "div",
      { style: { fontSize: story ? 28 : 19, marginTop: story ? 30 : 14, opacity: 0.85, fontFamily: sans } },
      copy.buried(date),
    ),
  );

  const placements = story
    ? [
      ["candle-left", 122, 1288, candle(1.28)],
      ["candle-right", 868, 1308, candle(1.2)],
      ["flower-left", 225, 1392, flower(1.42, FLOWER)],
      ["flower-right", 762, 1405, flower(1.35, CREAM_FLOWER)],
      ["flower-center", 504, 1465, flower(1.05, FLOWER)],
    ] as const
    : [
      ["candle-left", 304, 420, candle(0.88)],
      ["candle-right", 448, 438, candle(0.78)],
      ["flower-left", 205, 470, flower(0.9, FLOWER)],
      ["flower-right", 510, 478, flower(0.84, CREAM_FLOWER)],
    ] as const;

  const stonePlacement: React.CSSProperties = story
    ? { position: "absolute", left: 0, top: 245, width: "100%", display: "flex", justifyContent: "center" }
    : { position: "absolute", left: 54, top: 24 };
  const brand = story
    ? h("div", {
      style: {
        position: "absolute", top: 92, left: 0, width: "100%", textAlign: "center",
        color: "#D6DDC9", opacity: 0.88, fontSize: 28, letterSpacing: "5px", fontFamily: sans,
      },
    }, "AQUÍ YACE")
    : h("div", {
      style: {
        position: "absolute", top: 120, left: 620, width: 500, color: CANDLE,
        fontSize: 24, letterSpacing: "4px", fontFamily: sans,
      },
    }, "AQUÍ YACE");
  const message = story
    ? h("div", {
      style: {
        position: "absolute", left: 50, bottom: 82, width: 980, display: "flex",
        flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center",
        color: BONE, fontSize: 30, fontFamily: sans,
      },
    },
    h("div", null, copy.tagline),
    h("div", { style: { color: "#C1C7B9", opacity: 0.8, fontSize: 21 } }, `aquiyace · ${t.slug}`))
    : h("div", {
      style: {
        position: "absolute", top: 176, left: 620, width: 510, display: "flex",
        flexDirection: "column", gap: 24, color: BONE, fontFamily: sans,
      },
    },
    h("div", { style: { fontSize: 34, lineHeight: 1.25 } }, copy.tagline),
    h("div", { style: { color: "#C1C7B9", opacity: 0.82, fontSize: 22 } }, `aquiyace · ${t.slug}`));

  return h(
    "div",
    {
      style: {
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        background: NIGHT,
      },
    },
    ...sceneBackdrop(story),
    h("div", { style: stonePlacement }, stone),
    ...placements.map(([key, left, top, item]) => h("div", {
      key,
      style: { position: "absolute", left, top },
    }, item)),
    ...grassBlades(story),
    brand,
    message,
  );
}

export async function renderCard(t: CardTomb, kind: ShareKind, locale: Locale): Promise<Uint8Array> {
  const fonts = await loadFonts();
  const names = new Set(fonts.map((f) => f.name));
  const res = new ImageResponse(card(t, kind, locale, (n) => names.has(n)), {
    ...SIZES[kind],
    fonts: fonts.length ? fonts : undefined,
  });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
  const pngDimension = (offset: number) =>
    ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
  if (
    !res.ok ||
    !res.headers.get("content-type")?.startsWith("image/png") ||
    pngSignature.some((byte, i) => bytes[i] !== byte) ||
    pngDimension(16) !== SIZES[kind].width ||
    pngDimension(20) !== SIZES[kind].height
  ) {
    console.error("[share-card] renderer returned an invalid PNG", res.status);
    throw new Error("render_failed");
  }
  return bytes;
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
  if (error && !/exists|duplicate/i.test(error.message)) {
    console.error("[share-card] storage upload rejected", error.name);
    throw new Error("upload_failed");
  }
  return url;
}

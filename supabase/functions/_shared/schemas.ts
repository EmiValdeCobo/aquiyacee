// zod schemas shared by Edge Functions and the Next.js app.
// Pure module: no Deno APIs. The app needs "zod" installed and
// `allowImportingTsExtensions` (or a bundler that resolves .ts imports).
// Limits mirror the CHECK constraints in supabase/migrations.
import { z } from "zod";
import { isValidLiveUrl, isValidRepoUrl, LIVE_URL_MAX } from "./urls.ts";

export const DESIGNS = ["arch", "cross", "celtic", "old", "obelisk", "gothic", "slab"] as const;
export const LEGACY_DESIGNS = ["classic", "pixel"] as const;
const ALL_DESIGNS = [...DESIGNS, ...LEGACY_DESIGNS] as const;
export const PALETTES = ["granite", "marble", "sandstone", "slate", "moss", "dusk"] as const;
export const LOCALES = ["en", "es"] as const;
export const ENCOURAGEMENTS = ["keep_going", "would_use", "same_idea"] as const;
export const DEATH_CAUSES = [
  "lost_motivation",
  "no_time",
  "too_complex",
  "no_users",
  "no_money",
  "better_alternative",
  "technical_blocker",
  "learned_enough",
  "other",
] as const;
export const SHARE_KINDS = ["story", "og"] as const;

export const GITHUB_USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

// Control characters (C0, DEL, C1). Newlines are allowed only where noted.
// deno-lint-ignore no-control-regex
const CONTROL_RE = /[\u0000-\u001F\u007F-\u009F]/;
// deno-lint-ignore no-control-regex
const CONTROL_EXCEPT_NEWLINE_RE = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/;

/** Trimmed single-line text. Error messages are i18n keys. */
function line(min: number, max: number) {
  return z
    .string()
    .transform((s) => s.normalize("NFC").trim())
    .pipe(
      z
        .string()
        .min(min, "validation.too_short")
        .max(max, "validation.too_long")
        .refine((s) => !CONTROL_RE.test(s), "validation.invalid_characters"),
    );
}

/** Trimmed multi-line text (\n allowed, \r\n normalized). */
function paragraph(min: number, max: number) {
  return z
    .string()
    .transform((s) => s.normalize("NFC").replace(/\r\n?/g, "\n").trim())
    .pipe(
      z
        .string()
        .min(min, "validation.too_short")
        .max(max, "validation.too_long")
        .refine((s) => !CONTROL_EXCEPT_NEWLINE_RE.test(s), "validation.invalid_characters"),
    );
}

/** Optional field: missing, null or blank string become undefined. */
function optional<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(
    (v) => (v === null || (typeof v === "string" && v.trim() === "") ? undefined : v),
    schema.optional(),
  );
}

export const tombCreateSchema = z
  .object({
    project_name: line(2, 80),
    description: optional(paragraph(1, 500)),
    github_username: z
      .string()
      .trim()
      .regex(GITHUB_USERNAME_RE, "validation.github_username"),
    repo_url: optional(
      z.string().trim().max(200, "validation.too_long").refine(isValidRepoUrl, "validation.repo_url"),
    ),
    live_url: optional(
      z.string().trim().max(LIVE_URL_MAX, "validation.too_long").refine(isValidLiveUrl, "validation.live_url"),
    ),
    design: z.enum(ALL_DESIGNS),
    palette: z.enum(PALETTES),
    locale: z.enum(LOCALES),
    death_cause: z.enum(DEATH_CAUSES),
    death_note: optional(paragraph(1, 280)),
    memorable: optional(paragraph(1, 280)),
  })
  .strict();

export type TombCreateInput = z.input<typeof tombCreateSchema>;
export type TombCreate = z.output<typeof tombCreateSchema>;

export const commentCreateSchema = z
  .object({
    tomb_id: z.string().uuid(),
    display_name: optional(line(1, 40)),
    body: paragraph(1, 500),
    encouragement: optional(z.enum(ENCOURAGEMENTS)),
    locale: z.enum(LOCALES),
  })
  .strict();

export type CommentCreateInput = z.input<typeof commentCreateSchema>;
export type CommentCreate = z.output<typeof commentCreateSchema>;

export const shareCardRequestSchema = z
  .object({
    tomb_id: z.string().uuid(),
    kind: z.enum(SHARE_KINDS),
    locale: z.enum(LOCALES),
  })
  .strict();

export type ShareCardRequest = z.output<typeof shareCardRequestSchema>;

export const uuidSchema = z.string().uuid();

/** Field paths of a failed parse (no values: safe to return to clients). */
export function issuePaths(error: z.ZodError): string[] {
  return [...new Set(error.issues.map((i) => i.path.join(".") || "_"))];
}

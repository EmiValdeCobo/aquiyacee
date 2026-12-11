// URL validation. Pure module (no Deno APIs): the app imports it too.
// Mirrors the CHECK constraints in supabase/migrations/*_schema.sql.

export const REPO_URL_RE = /^https:\/\/github\.com\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}\/?$/;

// Same shape the DB enforces for live_url.
const LIVE_URL_DB_RE = /^https:\/\/[^/@:\s]+\.[^/@:\s]+(:[0-9]{1,5})?(\/\S*)?$/;

export const LIVE_URL_MAX = 200;

export function isValidRepoUrl(value: string): boolean {
  if (!REPO_URL_RE.test(value)) return false;
  // Reject "." / ".." as repo names.
  const repo = value.replace(/\/$/, "").split("/").pop()!;
  return repo !== "." && repo !== "..";
}

const BLOCKED_SUFFIXES = [
  "localhost",
  ".localhost",
  ".local",
  ".internal",
  ".intranet",
  ".lan",
  ".home",
  ".corp",
  ".home.arpa",
  ".arpa",
  ".test",
  ".invalid",
  ".example",
];

function isBlockedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (h === "localhost") return true;
  if (BLOCKED_SUFFIXES.some((s) => h === s.replace(/^\./, "") || h.endsWith(s))) return true;
  // IPv6 literal (URL keeps brackets) or anything with a colon.
  if (h.includes(":") || h.startsWith("[")) return true;
  const labels = h.split(".");
  if (labels.length < 2 || labels.some((l) => l.length === 0 || l.length > 63)) return true;
  // IPv4 in any notation (dotted, decimal, hex, octal): a numeric/hex last label
  // is never a real TLD.
  const tld = labels.at(-1);
  if (!tld) return true;
  if (/^(0x[0-9a-f]*|[0-9]+)$/i.test(tld)) return true;
  // Hostname characters only (punycode allowed).
  return !labels.every((l) => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(l));
}

export function isValidLiveUrl(value: string): boolean {
  if (value.length > LIVE_URL_MAX) return false;
  if (!LIVE_URL_DB_RE.test(value)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  if (url.port && (Number(url.port) < 1 || Number(url.port) > 65535)) return false;
  return !isBlockedHost(url.hostname);
}

// Counts links in free text: explicit schemes, www., and bare domains with a
// common TLD shape (e.g. "example.com/x").
const LINK_RE =
  /\b(?:https?:\/\/|www\.)[^\s]+|\b[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)*\.(?:com|net|org|io|dev|app|co|me|ly|gg|xyz|info|biz|link|site|online|store|shop|ru|cn|tk|ml|ga|cf|gq|top|click|to|be|gl|mx|es|ar|cl|us|uk|de|fr|br)\b(?:\/[^\s]*)?/gi;

export function countLinks(text: string): number {
  return (text.match(LINK_RE) ?? []).length;
}

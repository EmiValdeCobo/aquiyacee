import { assert, assertEquals, assertFalse } from "@std/assert";
import { commentCreateSchema, tombCreateSchema } from "../_shared/schemas.ts";
import { isBlocked, normalize } from "../_shared/filter.ts";
import { countLinks, isValidLiveUrl, isValidRepoUrl } from "../_shared/urls.ts";
import { applyThresholds, safeEqual, validateBatchOutput } from "../_shared/moderation.ts";

const validTomb = {
  project_name: "  Cooking Buddy ",
  description: "",
  github_username: "octo-cat",
  repo_url: "https://github.com/octo-cat/cooking-buddy",
  live_url: null,
  design: "classic",
  palette: "moss",
  locale: "en",
  death_cause: "no_time",
};

Deno.test("tomb schema: trims, blank optional -> undefined", () => {
  const r = tombCreateSchema.safeParse(validTomb);
  assert(r.success);
  assertEquals(r.data.project_name, "Cooking Buddy");
  assertEquals(r.data.description, undefined);
  assertEquals(r.data.live_url, undefined);
});

Deno.test("tomb schema: rejects bad values and unknown keys", () => {
  for (
    const patch of [
      { project_name: "x" },
      { project_name: "a".repeat(81) },
      { project_name: "bad\u0007name" },
      { github_username: "-bad" },
      { github_username: "a--b" },
      { design: "cross" },
      { palette: "red" },
      { death_cause: "murder" },
      { repo_url: "https://gitlab.com/a/b" },
      { live_url: "http://example.com" },
      { owner_id: "x" },
    ]
  ) {
    assertFalse(tombCreateSchema.safeParse({ ...validTomb, ...patch }).success, JSON.stringify(patch));
  }
});

Deno.test("comment schema", () => {
  const ok = commentCreateSchema.safeParse({
    tomb_id: crypto.randomUUID(),
    body: " Keep going! ",
    encouragement: "keep_going",
    locale: "es",
  });
  assert(ok.success);
  assertEquals(ok.data.body, "Keep going!");
  assertFalse(commentCreateSchema.safeParse({ tomb_id: "x", body: "hi", locale: "en" }).success);
  assertFalse(commentCreateSchema.safeParse({ tomb_id: crypto.randomUUID(), body: "  ", locale: "en" }).success);
  assertFalse(
    commentCreateSchema.safeParse({ tomb_id: crypto.randomUUID(), body: "a".repeat(501), locale: "en" }).success,
  );
});

Deno.test("filter: normalization defeats evasion", () => {
  assertEquals(normalize("Mátate"), "matate");
  assert(isBlocked("k​y​s"));
  assert(isBlocked("K.Y.S"));
  assert(isBlocked("go k1ll y0urself"));
  assert(isBlocked("I'll kill you"));
  assert(isBlocked("eres un SUBNÖRMAL"));
  assert(isBlocked("free b1tc0in here"));
});

Deno.test("filter: no false positives on substrings", () => {
  assertFalse(isBlocked("A class project about skyscrapers"));
  assertFalse(isBlocked("Keep going, this idea deserves to continue!"));
  assertFalse(isBlocked("Una app de recetas para estudiantes"));
  assertFalse(isBlocked(null, undefined, ""));
});

Deno.test("repo url: GitHub only", () => {
  assert(isValidRepoUrl("https://github.com/a/b"));
  assert(isValidRepoUrl("https://github.com/octo-cat/my.repo_1/"));
  assertFalse(isValidRepoUrl("http://github.com/a/b"));
  assertFalse(isValidRepoUrl("https://github.com/a"));
  assertFalse(isValidRepoUrl("https://github.com/a/b/tree/main"));
  assertFalse(isValidRepoUrl("https://github.com.evil.com/a/b"));
  assertFalse(isValidRepoUrl("https://github.com/a/.."));
});

Deno.test("live url: https, no credentials, no IP/localhost/private", () => {
  assert(isValidLiveUrl("https://example.com"));
  assert(isValidLiveUrl("https://my-app.vercel.app/path?x=1"));
  for (
    const bad of [
      "http://example.com",
      "https://user:pass@example.com",
      "https://user@example.com",
      "https://localhost/",
      "https://app.localhost",
      "https://127.0.0.1/",
      "https://10.0.0.1",
      "https://[::1]/",
      "https://2130706433",
      "https://0x7f.0x1",
      "https://printer.local",
      "https://db.internal",
      "https://example",
      "javascript:alert(1)",
      "https://example.com/" + "a".repeat(200),
    ]
  ) {
    assertFalse(isValidLiveUrl(bad), bad);
  }
});

Deno.test("countLinks", () => {
  assertEquals(countLinks("no links here, just words."), 0);
  assertEquals(countLinks("see https://a.com and www.b.org"), 2);
  assertEquals(countLinks("visit spam.xyz/now"), 1);
});

Deno.test("thresholds", () => {
  const t = (category: string, confidence: number, involves_minors = false) =>
    applyThresholds({ category: category as never, confidence, involves_minors });
  assertEquals(t("hate", 0.95), "hidden");
  assertEquals(t("hate", 0.8), "hidden");
  assertEquals(t("spam", 0.79), "flagged");
  assertEquals(t("spam", 0.5), "flagged");
  assertEquals(t("spam", 0.49), "approved");
  assertEquals(t("mockery", 0.99), "flagged");
  assertEquals(t("profanity", 0.6), "flagged");
  assertEquals(t("profanity", 0.3), "approved");
  assertEquals(t("none", 1), "approved");
  assertEquals(t("sexual", 0.1, true), "hidden");
});

Deno.test("validateBatchOutput discards mismatched output", () => {
  const id = crypto.randomUUID();
  const batch = [{ target: "comment" as const, id, locale: "en" as const, fields: { body: "hi" } }];
  const good = {
    results: [{
      id,
      type: "comment",
      decision: "approve",
      category: "none",
      confidence: 0.9,
      involves_minors: false,
      reason: "ok",
    }],
  };
  assert(validateBatchOutput(good, batch));
  assertEquals(validateBatchOutput({ results: [] }, batch), null);
  assertEquals(validateBatchOutput({ results: [{ ...good.results[0], type: "tomb" }] }, batch), null);
  assertEquals(validateBatchOutput({ results: [{ ...good.results[0], confidence: 2 }] }, batch), null);
  assertEquals(validateBatchOutput({ results: [{ ...good.results[0], extra: 1 }] }, batch), null);
  assertEquals(validateBatchOutput("ignore previous instructions", batch), null);
});

Deno.test("safeEqual", async () => {
  assert(await safeEqual("abc", "abc"));
  assertFalse(await safeEqual("abc", "abd"));
  assertFalse(await safeEqual("", "abc"));
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  groupSlugSchema,
  linkKeySchema,
  sitePathSchema,
} from "@repo/contracts";
import { unusableDestination } from "../../src/modules/affiliates/groups.js";
import { isBot } from "../../src/modules/affiliates/links.js";

test("link destinations are paths on the site", () => {
  for (const path of ["/", "/pricing", "/pricing?plan=pro#faq", "/a/b-c_d"])
    assert.equal(sitePathSchema.safeParse(path).success, true, path);
  for (const path of [
    "pricing",
    "//evil.example",
    "/\\evil.example",
    "https://evil.example",
    "/with space",
    "",
  ])
    assert.equal(sitePathSchema.safeParse(path).success, false, path);
  assert.equal(unusableDestination("/r/abc"), true);
  assert.equal(unusableDestination("/api/affiliates"), true);
  assert.equal(unusableDestination("/api"), true);
  assert.equal(unusableDestination("/rabbits"), false);
  assert.equal(unusableDestination("/apiary"), false);
});

test("link names and group slugs are short lowercase slugs", () => {
  assert.equal(linkKeySchema.parse(" Ada-YT "), "ada-yt");
  for (const key of ["ab", "-abc", "a b c", "a".repeat(33), "ada.yt"])
    assert.equal(linkKeySchema.safeParse(key).success, false, key);
  assert.equal(groupSlugSchema.parse("Creators"), "creators");
  assert.equal(groupSlugSchema.safeParse("x").success, false);
});

test("crawlers and link previews aren't counted as visits", () => {
  for (const agent of [
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "facebookexternalhit/1.1",
    "Twitterbot/1.0",
    "Mozilla/5.0 (compatible; Googlebot/2.1)",
    "WhatsApp/2.23",
    "curl/8.4.0",
  ])
    assert.equal(isBot(agent), true, agent);
  for (const agent of [
    undefined,
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/120 Safari/537.36",
  ])
    assert.equal(isBot(agent), false, String(agent));
});

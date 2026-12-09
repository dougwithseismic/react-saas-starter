import assert from "node:assert/strict";
import test from "node:test";
import {
  emptyPodcastShow,
  episodeLength,
  episodeSchema,
  hasPaidPart,
  playerTime,
  podcastAppLinks,
  podcastChecks,
  podcastShowSchema,
  postIssues,
} from "@repo/contracts";
import { renderNewsletterEmail } from "@repo/emails";
import { loggedPath } from "../../src/middleware/request-log.js";
import {
  episodeNotes,
  type FeedEpisode,
  podcastFeed,
  squareAround,
} from "../../src/modules/newsletter/podcast.js";

// Podcasts (PRD 122, part A): the rules the feeds, the editor and the email
// share, without a database.

const published = new Date("2026-12-01T09:00:00.000Z");
const episode = (
  fields: Partial<FeedEpisode["row"]> = {},
  extra: Partial<FeedEpisode["episode"]> = {},
  paid = false,
): FeedEpisode => ({
  row: {
    id: "post_one",
    slug: "first-episode",
    title: "First episode",
    subtitle: "",
    body: "Show notes",
    publishedAt: published,
    ...fields,
  } as FeedEpisode["row"],
  episode: episodeSchema.parse({
    audioId: "a".repeat(32),
    duration: 1830,
    ...extra,
  }),
  audio: { mime: "audio/mpeg", bytes: 1234 },
  paid,
  access: null,
});
const show = podcastShowSchema.parse({
  description: "Conversations about the work.",
  category: "Technology",
  ownerEmail: "owner@example.com",
});

test("the public feed has Apple's tags: channel, owner, category and each episode", () => {
  const xml = podcastFeed({
    show,
    title: "Fieldnotes & Co",
    origin: "https://example.com",
    self: "https://example.com/newsletter/podcast.xml",
    artworkUrl: "https://example.com/newsletter/podcast/artwork/x-1.jpg",
    episodes: [
      episode({}, { number: 3, season: 2, explicit: true }),
      episode(
        { id: "post_two", slug: "trailer", title: "The <trailer>" },
        { type: "trailer", duration: 90 },
      ),
    ],
    audioUrl: (each) => `https://example.com/a/${each.row.id}.mp3`,
    now: new Date("2026-12-02T00:00:00.000Z"),
  });
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.match(xml, /<title>Fieldnotes &amp; Co<\/title>/);
  assert.match(
    xml,
    /<atom:link href="https:\/\/example\.com\/newsletter\/podcast\.xml" rel="self" type="application\/rss\+xml"\/>/,
  );
  assert.match(
    xml,
    /<description>Conversations about the work\.<\/description>/,
  );
  assert.match(xml, /<itunes:author>Fieldnotes &amp; Co<\/itunes:author>/);
  assert.match(xml, /<itunes:email>owner@example\.com<\/itunes:email>/);
  assert.match(
    xml,
    /<itunes:image href="https:\/\/example\.com\/newsletter\/podcast\/artwork\/x-1\.jpg"\/>/,
  );
  assert.match(xml, /<itunes:category text="Technology"\/>/);
  assert.match(xml, /<itunes:explicit>false<\/itunes:explicit>/);
  assert.match(xml, /<itunes:type>episodic<\/itunes:type>/);
  assert.doesNotMatch(xml, /<itunes:block>/);
  // The newest episode dates the feed.
  assert.match(
    xml,
    /<lastBuildDate>Tue, 01 Dec 2026 09:00:00 GMT<\/lastBuildDate>/,
  );
  // Each episode: a stable guid, its audio's length and type, its numbers.
  assert.match(xml, /<guid isPermaLink="false">post_one<\/guid>/);
  assert.match(
    xml,
    /<enclosure url="https:\/\/example\.com\/a\/post_one\.mp3" length="1234" type="audio\/mpeg"\/>/,
  );
  assert.match(xml, /<itunes:season>2<\/itunes:season>/);
  assert.match(xml, /<itunes:episode>3<\/itunes:episode>/);
  assert.match(xml, /<itunes:explicit>true<\/itunes:explicit>/);
  assert.match(xml, /<title>The &lt;trailer&gt;<\/title>/);
  assert.match(xml, /<itunes:episodeType>trailer<\/itunes:episodeType>/);
  assert.match(
    xml,
    /<link>https:\/\/example\.com\/newsletter\/first-episode<\/link>/,
  );
});

/**
 * Whether a document's tags nest and close (the feeds are written by hand,
 * so this stands in for an XML parser), and the name of each element.
 */
function elements(xml: string) {
  const open: string[] = [];
  const seen: string[] = [];
  const body = xml.replace(/^<\?xml[^>]*\?>/, "");
  for (const [, closing, name, selfClosing] of body.matchAll(
    /<(\/?)([A-Za-z][\w:.-]*)(?:\s+[\w:.-]+="[^"<]*")*\s*(\/?)>/g,
  )) {
    if (!name) continue;
    if (closing) assert.equal(open.pop(), name, `</${name}> closes nothing`);
    else {
      seen.push(name);
      if (!selfClosing) open.push(name);
    }
  }
  assert.deepEqual(open, [], "every element closes");
  // Nothing outside tags but text: no stray "<" or "&".
  assert.doesNotMatch(
    body.replace(/<[^>]*>/g, ""),
    /<|&(?!(amp|lt|gt|quot|apos);)/,
  );
  return seen;
}

test("a ready show's feed is well formed and has every tag Apple requires", () => {
  const xml = podcastFeed({
    show: { ...show, subcategory: "" },
    title: "Fieldnotes",
    origin: "https://example.com",
    self: "https://example.com/newsletter/podcast.xml",
    artworkUrl: "https://example.com/newsletter/podcast/artwork/x-1.jpg",
    episodes: [episode({ body: "Fish & chips <3" })],
    audioUrl: () => "https://example.com/a/post_one.mp3?x=1&y=2",
  });
  const seen = elements(xml);
  // Apple's required channel tags, then each episode's.
  for (const tag of [
    "rss",
    "channel",
    "title",
    "description",
    "language",
    "itunes:image",
    "itunes:category",
    "itunes:explicit",
    "item",
    "enclosure",
    "guid",
  ])
    assert.ok(seen.includes(tag), `the feed has <${tag}>`);
  assert.match(xml, /<language>en<\/language>/);
  assert.match(
    xml,
    /url="https:\/\/example\.com\/a\/post_one\.mp3\?x=1&amp;y=2"/,
  );
  assert.match(xml, /<description>Fish &amp; chips &lt;3<\/description>/);
  // Apple reads true or false, not yes or no.
  assert.doesNotMatch(xml, /<itunes:explicit>(yes|no|clean)/);
});

test("a private feed is blocked from directories; M4A says audio/x-m4a; no owner without an email", () => {
  const xml = podcastFeed({
    show: emptyPodcastShow,
    title: "Fieldnotes",
    origin: "https://example.com",
    self: "https://example.com/newsletter/podcast/n.s.xml",
    artworkUrl: null,
    episodes: [{ ...episode(), audio: { mime: "audio/mp4", bytes: 9 } }],
    audioUrl: () => "https://example.com/a.m4a",
    blocked: true,
  });
  assert.match(xml, /<itunes:block>Yes<\/itunes:block>/);
  assert.match(xml, /type="audio\/x-m4a"/);
  assert.doesNotMatch(xml, /<itunes:owner>/);
  assert.doesNotMatch(xml, /<itunes:image/);
  assert.doesNotMatch(xml, /<itunes:category/);
  // A blank description uses the title: Apple refuses an empty one.
  assert.match(xml, /<description>Fieldnotes<\/description>/);
});

test("characters XML can't hold are left out, and notes are plain text, capped", () => {
  const xml = podcastFeed({
    show,
    title: "Bad\u0001title",
    origin: "https://example.com",
    self: "https://example.com/newsletter/podcast.xml",
    artworkUrl: null,
    episodes: [],
    audioUrl: () => "",
  });
  assert.match(xml, /<title>Badtitle<\/title>/);
  assert.equal(
    episodeNotes({ subtitle: "Part one", body: "**Bold** and [a link](/x)." }),
    "Part one\n\nBold and a link.",
  );
  const long = episodeNotes({ subtitle: "", body: "word ".repeat(2000) });
  assert.equal(long.length, 4000);
  assert.ok(long.endsWith("…"));
});

test("artwork is cut square around its focal point, inside the image", () => {
  assert.deepEqual(squareAround(3000, 2000, null), {
    left: 500,
    top: 0,
    width: 2000,
    height: 2000,
  });
  assert.deepEqual(squareAround(3000, 2000, { x: 0, y: 0.5 }), {
    left: 0,
    top: 0,
    width: 2000,
    height: 2000,
  });
  assert.deepEqual(squareAround(3000, 2000, { x: 1, y: 0.5 }), {
    left: 1000,
    top: 0,
    width: 2000,
    height: 2000,
  });
  assert.deepEqual(squareAround(1500, 2400, { x: 0.5, y: 0.2 }), {
    left: 0,
    top: 0,
    width: 1500,
    height: 1500,
  });
});

test("what Apple and Spotify still need", () => {
  const empty = podcastChecks(emptyPodcastShow, {
    artwork: null,
    freeEpisodes: 0,
  });
  assert.deepEqual(
    empty.filter((check) => !check.ok).map((check) => check.id),
    ["description", "artwork", "category", "episode", "owner"],
  );
  const small = podcastChecks(show, {
    artwork: { width: 1200, height: 1600 },
    freeEpisodes: 2,
  });
  const artwork = small.find((check) => check.id === "artwork");
  assert.equal(artwork?.ok, false);
  assert.match(artwork?.detail ?? "", /1200 × 1600/);
  const ready = podcastChecks(show, {
    artwork: { width: 3000, height: 3000 },
    freeEpisodes: 1,
  });
  assert.ok(ready.every((check) => check.ok));
  // The owner's email is recommended, not required.
  assert.equal(ready.find((check) => check.id === "owner")?.required, false);
});

test("the show: Apple's categories only, https listing links, a language code", () => {
  assert.equal(
    podcastShowSchema.safeParse({
      category: "Business",
      subcategory: "Investing",
    }).success,
    true,
  );
  assert.equal(
    podcastShowSchema.safeParse({ category: "Business", subcategory: "Improv" })
      .success,
    false,
  );
  assert.equal(
    podcastShowSchema.safeParse({ category: "Cooking" }).success,
    false,
  );
  assert.equal(
    podcastShowSchema.safeParse({ appleUrl: "http://podcasts.apple.com/x" })
      .success,
    false,
  );
  assert.equal(
    podcastShowSchema.safeParse({ language: "en-GB" }).success,
    true,
  );
  assert.equal(
    podcastShowSchema.safeParse({ language: "English" }).success,
    false,
  );
});

test("an episode's length and clock, and the apps' subscribe links", () => {
  // Under a minute reads in seconds: a 4-second clip isn't "1 min".
  assert.equal(episodeLength(4), "4 sec");
  assert.equal(episodeLength(20), "20 sec");
  assert.equal(episodeLength(59), "59 sec");
  assert.equal(episodeLength(0.2), "1 sec");
  // From a minute up it rounds to the nearest minute, as before.
  assert.equal(episodeLength(59.6), "1 min");
  assert.equal(episodeLength(60), "1 min");
  assert.equal(episodeLength(61), "1 min");
  assert.equal(episodeLength(90), "2 min");
  assert.equal(episodeLength(60 * 60), "1 h");
  assert.equal(episodeLength(45 * 60), "45 min");
  assert.equal(episodeLength(65 * 60), "1 h 5 min");
  assert.equal(episodeLength(120 * 60), "2 h");
  assert.equal(playerTime(245), "4:05");
  assert.equal(playerTime(3729), "1:02:09");
  assert.equal(playerTime(Number.NaN), "0:00");
  assert.deepEqual(
    podcastAppLinks("https://example.com/newsletter/podcast.xml").map(
      (link) => link.href,
    ),
    [
      "podcast://example.com/newsletter/podcast.xml",
      "overcast://x-callback-url/add?url=https%3A%2F%2Fexample.com%2Fnewsletter%2Fpodcast.xml",
      "pktc://subscribe/example.com/newsletter/podcast.xml",
    ],
  );
});

test("an episode is the post: its words may be empty, and a paid one needs a lock", () => {
  const base = { title: "First episode", body: "", paidBody: "", access: null };
  const free = { audioId: "a".repeat(32), duration: 60, paid: false };
  assert.match(postIssues(base) ?? "", /Write the post/);
  assert.equal(postIssues({ ...base, episode: free }), null);
  assert.match(
    postIssues({ ...base, episode: { ...free, paid: true } }) ?? "",
    /needs a lock/,
  );
  // A paid episode under a lock is the paid part, with no words below it.
  const locked = {
    ...base,
    access: { rule: { paid: true as const }, paywall: null },
  };
  assert.equal(
    postIssues({ ...locked, episode: { ...free, paid: true } }),
    null,
  );
  assert.equal(
    hasPaidPart({ ...locked, episode: { ...free, paid: true } }),
    true,
  );
  assert.equal(hasPaidPart({ ...locked, episode: free }), false);
  // Its length is read from the file; a day at most.
  assert.equal(
    episodeSchema.safeParse({ ...free, duration: 0 }).success,
    false,
  );
  assert.equal(
    episodeSchema.safeParse({ ...free, duration: 24 * 60 * 60 + 1 }).success,
    false,
  );
});

test("an episode's email links to its page to listen, in both parts", async () => {
  const rendered = await renderNewsletterEmail(
    {
      title: "First episode",
      subtitle: "",
      cover: null,
      body: "Show notes",
      paidBody: "",
      access: null,
      preheader: "",
      authors: [],
      episode: { duration: 1830, paid: false },
    },
    "full",
    {
      siteName: "Fieldnotes",
      origin: "https://example.com",
      webUrl: "https://example.com/newsletter/first-episode",
      upgradeUrl: "https://example.com/pricing",
      postalAddress: "1 Harbour Row",
    },
  );
  assert.ok(rendered.html.includes("Listen to the episode (31 min)"));
  assert.ok(rendered.text.includes("Listen to the episode (31 min)"));
  assert.ok(
    rendered.links.includes("https://example.com/newsletter/first-episode"),
  );
  // An email-only post has no page to listen on: no button.
  const emailOnly = await renderNewsletterEmail(
    {
      title: "First episode",
      subtitle: "",
      cover: null,
      body: "Show notes",
      paidBody: "",
      access: null,
      preheader: "",
      authors: [],
      episode: { duration: 1830, paid: false },
    },
    "full",
    {
      siteName: "Fieldnotes",
      origin: "https://example.com",
      webUrl: null,
      upgradeUrl: "https://example.com/pricing",
      postalAddress: "1 Harbour Row",
    },
  );
  assert.ok(!emailOnly.html.includes("Listen to the episode"));
});

test("the request log leaves a private podcast feed's token out", () => {
  const token = `${"n".repeat(24)}.${"s".repeat(43)}`;
  assert.equal(
    loggedPath(`/newsletter/podcast/${token}.xml`),
    "/newsletter/podcast/:token.xml",
  );
  assert.equal(
    loggedPath(`/newsletter/podcast/${token}/post_1.mp3`),
    "/newsletter/podcast/:token/post_1.mp3",
  );
  // The public feed, audio and artwork as they are.
  assert.equal(
    loggedPath("/newsletter/podcast.xml"),
    "/newsletter/podcast.xml",
  );
  assert.equal(
    loggedPath("/newsletter/podcast/audio/post_1.mp3"),
    "/newsletter/podcast/audio/post_1.mp3",
  );
  assert.equal(
    loggedPath("/newsletter/podcast/artwork/abc-1.jpg"),
    "/newsletter/podcast/artwork/abc-1.jpg",
  );
  assert.equal(loggedPath("/newsletter/podcasting"), "/newsletter/podcasting");
});

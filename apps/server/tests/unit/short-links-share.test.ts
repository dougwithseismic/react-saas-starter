import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultLinkRotation,
  linkDeviceOf,
  linkPreviewSchema,
  linkRotationSchema,
  linkSubjectPath,
  linkTargetsSchema,
  rotationArms,
  shareKey,
  shareUtm,
} from "@repo/contracts";
import {
  isPreviewBot,
  locationFor,
  pickArm,
  previewPage,
  type ResolvedLink,
  routeFor,
  storedTargets,
  unitOf,
} from "../../src/modules/links/redirect.js";

const origin = "https://example.com";
const now = new Date("2026-12-09T12:00:00Z");
const link: ResolvedLink = {
  id: "link_1",
  key: "spring",
  destination: "/menu",
  utm: {},
  expiresAt: null,
  maxClicks: null,
  fallback: null,
  total: 0,
};
const iphone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const pixel =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const mac =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

test("a thing's address from its kind and slug", () => {
  assert.equal(linkSubjectPath("page", "home"), "/");
  assert.equal(linkSubjectPath("page", "about/team"), "/about/team");
  assert.equal(linkSubjectPath("post", "launch"), "/newsletter/launch");
  assert.equal(linkSubjectPath("product", "mug"), "/products/mug");
  assert.equal(linkSubjectPath("course", "intro"), "/courses/intro");
  assert.equal(linkSubjectPath("event", "meetup"), "/events/meetup");
});

test("a shared thing's key is its slug when that makes a valid key", () => {
  assert.equal(shareKey("spring-menu"), "spring-menu");
  assert.equal(shareKey("about/Our Team"), "our-team");
  // Too long: cut at a dash, never mid-word.
  assert.equal(
    shareKey("the-very-long-title-of-a-post-about-everything"),
    "the-very-long-title-of-a-post",
  );
  // Too short or nothing usable: a random key instead.
  assert.equal(shareKey("a"), "");
  assert.equal(shareKey("--"), "");
  assert.deepEqual(shareUtm("spring-menu"), { campaign: "spring-menu" });
});

test("devices: iPhone and iPad, Android, computers, and other phones", () => {
  assert.equal(linkDeviceOf(iphone), "ios");
  assert.equal(
    linkDeviceOf(
      "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
    ),
    "ios",
  );
  assert.equal(linkDeviceOf(pixel), "android");
  assert.equal(linkDeviceOf(mac), "desktop");
  assert.equal(linkDeviceOf("Opera/9.80 (J2ME/MIDP; Opera Mini/9.80)"), null);
  assert.equal(linkDeviceOf(undefined), "desktop");
});

test("device targets keep only devices with somewhere to go", () => {
  assert.deepEqual(
    linkTargetsSchema.parse({
      ios: "https://apps.apple.com/app/id1",
      android: "",
    }),
    { ios: "https://apps.apple.com/app/id1" },
  );
  assert.equal(
    linkTargetsSchema.safeParse({ ios: "javascript:alert(1)" }).success,
    false,
  );
  assert.deepEqual(
    storedTargets({ ios: "/app", tv: "/tv", android: 4, desktop: "" }),
    { ios: "/app" },
  );
  assert.deepEqual(storedTargets(null), {});
});

test("a device's own destination comes before the link's", () => {
  const targeted: ResolvedLink = {
    ...link,
    targets: {
      ios: "https://apps.apple.com/app/id1",
      android: "https://play.google.com/store/apps/details?id=x",
    },
  };
  assert.deepEqual(routeFor(targeted, { device: "ios", seed: "v" }, now), {
    destination: "https://apps.apple.com/app/id1",
    arm: null,
    pin: null,
  });
  assert.equal(
    routeFor(targeted, { device: "desktop", seed: "v" }, now).destination,
    "/menu",
  );
  assert.equal(
    routeFor(targeted, { device: null, seed: "v" }, now).destination,
    "/menu",
  );
  // An expired link goes to its fallback, whatever the device.
  assert.equal(
    routeFor(
      { ...targeted, maxClicks: 1, total: 1, fallback: "/sold-out" },
      { device: "ios", seed: "v" },
      now,
    ).destination,
    "/sold-out",
  );
  // Tags still go on a page of the site; not on an address elsewhere.
  assert.equal(
    locationFor(targeted, "click", origin, now, { device: "ios", seed: "v" }),
    "https://apps.apple.com/app/id1",
  );
});

test("a point lands on an arm by weight; arms at 0 get nobody", () => {
  const arms = [
    { key: "a", weight: 1 },
    { key: "b", weight: 0 },
    { key: "c", weight: 3 },
  ];
  assert.equal(pickArm(arms, 0)?.key, "a");
  assert.equal(pickArm(arms, 0.24)?.key, "a");
  assert.equal(pickArm(arms, 0.25)?.key, "c");
  assert.equal(pickArm(arms, 0.999)?.key, "c");
  assert.equal(pickArm([{ key: "a", weight: 0 }], 0.5), undefined);
  const point = unitOf("link_1|v:abc");
  assert.ok(point >= 0 && point < 1);
  assert.equal(unitOf("link_1|v:abc"), point);
});

test("rotation: each visitor keeps an arm, and the split follows the weights", () => {
  const rotation = {
    on: true,
    weight: 25,
    arms: [{ key: "b" as const, destination: "/menu-b", weight: 75 }],
  };
  const rotating: ResolvedLink = { ...link, rotation };
  const first = routeFor(rotating, { device: null, seed: "v:one" }, now);
  for (let again = 0; again < 5; again++)
    assert.deepEqual(
      routeFor(rotating, { device: null, seed: "v:one" }, now),
      first,
    );
  let b = 0;
  for (let at = 0; at < 2000; at++)
    if (routeFor(rotating, { device: null, seed: `v:${at}` }, now).arm === "b")
      b += 1;
  assert.ok(b > 1350 && b < 1650, `${b} of 2000 went to b`);
  // A bandit's shares decide over the weights.
  const shifted = { ...rotating, shares: { a: 1, b: 0 } };
  for (let at = 0; at < 50; at++)
    assert.deepEqual(
      routeFor(shifted, { device: null, seed: `v:${at}` }, now),
      { destination: "/menu", arm: "a", pin: null },
    );
  // A device's own destination still comes first; off, it doesn't rotate.
  assert.equal(
    routeFor(
      { ...rotating, targets: { ios: "/app" } },
      { device: "ios", seed: "v:one" },
      now,
    ).arm,
    null,
  );
  assert.deepEqual(
    routeFor(
      { ...rotating, rotation: { ...rotation, on: false } },
      { device: null, seed: "v:one" },
      now,
    ),
    { destination: "/menu", arm: null, pin: null },
  );
});

test("a rotation needs a second destination and some traffic when it's on", () => {
  assert.equal(linkRotationSchema.safeParse({}).success, true);
  assert.deepEqual(rotationArms(defaultLinkRotation, "/menu"), [
    { key: "a", destination: "/menu", weight: 50, pin: null },
  ]);
  const lonely = linkRotationSchema.safeParse({ on: true });
  assert.equal(lonely.success, false);
  assert.match(lonely.error?.issues[0]?.message ?? "", /second destination/);
  const empty = linkRotationSchema.safeParse({
    on: true,
    weight: 0,
    arms: [{ key: "b", destination: "/b", weight: 0 }],
  });
  assert.equal(empty.success, false);
  const twice = linkRotationSchema.safeParse({
    arms: [
      { key: "b", destination: "/b", weight: 10 },
      { key: "b", destination: "/c", weight: 10 },
    ],
  });
  assert.equal(twice.success, false);
  assert.equal(
    linkRotationSchema.safeParse({
      on: true,
      arms: [{ key: "b", destination: "ftp://x", weight: 10 }],
    }).success,
    false,
  );
  const fine = linkRotationSchema.parse({
    on: true,
    allocation: "bandit",
    reward: "revenue",
    arms: [{ key: "b", destination: "https://example.org/b", weight: 50 }],
  });
  assert.equal(fine.goal.events[0]?.name, "account.created");
});

test("a share card's fields: short, and images from the library or https", () => {
  assert.deepEqual(linkPreviewSchema.parse({}), {
    title: "",
    description: "",
    image: "",
  });
  assert.equal(
    linkPreviewSchema.safeParse({ image: "/media/abc/card.png" }).success,
    true,
  );
  assert.equal(
    linkPreviewSchema.safeParse({ image: "https://cdn.example.org/a.png" })
      .success,
    true,
  );
  for (const image of ["http://x.org/a.png", "//evil.org/a.png", "data:x"])
    assert.equal(linkPreviewSchema.safeParse({ image }).success, false, image);
  assert.equal(
    linkPreviewSchema.safeParse({ title: "x".repeat(101) }).success,
    false,
  );
});

test("social apps get a card; search engines and people get the redirect", () => {
  for (const agent of [
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Twitterbot/1.0",
    "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "WhatsApp/2.23.20.0",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "TelegramBot (like TwitterBot)",
  ])
    assert.equal(isPreviewBot(agent), true, agent);
  for (const agent of [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    iphone,
    undefined,
  ])
    assert.equal(isPreviewBot(agent), false, String(agent));
});

test("the card page escapes what it's given and sends people on", () => {
  const html = previewPage({
    title: 'Spring <menu> & "more"',
    description: "Fresh from the garden",
    image: "https://example.com/og/menu.png",
    url: "https://example.com/go/spring",
    location: "https://example.com/menu?utm_source=link&utm_campaign=spring",
    siteName: "Café",
  });
  assert.match(
    html,
    /<meta property="og:title" content="Spring &lt;menu&gt; &amp; &quot;more&quot;">/,
  );
  assert.match(
    html,
    /<meta property="og:image" content="https:\/\/example.com\/og\/menu.png">/,
  );
  assert.match(
    html,
    /<meta name="twitter:card" content="summary_large_image">/,
  );
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(
    html,
    /http-equiv="refresh" content="0;url=https:\/\/example.com\/menu\?utm_source=link&amp;utm_campaign=spring"/,
  );
  assert.doesNotMatch(html, /<menu>/);
  // No image: a small card, and no empty image tag.
  const plain = previewPage({
    title: "Menu",
    description: "",
    image: "",
    url: "https://example.com/go/spring",
    location: "/menu",
    siteName: "Café",
  });
  assert.match(plain, /content="summary"/);
  assert.doesNotMatch(plain, /og:image|og:description/);
});

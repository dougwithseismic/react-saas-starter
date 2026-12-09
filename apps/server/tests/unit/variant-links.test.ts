import assert from "node:assert/strict";
import test from "node:test";
import {
  linkPageSlug,
  linkTokenParam,
  rotationArms,
  samePage,
  shortLinkKeySchema,
  variantLinkKey,
  variantLinkUtm,
} from "@repo/contracts";
import {
  locationOf,
  type ResolvedLink,
  routeFor,
  storedPin,
  storedTargetPins,
} from "../../src/modules/links/redirect.js";
import {
  linkTokenTtlMs,
  readLinkToken,
  signLinkToken,
} from "../../src/modules/links/token.js";

// PRD 149, part A: the link token, and which pin each route carries.
const secret = "test-secret-with-at-least-thirty-two-characters";
const now = new Date("2026-12-09T12:00:00Z");
const pin = { experimentId: "exp_1", variantKey: "b" };

test("a link token names its link and pin, and only verifies unchanged", () => {
  const token = signLinkToken({ linkId: "link_1", pin }, secret, now);
  assert.match(token, /^[\w-]+\.[\w-]{22}$/);
  assert.deepEqual(readLinkToken(token, secret, now), {
    linkId: "link_1",
    pin,
  });
  // No pin: just the link.
  const plain = signLinkToken({ linkId: "link_1", pin: null }, secret, now);
  assert.deepEqual(readLinkToken(plain, secret, now), {
    linkId: "link_1",
    pin: null,
  });

  // Good for a day, not a moment longer.
  const almost = new Date(now.getTime() + linkTokenTtlMs - 1000);
  assert.ok(readLinkToken(token, secret, almost));
  const later = new Date(now.getTime() + linkTokenTtlMs);
  assert.equal(readLinkToken(token, secret, later), null);

  // Another secret, a changed payload or signature, or junk: ignored.
  assert.equal(readLinkToken(token, `${secret}-other`, now), null);
  const [payload = "", signature = ""] = token.split(".");
  const forged = Buffer.from(
    JSON.stringify({ l: "link_1", e: "exp_1", v: "c", x: 9_999_999_999 }),
  ).toString("base64url");
  assert.equal(readLinkToken(`${forged}.${signature}`, secret, now), null);
  const flipped = `${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`;
  assert.equal(readLinkToken(`${payload}.${flipped}`, secret, now), null);
  assert.equal(readLinkToken(`${payload}.${signature}.x`, secret, now), null);
  assert.equal(readLinkToken(payload, secret, now), null);
  assert.equal(readLinkToken("", secret, now), null);
  assert.equal(readLinkToken(null, secret, now), null);
  assert.equal(readLinkToken(`${token}${"a".repeat(500)}`, secret, now), null);
  // Signed but not a token's shape: ignored too.
  const odd = Buffer.from("not json").toString("base64url");
  const oddToken = signLinkToken({ linkId: "x", pin: null }, secret, now).split(
    ".",
  )[1];
  assert.equal(readLinkToken(`${odd}.${oddToken}`, secret, now), null);
  // A signed token with a broken pin keeps its link and drops the pin.
  const broken = signLinkToken(
    { linkId: "link_1", pin: { experimentId: "exp_1", variantKey: "z" } },
    secret,
    now,
  );
  assert.deepEqual(readLinkToken(broken, secret, now), {
    linkId: "link_1",
    pin: null,
  });
});

test("each route carries the pin of the destination it took", () => {
  const link: ResolvedLink = {
    id: "link_1",
    key: "spring",
    destination: "/menu",
    utm: {},
    expiresAt: null,
    maxClicks: 10,
    fallback: "/closed",
    total: 0,
    pin,
    targets: { ios: "/menu?app=1" },
    targetPins: { ios: { experimentId: "exp_1", variantKey: "c" } },
  };
  assert.deepEqual(routeFor(link, { device: null, seed: "v" }, now), {
    destination: "/menu",
    arm: null,
    pin,
  });
  assert.deepEqual(routeFor(link, { device: "ios", seed: "v" }, now), {
    destination: "/menu?app=1",
    arm: null,
    pin: { experimentId: "exp_1", variantKey: "c" },
  });
  // A device with no destination of its own takes the link's pin.
  assert.equal(routeFor(link, { device: "android", seed: "v" }, now).pin, pin);
  // Used up: the fallback pins nothing.
  assert.deepEqual(
    routeFor({ ...link, total: 10 }, { device: null, seed: "v" }, now),
    { destination: "/closed", arm: null, pin: null },
  );

  // Rotating: A is the link's own destination and pin, each arm its own.
  const rotating: ResolvedLink = {
    ...link,
    targets: {},
    targetPins: {},
    rotation: {
      on: true,
      weight: 50,
      arms: [
        {
          key: "b",
          destination: "/menu/winter",
          weight: 50,
          pin: { experimentId: "exp_2", variantKey: "a" },
        },
      ],
    },
  };
  const seen = new Map<string, unknown>();
  for (let at = 0; at < 40; at++) {
    const route = routeFor(rotating, { device: null, seed: `v:${at}` }, now);
    seen.set(route.arm ?? "", route.pin);
  }
  assert.deepEqual(seen.get("a"), pin);
  assert.deepEqual(seen.get("b"), { experimentId: "exp_2", variantKey: "a" });
  // An arm saved before pins existed has none.
  assert.deepEqual(
    rotationArms(
      { weight: 50, arms: [{ key: "b", destination: "/x", weight: 50 }] },
      "/menu",
    ).map((arm) => arm.pin),
    [null, null],
  );
});

test("the token rides along to pages of the site only", () => {
  const link = { key: "spring", utm: {} };
  const onSite = locationOf(
    link,
    "/menu?x=1#top",
    "click",
    "https://e.com",
    "tok",
  );
  const url = new URL(onSite, "https://e.com");
  assert.equal(url.pathname, "/menu");
  assert.equal(url.searchParams.get(linkTokenParam), "tok");
  assert.equal(url.searchParams.get("x"), "1");
  assert.equal(url.hash, "#top");
  // Elsewhere: no token, even when one is given.
  const away = locationOf(
    link,
    "https://other.example/x",
    "click",
    "https://e.com",
    "tok",
  );
  assert.equal(new URL(away).searchParams.get(linkTokenParam), null);
  // No token: the address as before.
  assert.equal(
    new URL(
      locationOf(link, "/menu", "click", "https://e.com"),
      "https://e.com",
    ).searchParams.get(linkTokenParam),
    null,
  );
});

test("stored pins read back safely, and pages compare by slug", () => {
  assert.equal(storedPin(null, null), null);
  assert.equal(storedPin("exp_1", null), null);
  assert.deepEqual(storedPin("exp_1", "b"), pin);
  assert.deepEqual(
    storedTargetPins({ ios: pin, toaster: pin, android: { variantKey: "b" } }),
    { ios: pin },
  );
  assert.deepEqual(storedTargetPins("nope"), {});

  assert.equal(linkPageSlug("/menu?x=1#y"), linkPageSlug("/menu"));
  assert.ok(samePage("/menu", "/menu?utm_source=x"));
  assert.ok(!samePage("/menu", "/menu/winter"));
  assert.ok(!samePage("/menu", "https://other.example/menu"));
});

// Part B: a link for each variant.
test("a variant's link is keyed and tagged by its page and variant", () => {
  assert.equal(variantLinkKey("spring-menu", "b"), "spring-menu-b");
  assert.equal(variantLinkKey("about/Our Team", "a"), "our-team-a");
  const long = variantLinkKey("a-very-long-page-name-for-the-spring-menu", "c");
  assert.equal(long, "a-very-long-page-name-for-the-c");
  assert.ok(shortLinkKeySchema.safeParse(long).success);
  assert.ok(long.length <= 32);
  // Nothing usable from the slug: the server picks a random key.
  assert.equal(variantLinkKey("", "a"), "");
  assert.equal(variantLinkKey("%%%", "a"), "");
  assert.deepEqual(variantLinkUtm("spring-menu", "b"), {
    campaign: "spring-menu",
    content: "variant-b",
  });
});

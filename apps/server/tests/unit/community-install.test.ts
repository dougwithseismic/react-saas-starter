import assert from "node:assert/strict";
import test from "node:test";
import {
  type CommunityNotification,
  communityPushEndpointOk,
  communityPushSubscriptionSchema,
} from "@repo/contracts";
import {
  pushKeysFrom,
  pushMessageFor,
} from "../../src/modules/community/push.js";
import {
  defaultManifestIcons,
  shortName,
  siteColor,
  webManifest,
} from "../../src/modules/seo/manifest.js";

/*
 * The installable app (PRD 102, part D) without a database: which push
 * services a browser may subscribe with, what a push says, that push is
 * off without all three VAPID settings, and the manifest's name, colours
 * and icons.
 */

const note = (
  over: Partial<CommunityNotification> = {},
): CommunityNotification => ({
  id: "n1",
  kind: "reply",
  detail: null,
  space: "Lounge",
  actors: ["Bo"],
  count: 1,
  title: "Launch week",
  excerpt: "",
  href: "/community/lounge/p1#reply-r1",
  read: false,
  at: "2026-12-04T10:00:00.000Z",
  ...over,
});

test("only a known push service's https address is taken", () => {
  for (const ok of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QGx",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ])
    assert.ok(communityPushEndpointOk(ok), ok);
  for (const bad of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://user:pass@fcm.googleapis.com/fcm/send/abc",
    "https://localhost/push",
    "https://fcm.googleapis.com.evil.test/x",
    "https://evilpush.apple.com.test/x",
    "https://169.254.169.254/latest",
    "not a url",
  ])
    assert.ok(!communityPushEndpointOk(bad), bad);
});

test("a subscription needs the browser's keys at their sizes", () => {
  const p256dh = "B".repeat(87);
  const auth = "a".repeat(22);
  const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
  const parsed = communityPushSubscriptionSchema.safeParse({
    endpoint,
    expirationTime: null,
    keys: { p256dh, auth },
  });
  assert.ok(parsed.success);
  assert.ok(!("expirationTime" in parsed.data));
  assert.ok(
    !communityPushSubscriptionSchema.safeParse({
      endpoint,
      keys: { p256dh: "short", auth },
    }).success,
  );
  assert.ok(
    !communityPushSubscriptionSchema.safeParse({
      endpoint,
      keys: { p256dh, auth: "a+b/".repeat(6) },
    }).success,
  );
});

test("push is off unless all three VAPID settings are there", () => {
  assert.equal(pushKeysFrom({}), null);
  assert.equal(
    pushKeysFrom({ VAPID_PUBLIC_KEY: "p", VAPID_PRIVATE_KEY: "k" }),
    null,
  );
  assert.deepEqual(
    pushKeysFrom({
      VAPID_PUBLIC_KEY: "p",
      VAPID_PRIVATE_KEY: "k",
      VAPID_SUBJECT: "mailto:owner@example.com",
    }),
    { publicKey: "p", privateKey: "k", subject: "mailto:owner@example.com" },
  );
});

test("one notification says what the bell says; several are counted", () => {
  const one = pushMessageFor([note()], { home: "/community" });
  assert.equal(one.title, "Bo replied to you");
  assert.equal(one.body, "Launch week");
  assert.equal(one.url, "/community/lounge/p1#reply-r1");
  assert.equal(one.tag, "community-n1");

  const many = pushMessageFor(
    [
      note(),
      note({ id: "n2", kind: "mention", actors: ["Cy"] }),
      note({ id: "n3", actors: ["Di"] }),
      note({ id: "n4", actors: ["Ed"] }),
    ],
    { home: "/community" },
  );
  assert.equal(many.title, "4 new notifications");
  assert.equal(many.url, "/community");
  assert.equal(many.tag, "community");
  // The first three, in order.
  assert.equal(many.body.split(" · ").length, 3);
  assert.ok(many.body.startsWith("Bo replied to you"));
  assert.ok(!many.body.includes("Ed"));
});

test("the manifest has the site's name, colours and home", () => {
  const manifest = webManifest({
    name: "Northwind Academy",
    summary: "Courses and community",
    start: "/home",
    styles: null,
    icon: null,
  });
  assert.equal(manifest.name, "Northwind Academy");
  assert.equal(manifest.short_name, "Northwind");
  assert.equal(manifest.description, "Courses and community");
  assert.equal(manifest.start_url, "/home");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
  assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);
  assert.deepEqual(manifest.icons, defaultManifestIcons);
  assert.ok(!("description" in webManifest({ ...base, summary: "" })));
});

const base = { name: "Site", start: "/", styles: null, icon: null };

test("the site's own icon comes first, and the starter's fill bigger sizes", () => {
  const small = webManifest({
    ...base,
    icon: {
      src: "/media/a/icon.png",
      width: 256,
      height: 256,
      type: "image/png",
    },
  });
  assert.deepEqual(
    small.icons.map((icon) => [icon.src, icon.sizes, icon.purpose]),
    [
      ["/media/a/icon.png", "256x256", undefined],
      ["/icons/icon-512.png", "512x512", undefined],
      ["/icons/icon-maskable-512.png", "512x512", "maskable"],
    ],
  );
  const big = webManifest({
    ...base,
    icon: {
      src: "/media/a/icon.png",
      width: 1024,
      height: 1024,
      type: "image/png",
    },
  });
  assert.deepEqual(
    big.icons.map((icon) => icon.src),
    ["/media/a/icon.png", "/icons/icon-maskable-512.png"],
  );
});

test("colours drop their alpha, and names shorten for the home screen", () => {
  const styles = {
    colors: [{ id: "primary", light: "#12345680" }],
  } as unknown as Parameters<typeof siteColor>[0];
  assert.equal(siteColor(styles, "primary"), "#123456");
  assert.equal(shortName("  Short  "), "Short");
  assert.equal(shortName("Supercalifragilistic school"), "Supercalifra");
  assert.equal(
    shortName("React SaaS Starter: the platform you own, down to the code"),
    "React SaaS",
  );
  assert.equal(shortName("Bloom | Yoga at home"), "Bloom");
  assert.equal(shortName("Northwind — courses"), "Northwind");
  assert.equal(shortName("Well-Being Club"), "Well-Being");
});

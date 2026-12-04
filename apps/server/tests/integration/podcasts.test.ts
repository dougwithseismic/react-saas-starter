import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type MediaAsset,
  newsletterPageSlugs,
  type PodcastAdmin,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import sharp from "sharp";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_podcasts_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

/** An MP3 as the library sniffs it: an ID3 tag, then MPEG frames. */
function mp3(frames = 64) {
  const tag = [0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0];
  const frame = new Array(417).fill(0);
  frame.splice(0, 4, 0xff, 0xfb, 0x90, 0x64);
  return new Uint8Array([
    ...tag,
    ...Array.from({ length: frames }, () => frame).flat(),
  ]);
}
const square = (side: number) =>
  sharp({
    create: { width: side, height: side, channels: 3, background: "#cc5533" },
  })
    .jpeg({ quality: 80 })
    .toBuffer();

/*
 * Podcasts (PRD 122, part A), against a database, a temporary media folder
 * and Stripe's signed fixtures (nothing reaches Stripe): a post with audio
 * is an episode; the public feed carries the free ones with Apple's tags
 * and their audio answers Range requests; a paid episode's audio opens
 * only to a reader past its lock; each signed-in member's private feed
 * carries the paid episodes their plan opens, checked on every fetch, so
 * a cancelled plan drops them and a reset address stops working; viewers
 * get no feed; Admin → Newsletter → Podcast checks the artwork Apple takes
 * and the feeds carry it as a square JPEG.
 */
test("podcasts: episodes, the public feed and members' private feeds", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "podcasts-int-"));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: dir,
    STRIPE_SECRET_KEY: "sk_test_starter_podcasts",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const unused = async () => {
    throw new Error("Stripe isn't called in tests");
  };
  const gateway: BillingGateway = {
    createCustomer: unused,
    createCheckout: unused,
    createPortal: unused,
    async listInvoices() {
      return [];
    },
    async findInvoiceForPayment() {
      return null;
    },
    async invoicePromotionCodes() {
      return [];
    },
  };
  const billing = createBilling(db, env, { analytics, gateway });
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env, undefined, billing);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const orgs: string[] = [];
  const posts: string[] = [];
  const assets: string[] = [];
  const stripeEvents: string[] = [];
  const [showBefore] = await db
    .select()
    .from(schema.newsletterPodcast)
    .where(eq(schema.newsletterPodcast.id, "podcast"));
  const pagesBefore = await db
    .select({ id: schema.pages.id })
    .from(schema.pages)
    .where(
      inArray(
        schema.pages.slug,
        Object.values(newsletterPageSlugs) as string[],
      ),
    );

  const call = (
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    app.request(path, {
      method,
      headers: {
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        ...(body !== undefined && !(body instanceof Uint8Array)
          ? { "content-type": "application/json" }
          : {}),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : {
            body:
              body instanceof Uint8Array
                ? (body as Uint8Array<ArrayBuffer>)
                : JSON.stringify(body),
          }),
    });
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function account(name: string, role?: "admin" | "viewer") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    await db
      .update(schema.user)
      .set({ emailVerified: true, ...(role ? { role } : {}) })
      .where(eq(schema.user.id, result.user.id));
    if (role === "admin")
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  const upload = async (cookie: string, file: Uint8Array, filename: string) => {
    const asset = await ok<MediaAsset>(
      await call(
        "POST",
        `/api/admin/media?filename=${encodeURIComponent(filename)}`,
        cookie,
        file,
        {
          "content-type": "application/octet-stream",
          "content-length": String(file.length),
        },
      ),
      201,
    );
    assets.push(asset.id);
    return asset;
  };
  const text = async (response: Response, status = 200) => {
    assert.equal(response.status, status, await response.clone().text());
    return response.text();
  };
  /** Stripe's webhook, with a fixture for this member's workspace. */
  async function stripe(
    fixture: string,
    organizationId: string,
    userId: string,
  ) {
    const event = JSON.parse(
      readFileSync(
        new URL(`../fixtures/stripe/${fixture}.json`, import.meta.url),
        "utf8",
      )
        .replaceAll("{{suffix}}", suffix)
        .replaceAll("{{organizationId}}", organizationId)
        .replaceAll("{{userId}}", userId),
    );
    const payload = JSON.stringify(event);
    stripeEvents.push(event.id);
    const delivered = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    assert.equal(delivered.status, 200, await delivered.clone().text());
  }

  try {
    const admin = await account("pod-admin", "admin");
    const member = await account("pod-member");
    const reader = await account("pod-reader");
    const viewer = await account("pod-viewer", "viewer");
    const workspace = await ok<{ id: string }>(
      await call("POST", "/api/auth/organization/create", member.cookie, {
        name: "Member's",
        slug: `pod-member-${suffix}`,
      }),
    );
    orgs.push(workspace.id);

    // No feed until the newsletter's post page is out.
    if (!pagesBefore.length)
      await text(await call("GET", "/newsletter/podcast.xml"), 404);
    await ok(await call("POST", "/api/admin/newsletter/pages", admin.cookie));

    // Audio goes in the library, but isn't served at /media.
    const sound = mp3();
    const audio = await upload(admin.cookie, sound, "Episode one.mp3");
    assert.equal(audio.kind, "audio");
    assert.equal(audio.mime, "audio/mpeg");
    assert.equal(
      (await call("GET", `/media/${audio.id}/original.mp3`)).status,
      404,
    );

    // A free episode and a members-only one, published on the web.
    async function episode(title: string, fields: Record<string, unknown>) {
      const created = await ok<{ id: string; updatedAt: string }>(
        await call("POST", "/api/admin/newsletter/posts", admin.cookie, {
          title,
        }),
        201,
      );
      posts.push(created.id);
      const saved = await ok<{ id: string; slug: string; episode: unknown }>(
        await call(
          "PUT",
          `/api/admin/newsletter/posts/${created.id}`,
          admin.cookie,
          { baseUpdatedAt: created.updatedAt, delivery: "web", ...fields },
        ),
      );
      await ok(
        await call(
          "POST",
          `/api/admin/newsletter/posts/${created.id}/publish`,
          admin.cookie,
        ),
      );
      return saved;
    }
    // A missing audio file is refused, and a paid episode needs a lock.
    const draft = await ok<{ id: string; updatedAt: string }>(
      await call("POST", "/api/admin/newsletter/posts", admin.cookie, {
        title: `Draft ${suffix}`,
      }),
      201,
    );
    posts.push(draft.id);
    const missing = await call(
      "PUT",
      `/api/admin/newsletter/posts/${draft.id}`,
      admin.cookie,
      {
        baseUpdatedAt: draft.updatedAt,
        episode: { audioId: "0".repeat(32), duration: 60 },
      },
    );
    assert.equal(missing.status, 400);
    assert.match(await missing.text(), /isn't in the library/);

    const free = await episode(`Free episode ${suffix}`, {
      body: "Show notes for everyone.",
      episode: { audioId: audio.id, duration: 1830, number: 1, season: 1 },
    });
    assert.deepEqual(free.episode, {
      audioId: audio.id,
      duration: 1830,
      number: 1,
      season: 1,
      type: "full",
      explicit: false,
      paid: false,
    });
    const paid = await episode(`Members episode ${suffix}`, {
      body: "",
      access: { rule: { paid: true }, paywall: null },
      episode: { audioId: audio.id, duration: 600, paid: true, type: "bonus" },
    });

    // The post's page has the player for everyone on the free episode,
    // and locks the paid one's.
    const page = async (slug: string, cookie?: string) =>
      (
        await ok<{
          newsletter: {
            post: { episode: { audio: { src: string } | null } | null };
          };
        }>(
          await call(
            "GET",
            `/api/pages?path=${encodeURIComponent(`/newsletter/${slug}`)}`,
            cookie,
          ),
        )
      ).newsletter.post.episode;
    assert.equal(
      (await page(free.slug))?.audio?.src,
      `/newsletter/podcast/audio/${free.id}.mp3`,
    );
    assert.equal((await page(paid.slug))?.audio, null);

    // The public feed: the free episode with Apple's tags, not the paid.
    const feed = await call("GET", "/newsletter/podcast.xml");
    assert.match(feed.headers.get("content-type") ?? "", /rss\+xml/);
    const xml = await text(feed);
    assert.match(
      xml,
      /xmlns:itunes="http:\/\/www\.itunes\.com\/dtds\/podcast-1\.0\.dtd"/,
    );
    assert.match(xml, new RegExp(`<title>Free episode ${suffix}</title>`));
    assert.doesNotMatch(xml, new RegExp(`Members episode ${suffix}`));
    assert.match(
      xml,
      new RegExp(
        `<enclosure url="http://localhost:4300/newsletter/podcast/audio/${free.id}\\.mp3" length="${sound.length}" type="audio/mpeg"/>`,
      ),
    );
    assert.match(xml, /<itunes:duration>1830<\/itunes:duration>/);
    assert.match(xml, /<itunes:episode>1<\/itunes:episode>/);
    assert.doesNotMatch(xml, /<itunes:block>/);

    // Free audio: whole, a range, HEAD, cached, and a range past the end.
    const audioPath = `/newsletter/podcast/audio/${free.id}.mp3`;
    const whole = await call("GET", audioPath);
    assert.equal(whole.status, 200);
    assert.equal(
      whole.headers.get("cross-origin-resource-policy"),
      "cross-origin",
    );
    assert.equal(whole.headers.get("cache-control"), "public, max-age=300");
    assert.equal(whole.headers.get("accept-ranges"), "bytes");
    assert.deepEqual(new Uint8Array(await whole.arrayBuffer()), sound);
    const part = await call("GET", audioPath, undefined, undefined, {
      range: "bytes=0-9",
    });
    assert.equal(part.status, 206);
    assert.equal(
      part.headers.get("content-range"),
      `bytes 0-9/${sound.length}`,
    );
    assert.deepEqual(
      new Uint8Array(await part.arrayBuffer()),
      sound.slice(0, 10),
    );
    const head = await call("HEAD", audioPath);
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), String(sound.length));
    const etag = whole.headers.get("etag") ?? "";
    assert.equal(
      (
        await call("GET", audioPath, undefined, undefined, {
          "if-none-match": etag,
        })
      ).status,
      304,
    );
    assert.equal(
      (
        await call("GET", audioPath, undefined, undefined, {
          range: `bytes=${sound.length + 10}-`,
        })
      ).status,
      416,
    );
    // The wrong extension isn't the episode.
    assert.equal(
      (await call("GET", `/newsletter/podcast/audio/${free.id}.m4a`)).status,
      404,
    );

    // The paid episode's audio is shut to visitors and to readers who
    // don't pass its lock.
    const paidPath = `/newsletter/podcast/audio/${paid.id}.mp3`;
    assert.equal((await call("GET", paidPath)).status, 403);
    assert.equal((await call("GET", paidPath, reader.cookie)).status, 403);
    assert.equal((await call("GET", paidPath, member.cookie)).status, 403);

    // Feed addresses: signed in only, not for viewers, the same each time.
    assert.equal(
      (await call("POST", "/api/newsletter/podcast/feed", undefined, {}))
        .status,
      401,
    );
    assert.equal(
      (await call("POST", "/api/newsletter/podcast/feed", viewer.cookie, {}))
        .status,
      403,
    );
    const mine = await ok<{ url: string }>(
      await call("POST", "/api/newsletter/podcast/feed", member.cookie, {}),
    );
    assert.match(
      mine.url,
      /^http:\/\/localhost:4300\/newsletter\/podcast\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.xml$/,
    );
    assert.deepEqual(
      await ok(
        await call("POST", "/api/newsletter/podcast/feed", member.cookie, {}),
      ),
      mine,
    );
    const [first, second] = await Promise.all([
      call("POST", "/api/newsletter/podcast/feed", reader.cookie, {}),
      call("POST", "/api/newsletter/podcast/feed", reader.cookie, {}),
    ]);
    const theirs = await ok<{ url: string }>(first);
    assert.deepEqual(await ok(second), theirs);
    const path = (address: string) => new URL(address).pathname;
    const privately = async (address: string) => {
      const response = await call("GET", path(address));
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(response.headers.get("x-robots-tag"), "noindex");
      const body = await text(response);
      assert.match(body, /<itunes:block>Yes<\/itunes:block>/);
      return body;
    };
    // Before paying: the free episode only.
    assert.doesNotMatch(await privately(mine.url), /Members episode/);
    // A forged signature isn't a feed.
    const [nonce] = path(mine.url).split("/").at(-1)?.split(".") ?? [];
    assert.equal(
      (await call("GET", `/newsletter/podcast/${nonce}.${"A".repeat(43)}.xml`))
        .status,
      404,
    );

    // Paying: Stripe's webhook writes the plan; their feed carries the paid
    // episode at its own address, and the site's player opens for them.
    await stripe("customer.subscription.created", workspace.id, member.id);
    const paying = await privately(mine.url);
    assert.match(paying, new RegExp(`Members episode ${suffix}`));
    const token = path(mine.url)
      .replace(/^\/newsletter\/podcast\//, "")
      .replace(/\.xml$/, "");
    const privateAudio = `/newsletter/podcast/${token}/${paid.id}.mp3`;
    assert.match(
      paying,
      new RegExp(`http://localhost:4300${privateAudio.replaceAll(".", "\\.")}`),
    );
    assert.match(paying, /<itunes:episodeType>bonus<\/itunes:episodeType>/);
    const heard = await call("GET", privateAudio);
    assert.equal(heard.status, 200);
    assert.equal(heard.headers.get("cache-control"), "private, no-store");
    assert.equal(
      heard.headers.get("cross-origin-resource-policy"),
      "cross-origin",
    );
    assert.equal((await call("GET", paidPath, member.cookie)).status, 200);
    assert.ok((await page(paid.slug, member.cookie))?.audio);
    // The reader's feed and token don't open it.
    assert.doesNotMatch(await privately(theirs.url), /Members episode/);
    const readerToken = path(theirs.url)
      .replace(/^\/newsletter\/podcast\//, "")
      .replace(/\.xml$/, "");
    assert.equal(
      (await call("GET", `/newsletter/podcast/${readerToken}/${paid.id}.mp3`))
        .status,
      404,
    );

    // Cancelled: the paid episode leaves their feed, and its audio shuts.
    await stripe("customer.subscription.deleted", workspace.id, member.id);
    assert.doesNotMatch(await privately(mine.url), /Members episode/);
    assert.equal((await call("GET", privateAudio)).status, 404);

    // A new address stops the old one.
    const reset = await ok<{ url: string }>(
      await call("POST", "/api/newsletter/podcast/feed", member.cookie, {
        reset: true,
      }),
    );
    assert.notEqual(reset.url, mine.url);
    assert.equal((await call("GET", path(mine.url))).status, 404);
    // Its audio addresses stop too, a free episode's included.
    assert.equal(
      (await call("GET", `/newsletter/podcast/${token}/${free.id}.mp3`)).status,
      404,
    );
    await privately(reset.url);

    // The audio's usage names the episodes.
    const detail = await ok<MediaAsset>(
      await call("GET", `/api/admin/media/${audio.id}`, admin.cookie),
    );
    assert.ok(
      detail.usedOn.some((use) => use.type === "post" && use.id === free.id),
    );

    // Admin → Newsletter → Podcast is the admins'.
    assert.equal(
      (await call("GET", "/api/admin/newsletter/podcast", member.cookie))
        .status,
      403,
    );
    const overview = await ok<PodcastAdmin>(
      await call("GET", "/api/admin/newsletter/podcast", admin.cookie),
    );
    assert.ok(overview.episodes.free >= 1);
    assert.ok(overview.episodes.paid >= 1);
    assert.ok(overview.privateFeeds >= 2);
    assert.equal(
      overview.checks.find((check) => check.id === "episode")?.ok,
      true,
    );
    // Artwork smaller than Apple's 1400 pixels is refused.
    const small = await upload(
      admin.cookie,
      new Uint8Array(await square(800)),
      "small.jpg",
    );
    const show = {
      ...overview.show,
      title: `The Show ${suffix}`,
      description: "Conversations about the work.",
      category: "Business",
      subcategory: "Entrepreneurship",
      ownerEmail: `owner-${suffix}@example.com`,
    };
    const refused = await call(
      "PUT",
      "/api/admin/newsletter/podcast",
      admin.cookie,
      {
        ...show,
        artworkId: small.id,
      },
    );
    assert.equal(refused.status, 400);
    assert.match(await refused.text(), /1400 pixels/);
    // A subcategory of another category is refused.
    assert.equal(
      (
        await call("PUT", "/api/admin/newsletter/podcast", admin.cookie, {
          ...show,
          subcategory: "Comedy Interviews",
        })
      ).status,
      400,
    );
    const art = await upload(
      admin.cookie,
      new Uint8Array(await square(1600)),
      "art.jpg",
    );
    const saved = await ok<PodcastAdmin>(
      await call("PUT", "/api/admin/newsletter/podcast", admin.cookie, {
        ...show,
        artworkId: art.id,
      }),
    );
    assert.equal(saved.ready, true);
    assert.equal(saved.title, `The Show ${suffix}`);
    assert.ok(saved.artwork);
    const audited = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, admin.id));
    assert.ok(
      audited.some((row) => row.action === "newsletter.podcast_updated"),
    );

    // The feeds carry the show and its artwork, a square JPEG.
    const described = await text(await call("GET", "/newsletter/podcast.xml"));
    assert.match(described, new RegExp(`<title>The Show ${suffix}</title>`));
    assert.match(
      described,
      /<itunes:category text="Business">\s*<itunes:category text="Entrepreneurship"\/>\s*<\/itunes:category>/,
    );
    assert.match(described, /<itunes:email>owner-/);
    assert.match(
      described,
      new RegExp(
        `<itunes:image href="http://localhost:4300${saved.artwork.url.replaceAll(".", "\\.")}"/>`,
      ),
    );
    const jpeg = await call("GET", saved.artwork.url);
    assert.equal(jpeg.status, 200);
    assert.equal(jpeg.headers.get("content-type"), "image/jpeg");
    assert.equal(
      jpeg.headers.get("cross-origin-resource-policy"),
      "cross-origin",
    );
    const meta = await sharp(Buffer.from(await jpeg.arrayBuffer())).metadata();
    assert.equal(meta.format, "jpeg");
    assert.equal(meta.width, 1600);
    assert.equal(meta.height, 1600);
    // Only the current artwork, at its current revision.
    assert.equal(
      (
        await call(
          "GET",
          saved.artwork.url.replace(/-[0-9a-f]+\.jpg$/, "-00000000.jpg"),
        )
      ).status,
      404,
    );
    // The library file replaced since by one too small: not served.
    const shrunk = new Uint8Array(await square(800));
    await ok(
      await call(
        "PUT",
        `/api/admin/media/${art.id}/file`,
        admin.cookie,
        shrunk,
        {
          "content-type": "application/octet-stream",
          "content-length": String(shrunk.length),
        },
      ),
    );
    const replaced = await ok<PodcastAdmin>(
      await call("GET", "/api/admin/newsletter/podcast", admin.cookie),
    );
    assert.ok(replaced.artwork);
    assert.notEqual(replaced.artwork.url, saved.artwork.url);
    assert.equal((await call("GET", replaced.artwork.url)).status, 404);
  } finally {
    if (posts.length)
      await db
        .delete(schema.newsletterPosts)
        .where(inArray(schema.newsletterPosts.id, posts));
    if (assets.length)
      await db
        .delete(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, assets));
    await db
      .delete(schema.newsletterPodcast)
      .where(eq(schema.newsletterPodcast.id, "podcast"));
    if (showBefore)
      await db.insert(schema.newsletterPodcast).values(showBefore);
    if (!pagesBefore.length)
      await db
        .delete(schema.pages)
        .where(
          inArray(
            schema.pages.slug,
            Object.values(newsletterPageSlugs) as string[],
          ),
        );
    if (stripeEvents.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, stripeEvents));
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    // The audit log is append-only; its rows stay.
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});

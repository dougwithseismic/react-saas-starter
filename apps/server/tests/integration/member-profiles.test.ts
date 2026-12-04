import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type AdminProfile,
  type MyProfile,
  memberProfilePageSlug,
  type ProfileView,
  readOnlyMessage,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import sharp from "sharp";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { initials, maskEmail } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { templateRows } from "../../src/modules/pages/template-patch.js";
import { CookieJar } from "../fixtures/passkey.js";

/*
 * Member profiles (PRD 101, part A2), against a database: a member saves
 * their own profile; handles are unique, kept from the site's words and
 * change once a month, the old one moving to the new; who sees a page
 * (visitors, members, read-only accounts, admins, and no one for a banned
 * member); the photo, cropped and kept private, behind a link that opens
 * only that file; Admin → Users, masked for a read-only account, with an
 * admin's change and reset audited; and the profile beside community
 * posts, as it allows.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

test("member profiles: handles, who sees a page, the photo, admins and community posts", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const mediaDir = await mkdtemp(join(tmpdir(), "member-profiles-"));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: mediaDir,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const spaceIds: string[] = [];
  const pageIds: string[] = [];
  // The member's page as it was, put back at the end.
  let hadPage: typeof schema.pages.$inferSelect | undefined;
  let address = 0;
  const ip = () =>
    `10.91.${Math.floor(address / 250)}.${(address++ % 250) + 1}`;

  async function request(
    method: string,
    path: string,
    options: {
      cookie?: string;
      json?: unknown;
      bytes?: Uint8Array<ArrayBuffer>;
    } = {},
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: ip(),
        ...(options.json === undefined
          ? {}
          : { "content-type": "application/json" }),
        ...(options.bytes
          ? { "content-type": "application/octet-stream" }
          : {}),
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      ...(options.json === undefined
        ? {}
        : { body: JSON.stringify(options.json) }),
      ...(options.bytes ? { body: options.bytes } : {}),
    });
  }
  async function ok<T = Json>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function refused(response: Response, status: number) {
    const text = await response.text();
    assert.equal(response.status, status, text);
    return text;
  }
  async function account(name: string) {
    const response = await request("POST", "/api/auth/sign-up/email", {
      json: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = (await response.json()) as { user: { id: string } };
    users.push(result.user.id);
    return { id: result.user.id, cookie: new CookieJar(response).header() };
  }
  const handle = (name: string) => `${name}-${suffix}`;
  const save = (cookie: string, change: Json = {}, current?: MyProfile) =>
    request("PUT", "/api/members/profile", {
      cookie,
      json: {
        handle: current?.handle,
        displayName: current?.ownDisplayName ?? "",
        bio: current?.bio ?? "",
        location: current?.location ?? "",
        links: current?.links ?? [],
        visibility: current?.visibility ?? "members",
        ...change,
      },
    });
  const mine = async (cookie: string) =>
    ok<MyProfile>(await request("GET", "/api/members/profile", { cookie }));
  const viewAs = (at: string, cookie?: string) =>
    request("GET", `/api/members/profiles/${at}`, { cookie });
  const photo = async (width: number, height: number, color: string) =>
    new Uint8Array(
      await sharp({
        create: { width, height, channels: 3, background: color },
      })
        .png()
        .toBuffer(),
    );
  async function until<T>(read: () => Promise<T | undefined>) {
    for (let tries = 0; tries < 50; tries++) {
      const found = await read();
      if (found !== undefined) return found;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail("never happened");
  }
  const audited = (action: string, targetId: string) =>
    until(async () => {
      const [row] = await db
        .select()
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.action, action),
            eq(schema.auditLog.targetId, targetId),
          ),
        );
      return row;
    });

  try {
    const ada = await account("ada");
    const bo = await account("bo");
    const cy = await account("cy");
    const admin = await account("admin");
    const viewer = await account("viewer");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));

    /* A member's own profile -------------------------------------------- */

    assert.equal((await request("GET", "/api/members/profile")).status, 401);
    assert.equal((await save("", { handle: handle("x") })).status, 401);
    const fresh = await mine(ada.cookie);
    assert.equal(fresh.saved, false);
    assert.equal(fresh.visibility, "members", "members only by default");
    assert.equal(fresh.displayName, "ada");
    // A suggestion from their name, until they save one.
    assert.match(fresh.handle, /^ada(-[a-z0-9]+)?$/);
    assert.equal(fresh.readOnly, false);
    // Not saved yet: no page, and no photo.
    assert.equal((await viewAs(fresh.handle, bo.cookie)).status, 404);
    await refused(
      await request("PUT", "/api/members/profile/avatar", {
        cookie: ada.cookie,
        bytes: await photo(64, 64, "#36c"),
      }),
      409,
    );

    const saved = await ok<MyProfile>(
      await save(ada.cookie, {
        handle: ` @${handle("Ada").toUpperCase()} `,
        displayName: "Ada L.",
        bio: "Builds things.\n\nLikes maps.",
        location: "Lisbon",
        links: [{ label: "Site", url: "https://example.com/ada" }],
      }),
    );
    assert.equal(saved.saved, true);
    assert.equal(saved.handle, handle("ada"));
    assert.equal(saved.displayName, "Ada L.");
    assert.equal(saved.handleFreeAt, null, "a first handle isn't a change");
    // Taken, reserved, unknown fields and http links are refused.
    assert.match(
      await refused(await save(bo.cookie, { handle: handle("ada") }), 409),
      /taken/,
    );
    await refused(await save(bo.cookie, { handle: "admin" }), 400);
    await refused(
      await request("PUT", "/api/members/profile", {
        cookie: bo.cookie,
        json: {
          handle: handle("bo"),
          displayName: "",
          bio: "",
          location: "",
          links: [],
          visibility: "members",
          role: "admin",
        },
      }),
      400,
    );
    await refused(
      await save(bo.cookie, {
        handle: handle("bo"),
        links: [{ url: "http://example.com" }],
      }),
      400,
    );
    const boSaved = await ok<MyProfile>(
      await save(bo.cookie, { handle: handle("bo"), displayName: "Bo" }),
    );

    /* Who sees a page ---------------------------------------------------- */

    const members = await viewAs(handle("ada"), bo.cookie);
    const seen = await ok<ProfileView>(members);
    assert.equal(seen.kind, "profile");
    assert.equal(members.headers.get("x-robots-tag"), "noindex");
    assert.match(members.headers.get("cache-control") ?? "", /no-store/);
    if (seen.kind !== "profile") throw new Error("not a profile");
    assert.equal(seen.profile.displayName, "Ada L.");
    assert.equal(seen.profile.bio, "Builds things.\n\nLikes maps.");
    assert.equal(seen.mine, false);
    assert.equal(seen.manage, null);
    // A signed-in member gets the account's id, to message them (PRD 118).
    assert.equal(seen.userId, ada.id);
    assert.equal(
      JSON.stringify(seen).includes("example.com/ada"),
      true,
      "links show",
    );
    assert.equal(JSON.stringify(seen).includes("@example.com"), false);
    // Members only: not to a visitor, nor to the shared read-only demo
    // login, which anyone can use (PRD 114); an admin gets a link to
    // manage it.
    await refused(await viewAs(handle("ada")), 404);
    await refused(await viewAs(handle("ada"), viewer.cookie), 404);
    const adminView = await ok<ProfileView>(
      await viewAs(handle("ada"), admin.cookie),
    );
    assert.equal(
      adminView.kind === "profile" && adminView.manage,
      `/admin/users?selected=${ada.id}`,
    );
    const own = await ok<ProfileView>(await viewAs(handle("ada"), ada.cookie));
    assert.equal(own.kind === "profile" && own.mine, true);

    // Public: anyone with the link, still kept out of search engines.
    let current = await ok<MyProfile>(
      await save(ada.cookie, { visibility: "public" }, saved),
    );
    const visitor = await viewAs(handle("ada"));
    assert.equal(visitor.status, 200);
    const visited = (await visitor.clone().json()) as ProfileView;
    assert.equal(visited.kind === "profile" && visited.userId, null);
    assert.equal(visitor.headers.get("x-robots-tag"), "noindex");

    // Hidden: only the member and admins (not a read-only account).
    current = await ok<MyProfile>(
      await save(ada.cookie, { visibility: "hidden" }, current),
    );
    await refused(await viewAs(handle("ada"), bo.cookie), 404);
    await refused(await viewAs(handle("ada"), viewer.cookie), 404);
    await refused(await viewAs(handle("ada")), 404);
    assert.equal((await viewAs(handle("ada"), ada.cookie)).status, 200);
    assert.equal((await viewAs(handle("ada"), admin.cookie)).status, 200);
    current = await ok<MyProfile>(
      await save(ada.cookie, { visibility: "public" }, current),
    );

    // A banned member's page shows no one but admins.
    await db
      .update(schema.user)
      .set({ banned: true })
      .where(eq(schema.user.id, bo.id));
    await refused(await viewAs(handle("bo"), ada.cookie), 404);
    assert.equal((await viewAs(handle("bo"), admin.cookie)).status, 200);
    await db
      .update(schema.user)
      .set({ banned: false })
      .where(eq(schema.user.id, bo.id));

    // The page itself: one system page at every handle, kept out of search
    // engines, carrying no one's details.
    const row = templateRows().find(
      (page) => page.slug === memberProfilePageSlug,
    );
    assert.ok(row);
    [hadPage] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.slug, memberProfilePageSlug));
    const published = {
      title: row.title,
      description: row.description,
      content: row.content,
    };
    if (hadPage)
      await db
        .update(schema.pages)
        .set({
          published: hadPage.published ?? published,
          publishedAt: hadPage.publishedAt ?? new Date(),
        })
        .where(eq(schema.pages.id, hadPage.id));
    else {
      const id = crypto.randomUUID();
      pageIds.push(id);
      await db.insert(schema.pages).values({
        id,
        slug: row.slug,
        title: row.title,
        description: row.description,
        content: row.content,
        published,
        publishedAt: new Date(),
      });
    }
    const page = await request(
      "GET",
      `/api/pages?path=${encodeURIComponent(`/members/${handle("ada")}`)}`,
    );
    const pageBody = await ok<Json>(page);
    assert.equal(pageBody.page?.slug, memberProfilePageSlug);
    assert.deepEqual(pageBody.memberProfile, { handle: handle("ada") });
    assert.equal(page.headers.get("x-robots-tag"), "noindex");
    assert.equal(page.headers.get("cache-control"), "public, max-age=60");
    assert.equal(JSON.stringify(pageBody).includes("Builds things"), false);
    assert.equal(JSON.stringify(pageBody).includes("Ada L."), false);

    /* Handles change once a month; the old one moves -------------------- */

    current = await ok<MyProfile>(
      await save(ada.cookie, { handle: handle("ada-two") }, current),
    );
    assert.equal(current.handle, handle("ada-two"));
    assert.ok(current.handleFreeAt, "the next change waits a month");
    assert.match(
      await refused(
        await save(ada.cookie, { handle: handle("ada-three") }, current),
        409,
      ),
      /change it again/i,
    );
    // Other fields still save meanwhile.
    current = await ok<MyProfile>(
      await save(ada.cookie, { location: "Porto" }, current),
    );
    // The old handle moves, and nobody else can take it.
    const moved = await ok<ProfileView>(await viewAs(handle("ada"), bo.cookie));
    assert.deepEqual(moved, { kind: "moved", handle: handle("ada-two") });
    assert.match(
      await refused(
        await save(bo.cookie, { handle: handle("ada") }, boSaved),
        409,
      ),
      /taken/,
    );
    // Even a public profile's old address moves in the browser, never with
    // a 301 a browser would keep: the handle can be someone's again.
    assert.deepEqual(
      await ok(
        await request(
          "GET",
          `/api/pages/moved?path=${encodeURIComponent(`/members/${handle("ada")}`)}`,
        ),
      ),
      { to: null },
    );
    // A month on, it can change again, and both old handles follow.
    await db
      .update(schema.memberProfiles)
      .set({ handleChangedAt: new Date(Date.now() - 31 * 86_400_000) })
      .where(eq(schema.memberProfiles.userId, ada.id));
    current = await ok<MyProfile>(
      await save(ada.cookie, { handle: handle("ada-three") }, current),
    );
    for (const old of ["ada", "ada-two"])
      assert.deepEqual(
        await ok<ProfileView>(await viewAs(handle(old), bo.cookie)),
        { kind: "moved", handle: handle("ada-three") },
      );
    // A public profile's old handle says where it went to anyone, a
    // members-only one's to no visitor.
    assert.deepEqual(await ok<ProfileView>(await viewAs(handle("ada"))), {
      kind: "moved",
      handle: handle("ada-three"),
    });
    current = await ok<MyProfile>(
      await save(ada.cookie, { visibility: "members" }, current),
    );
    await refused(await viewAs(handle("ada")), 404);

    /* The photo ---------------------------------------------------------- */

    await refused(
      await request("PUT", "/api/members/profile/avatar", {
        cookie: ada.cookie,
        bytes: new TextEncoder().encode(
          '<svg xmlns="http://www.w3.org/2000/svg"/>',
        ) as Uint8Array<ArrayBuffer>,
      }),
      415,
    );
    await refused(
      await request("PUT", "/api/members/profile/avatar", {
        cookie: ada.cookie,
        bytes: new Uint8Array(950 * 1024),
      }),
      413,
    );
    const withPhoto = await ok<MyProfile>(
      await request("PUT", "/api/members/profile/avatar", {
        cookie: ada.cookie,
        bytes: await photo(900, 600, "#c33"),
      }),
    );
    assert.ok(withPhoto.avatar);
    assert.match(withPhoto.avatar, /\?exp=\d+&sig=/);
    const [asset] = await db
      .select()
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.uploadedBy, ada.id));
    assert.ok(asset);
    assert.equal(asset.visibility, "private");
    assert.equal(asset.folder, "Profiles");
    // The link opens the photo for anyone, cropped square...
    const file = await request("GET", withPhoto.avatar);
    assert.equal(file.status, 200);
    const image = await sharp(
      new Uint8Array(await file.arrayBuffer()),
    ).metadata();
    assert.equal(image.format, "webp");
    assert.equal(image.width, image.height);
    // ...and only it: another private file under the same signature
    // doesn't open, nor the same file without one.
    const boPhoto = await ok<MyProfile>(
      await request("PUT", "/api/members/profile/avatar", {
        cookie: bo.cookie,
        bytes: await photo(300, 300, "#3c3"),
      }),
    );
    assert.ok(boPhoto.avatar);
    const [boAsset] = await db
      .select({ id: schema.mediaAssets.id })
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.uploadedBy, bo.id));
    assert.ok(boAsset);
    const swapped = withPhoto.avatar.replace(asset.id, boAsset.id);
    assert.notEqual(swapped, withPhoto.avatar);
    assert.notEqual((await request("GET", swapped)).status, 200);
    assert.notEqual(
      (await request("GET", withPhoto.avatar.replace(/\?.*$/, ""))).status,
      200,
    );
    // The same link all day, so pages showing it cache.
    assert.equal((await mine(ada.cookie)).avatar, withPhoto.avatar);
    // A new photo replaces the old, whose file goes.
    const replaced = await ok<MyProfile>(
      await request("PUT", "/api/members/profile/avatar", {
        cookie: ada.cookie,
        bytes: await photo(400, 800, "#33c"),
      }),
    );
    assert.notEqual(replaced.avatar, withPhoto.avatar);
    const adaAssets = await db
      .select({ id: schema.mediaAssets.id })
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.uploadedBy, ada.id));
    assert.equal(adaAssets.length, 1);
    assert.notEqual(adaAssets[0]?.id, asset.id);

    /* Read-only accounts look but don't save ----------------------------- */

    const viewerOwn = await mine(viewer.cookie);
    assert.equal(viewerOwn.readOnly, true);
    assert.match(
      await refused(await save(viewer.cookie, { handle: handle("vw") }), 403),
      new RegExp(readOnlyMessage.slice(0, 20)),
    );

    /* Admin → Users ------------------------------------------------------- */

    const adminPath = `/api/admin/members/profiles/${ada.id}`;
    await refused(await request("GET", adminPath, { cookie: bo.cookie }), 403);
    const full = await ok<AdminProfile>(
      await request("GET", adminPath, { cookie: admin.cookie }),
    );
    assert.equal(full.masked, false);
    assert.equal(full.handle, handle("ada-three"));
    assert.equal(full.location, "Porto");
    assert.ok(full.avatar);
    // A read-only account sees a real member as the users list does: names
    // by their initials, the handle by its first letter, and not what they
    // wrote about themselves or their photo (PRD 114).
    const masked = await ok<AdminProfile>(
      await request("GET", adminPath, { cookie: viewer.cookie }),
    );
    assert.equal(masked.masked, true);
    assert.equal(masked.handle, maskEmail(handle("ada-three")));
    assert.equal(masked.ownDisplayName, initials(full.ownDisplayName));
    assert.equal(masked.accountName, initials(full.accountName));
    assert.equal(masked.bio, "");
    assert.equal(masked.location, "");
    assert.deepEqual(masked.links, []);
    assert.equal(masked.avatar, null);
    await refused(
      await request("PATCH", adminPath, {
        cookie: viewer.cookie,
        json: { bio: "" },
      }),
      403,
    );
    // No profile yet: nothing to change.
    const none = await ok<AdminProfile>(
      await request("GET", `/api/admin/members/profiles/${cy.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.equal(none.saved, false);
    await refused(
      await request("PATCH", `/api/admin/members/profiles/${cy.id}`, {
        cookie: admin.cookie,
        json: { bio: "" },
      }),
      404,
    );

    // An admin changes what breaks the rules: audited by field, not by
    // what the member wrote; a new handle leaves no redirect and doesn't
    // start the member's month.
    const changed = await ok<AdminProfile>(
      await request("PATCH", adminPath, {
        cookie: admin.cookie,
        json: { bio: "", handle: handle("ada-four") },
      }),
    );
    assert.equal(changed.bio, "");
    assert.equal(changed.handle, handle("ada-four"));
    await refused(await viewAs(handle("ada-three"), bo.cookie), 404);
    const updatedLog = await audited("user.profile_updated", ada.id);
    assert.equal(updatedLog.actorId, admin.id);
    assert.deepEqual(
      (updatedLog.details as { fields?: string[] }).fields?.sort(),
      ["bio", "handle"],
    );
    assert.equal(JSON.stringify(updatedLog.details).includes("Builds"), false);
    // Taking the photo off deletes it.
    const noPhoto = await ok<AdminProfile>(
      await request("PATCH", adminPath, {
        cookie: admin.cookie,
        json: { removeAvatar: true },
      }),
    );
    assert.equal(noPhoto.avatar, null);
    assert.equal(
      (
        await db
          .select({ id: schema.mediaAssets.id })
          .from(schema.mediaAssets)
          .where(eq(schema.mediaAssets.uploadedBy, ada.id))
      ).length,
      0,
    );

    // Reset: a new member-… handle, every old one stops working, the rest
    // cleared; who sees it stays.
    await ok(
      await request("PATCH", adminPath, {
        cookie: admin.cookie,
        json: { displayName: "Rude name", location: "Somewhere" },
      }),
    );
    const reset = await ok<AdminProfile>(
      await request("POST", `${adminPath}/reset`, { cookie: admin.cookie }),
    );
    assert.match(reset.handle ?? "", /^member-[a-f0-9]{6}$/);
    assert.equal(reset.ownDisplayName, "");
    assert.equal(reset.location, "");
    assert.deepEqual(reset.links, []);
    assert.equal(reset.visibility, "members");
    assert.equal(reset.handleChangedAt, null);
    for (const old of ["ada", "ada-two", "ada-four"])
      await refused(await viewAs(handle(old), bo.cookie), 404);
    const resetLog = await audited("user.profile_reset", ada.id);
    // The log keeps the handle it had.
    assert.equal(
      (resetLog.details as { handle?: string }).handle,
      handle("ada-four"),
    );
    // The member sees it as reset, and may choose a new handle at once.
    const afterReset = await mine(ada.cookie);
    assert.equal(afterReset.handle, reset.handle);
    assert.equal(afterReset.displayName, "ada");
    assert.equal(afterReset.handleFreeAt, null);

    /* Beside community posts --------------------------------------------- */

    const spaceSlug = `profiles-${suffix}`;
    const made = await ok<Json>(
      await request("POST", "/api/admin/community/spaces", {
        cookie: admin.cookie,
        json: {
          name: "Profiles",
          slug: spaceSlug,
          type: "discussion",
          access: { signedIn: true },
        },
      }),
      201,
    );
    spaceIds.push(made.id);
    current = await ok<MyProfile>(
      await save(ada.cookie, {
        handle: handle("ada"),
        displayName: "Ada L.",
        visibility: "members",
      }),
    );
    await ok(
      await request("PUT", "/api/members/profile/avatar", {
        cookie: ada.cookie,
        bytes: await photo(200, 200, "#c3c"),
      }),
    );
    const post = await ok<Json>(
      await request("POST", `/api/community/spaces/${spaceSlug}/posts`, {
        cookie: ada.cookie,
        json: {
          title: "Hello",
          body: `Hi from Ada ${suffix}`,
          link: null,
          question: false,
        },
      }),
      201,
    );
    const authorFor = async (cookie: string, id = post.id) => {
      const feed = await ok<Json>(
        await request("GET", `/api/community/feed?space=${spaceSlug}`, {
          cookie,
        }),
      );
      const card = [...feed.pinned, ...feed.posts].find(
        (each: Json) => each.id === id,
      );
      assert.ok(card, "the post is in the feed");
      return card.author as Json;
    };
    const asMember = await authorFor(bo.cookie);
    assert.equal(asMember.name, "Ada L.");
    assert.equal(asMember.path, `/members/${handle("ada")}`);
    assert.match(asMember.image ?? "", /\?exp=\d+&sig=/);
    // Hidden: the name alone, with no photo, not even the account's, and
    // no link.
    const picture = "https://example.com/ada.png";
    await db
      .update(schema.user)
      .set({ image: picture })
      .where(eq(schema.user.id, ada.id));
    current = await ok<MyProfile>(
      await save(ada.cookie, { visibility: "hidden" }, current),
    );
    const asHidden = await authorFor(bo.cookie);
    assert.equal(asHidden.name, "Ada L.");
    assert.equal(asHidden.path, null);
    assert.equal(asHidden.image, null);
    // With its photo taken off, the account's picture shows where the
    // profile's would.
    current = await ok<MyProfile>(
      await save(ada.cookie, { visibility: "members" }, current),
    );
    const removed = await ok<MyProfile>(
      await request("DELETE", "/api/members/profile/avatar", {
        cookie: ada.cookie,
      }),
    );
    assert.equal(removed.avatar, null);
    assert.equal((await authorFor(bo.cookie)).image, picture);
    // A member without a profile shows as before: their account's name.
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, cy.id));
    const cyPost = await ok<Json>(
      await request("POST", `/api/community/spaces/${spaceSlug}/posts`, {
        cookie: cy.cookie,
        json: { title: "Hi", body: "From Cy", link: null, question: false },
      }),
      201,
    );
    const asBefore = await authorFor(bo.cookie, cyPost.id);
    assert.equal(asBefore.name, "cy");
    assert.equal(asBefore.path, null);
    assert.equal(asBefore.image, null);
  } finally {
    if (spaceIds.length) {
      await db
        .delete(schema.communityPosts)
        .where(inArray(schema.communityPosts.spaceId, spaceIds));
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    }
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (hadPage)
      await db
        .update(schema.pages)
        .set({ published: hadPage.published, publishedAt: hadPage.publishedAt })
        .where(eq(schema.pages.id, hadPage.id));
    if (users.length) {
      await db
        .delete(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.uploadedBy, users));
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    await pool.end();
    await rm(mediaDir, { recursive: true, force: true });
  }
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { demosActorId, type MediaAsset } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import sharp from "sharp";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAudit } from "../../src/modules/audit/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { demoMediaId, demoRevision } from "../../src/modules/demo/clips.js";
import {
  applyDemoPlan,
  type DemoApplyResult,
  type DemoPlan,
  storageTargetOf,
} from "../../src/modules/demo/publish.js";
import {
  createMedia,
  type MediaFileColumns,
  mediaFileColumns,
  mediaFilesOf,
  prepareMediaFile,
} from "../../src/modules/media/service.js";
import { diskStorage } from "../../src/modules/media/storage.js";

// PRD 89: a video's captions, poster and other format in the media library,
// against a real database, with files in a temporary folder.

const encode = (text: string) => new TextEncoder().encode(text);
// The first bytes of an MP4 and a WebM: enough for the library to know
// them, which is all it reads of a video.
const mp4 = (marker: string) => {
  const brands = "isom\0\0\x02\0isomiso2avc1mp41";
  const box = `\0\0\0${String.fromCharCode(8 + brands.length)}ftyp${brands}`;
  return Uint8Array.from(`${box}\0\0\0\x08free${marker}`, (char) =>
    char.charCodeAt(0),
  );
};
const webm = (marker: string) =>
  Uint8Array.from([
    0x1a,
    0x45,
    0xdf,
    0xa3,
    0x9f,
    0x42,
    0x82,
    0x84,
    ...encode(`webm${marker}`),
  ]);
const captions =
  "WEBVTT\n\n00:00:00.000 --> 00:00:02.500\nShare your link\n\n00:00:02.500 --> 00:00:05.000\nEarn on every sale\n";

test("video companions: captions upload, poster and other format, uses and publishing", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "video-int-"));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: dir,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const assets: string[] = [];

  const signUp = async (name: string) => {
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
      .set({ role: "admin" })
      .where(eq(schema.user.id, result.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  };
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
  const upload = async (cookie: string, file: Uint8Array, filename: string) =>
    call(
      "POST",
      `/api/admin/media?filename=${encodeURIComponent(filename)}`,
      cookie,
      file,
      {
        "content-type": "application/octet-stream",
        "content-length": String(file.length),
      },
    );
  const uploaded = async (cookie: string, file: Uint8Array, name: string) => {
    const response = await upload(cookie, file, name);
    assert.equal(response.status, 201, await response.clone().text());
    const asset = (await response.json()) as MediaAsset;
    assets.push(asset.id);
    return asset;
  };
  const errorOf = async (response: Response) =>
    ((await response.json()) as { error: { code: string; message: string } })
      .error;

  try {
    const admin = await signUp("video-admin");

    // Captions are taken as WebVTT only, checked line by line.
    const vtt = await uploaded(admin.cookie, encode(captions), "clip.vtt");
    assert.equal(vtt.kind, "captions");
    assert.equal(vtt.mime, "text/vtt");
    assert.equal(vtt.url, `/media/${vtt.id}/original.vtt`);
    assert.equal(vtt.video, null);
    const served = await call("GET", vtt.src);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("content-type"), "text/vtt; charset=utf-8");
    assert.match(
      served.headers.get("content-security-policy") ?? "",
      /default-src 'none'; sandbox/,
    );
    assert.equal(await served.text(), captions);
    const refusals: [Uint8Array, RegExp][] = [
      [encode("1\n00:00:01,000 --> 00:00:02,000\nHello\n"), /SRT subtitle/],
      [
        encode("WEBVTT\n\n00:00:02.000 --> 00:00:01.000\nHi\n"),
        /ends before it starts/,
      ],
      [encode("WEBVTT\n\nNOTE nothing else\n"), /holds no captions/],
      [
        Uint8Array.from([
          ...encode("WEBVTT\n\n00:00.000 --> 00:01.000\n"),
          0xff,
        ]),
        /isn't UTF-8/,
      ],
    ];
    for (const [bytes, message] of refusals) {
      const refused = await upload(admin.cookie, bytes, "bad.vtt");
      assert.equal(refused.status, 415, String(message));
      assert.match((await errorOf(refused)).message, message);
    }

    // A video, its WebM and a poster.
    const video = await uploaded(
      admin.cookie,
      mp4("one"),
      "Refer and earn.mp4",
    );
    assert.equal(video.kind, "video");
    assert.deepEqual(video.video, {
      poster: null,
      captions: null,
      alternate: null,
    });
    const other = await uploaded(
      admin.cookie,
      webm("one"),
      "Refer and earn.webm",
    );
    const second = await uploaded(admin.cookie, mp4("two"), "Another.mp4");
    const poster = await uploaded(
      admin.cookie,
      new Uint8Array(
        await sharp({
          create: { width: 320, height: 200, channels: 3, background: "#123" },
        })
          .jpeg()
          .toBuffer(),
      ),
      "poster.jpg",
    );

    // Each companion must be the right kind of file, and only a video has them.
    const link = (id: string, change: Record<string, unknown>) =>
      call("PATCH", `/api/admin/media/${id}`, admin.cookie, change);
    const wrong: [string, Record<string, unknown>, RegExp][] = [
      [
        video.id,
        { poster: vtt.id },
        /poster must be an image; clip\.vtt isn't/,
      ],
      [
        video.id,
        { captions: poster.id },
        /captions must be a WebVTT captions file/,
      ],
      [
        video.id,
        { alternate: second.id },
        /must be a WebM: this video is already MP4/,
      ],
      [video.id, { alternate: video.id }, /can't be its own other format/],
      [poster.id, { poster: poster.id }, /Only a video has a poster/],
    ];
    for (const [id, change, message] of wrong) {
      const refused = await link(id, change);
      assert.equal(refused.status, 400, String(message));
      const error = await errorOf(refused);
      assert.equal(error.code, "INVALID_REQUEST");
      assert.match(error.message, message);
    }
    assert.equal(
      (await link(video.id, { poster: "f".repeat(32) })).status,
      400,
      "a file that isn't in the library",
    );
    assert.equal((await link(video.id, { poster: "nope" })).status, 400);

    const linked = await link(video.id, {
      poster: poster.id,
      captions: vtt.id,
      alternate: other.id,
      alt: "A partner copies their referral link.",
    });
    assert.equal(linked.status, 200, await linked.clone().text());
    const withCompanions = (await linked.json()) as MediaAsset;
    assert.equal(withCompanions.alt, "A partner copies their referral link.");
    assert.equal(withCompanions.video?.poster?.id, poster.id);
    assert.equal(withCompanions.video?.poster?.kind, "image");
    assert.equal(withCompanions.video?.captions?.filename, "clip.vtt");
    assert.equal(withCompanions.video?.alternate?.mime, "video/webm");

    // A companion is used by its video, so it can't be deleted from under it.
    const usedPoster = (await (
      await call("GET", `/api/admin/media/${poster.id}`, admin.cookie)
    ).json()) as MediaAsset;
    assert.deepEqual(
      usedPoster.usedOn.map((use) => [use.type, use.id, use.title, use.edit]),
      [
        [
          "media",
          video.id,
          "Refer and earn.mp4 (its poster)",
          `/admin/media?selected=${video.id}`,
        ],
      ],
    );
    const usedCaptions = (await (
      await call("GET", `/api/admin/media/${vtt.id}`, admin.cookie)
    ).json()) as MediaAsset;
    assert.equal(
      usedCaptions.usedOn[0]?.title,
      "Refer and earn.mp4 (its captions)",
    );
    const kept = await call(
      "DELETE",
      `/api/admin/media/${vtt.id}`,
      admin.cookie,
    );
    assert.equal(kept.status, 409);
    assert.match((await errorOf(kept)).message, /its captions/);
    // The list counts captions as their own kind.
    const list = await call(
      "GET",
      "/api/admin/media?kind=captions",
      admin.cookie,
    );
    const listed = (await list.json()) as {
      assets: MediaAsset[];
      counts: { captions: number };
    };
    assert.ok(listed.counts.captions >= 1);
    assert.ok(listed.assets.every((asset) => asset.kind === "captions"));
    assert.ok(listed.assets.some((asset) => asset.id === vtt.id));

    // Pages and docs get the video's player in their manifest, its poster
    // with an entry of its own.
    const media = createMedia(db, {
      storage: diskStorage(dir),
      secret: env.BETTER_AUTH_SECRET,
      docVideos: () => [
        {
          slug: "/docs/the-affiliate-program",
          title: "The affiliate program",
          path: "/docs/the-affiliate-program",
          ids: [video.id],
        },
      ],
    });
    const manifest = await media.manifestOf([video.id]);
    assert.deepEqual(manifest[video.id]?.video, {
      sources: [
        { src: other.src, type: "video/webm" },
        { src: video.src, type: "video/mp4" },
      ],
      poster: poster.url,
      captions: vtt.src,
      uploadedAt: manifest[video.id]?.video?.uploadedAt,
    });
    assert.equal(manifest[poster.id]?.width, 320);
    assert.ok(manifest[poster.id]?.srcset);
    // A doc that plays it is a use too.
    const inDocs = await media.get(video.id);
    assert.deepEqual(
      inDocs?.usedOn.map((use) => [use.type, use.title, use.path]),
      [["doc", "The affiliate program (docs)", "/docs/the-affiliate-program"]],
    );

    // Taking a companion off frees it.
    const unlinked = await link(video.id, { captions: null });
    assert.equal(unlinked.status, 200);
    assert.equal(((await unlinked.json()) as MediaAsset).video?.captions, null);
    assert.equal(
      (await call("DELETE", `/api/admin/media/${vtt.id}`, admin.cookie)).status,
      204,
    );
    assets.splice(assets.indexOf(vtt.id), 1);

    // A replacement can't make a video the same type as its other format,
    // either way round.
    const replaceWith = (id: string, bytes: Uint8Array) =>
      call("PUT", `/api/admin/media/${id}/file`, admin.cookie, bytes, {
        "content-type": "application/octet-stream",
      });
    const sameAsOther = await replaceWith(video.id, webm("swap"));
    assert.equal(sameAsOther.status, 409);
    assert.match(
      (await errorOf(sameAsOther)).message,
      /Refer and earn\.webm is this video's other format, and it's WebM too/,
    );
    const otherSame = await replaceWith(other.id, mp4("swap"));
    assert.equal(otherSame.status, 409);
    assert.match(
      (await errorOf(otherSame)).message,
      /Refer and earn\.mp4 is this video's other format, and it's MP4 too/,
    );
    // The same type is fine, and a page never plays two of one type: a
    // same-type other format (set by hand) is left out.
    assert.equal((await replaceWith(video.id, mp4("three"))).status, 200);
    await db
      .update(schema.mediaAssets)
      .set({ alternateId: second.id })
      .where(eq(schema.mediaAssets.id, video.id));
    const sameType = await media.manifestOf([video.id]);
    assert.deepEqual(
      sameType[video.id]?.video?.sources.map((each) => each.type),
      ["video/mp4"],
    );

    // The demo publisher (demo/publish.ts): this machine uploads the files,
    // the server points fixed ids at them, never at files storage lacks.
    const storage = diskStorage(dir);
    const feature = `test-${suffix}`;
    const audit = createAudit(db);
    const prepareClip = async (marker: string) =>
      Promise.all(
        (
          [
            ["video", "demo.mp4", mp4(`demo-${suffix}-${marker}`)],
            ["webm", "demo.webm", webm(`demo-${suffix}-${marker}`)],
            [
              "poster",
              "demo-poster.jpg",
              new Uint8Array(
                await sharp({
                  create: {
                    width: 640,
                    height: 360,
                    channels: 3,
                    background: "#345",
                  },
                })
                  .jpeg()
                  .toBuffer(),
              ),
            ],
            ["captions", "demo.vtt", encode(captions)],
          ] as const
        ).map(async ([role, filename, bytes]) => {
          // As the publisher does: the revision from the file as recorded.
          const revision = demoRevision(bytes);
          const prepared = await prepareMediaFile(bytes);
          const id = demoMediaId(feature, role);
          return {
            file: {
              role,
              id,
              filename,
              revision,
              columns: mediaFileColumns(prepared),
            },
            uploads: mediaFilesOf(id, revision, prepared),
          };
        }),
      );
    const planOf = (
      files: Awaited<ReturnType<typeof prepareClip>>,
      alt = "A demo.",
    ): DemoPlan => ({
      version: 1,
      storage: storageTargetOf({ MEDIA_DIR: dir }),
      clips: [{ feature, alt, files: files.map((each) => each.file) }],
    });
    const run = (plan: DemoPlan, apply: boolean) =>
      applyDemoPlan({
        media,
        audit,
        storage: storageTargetOf({ MEDIA_DIR: dir }),
        site: "localhost:4300",
        plan,
        apply,
      });
    const ids = (["video", "webm", "poster", "captions"] as const).map((role) =>
      demoMediaId(feature, role),
    );
    assets.push(...ids);
    const entries = async () =>
      (
        await db
          .select()
          .from(schema.auditLog)
          .where(inArray(schema.auditLog.targetId, ids))
      ).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const actions = (result: DemoApplyResult) =>
      result.clips[0]?.files.map((each) => [
        each.role,
        each.action,
        each.missing,
      ]);

    const first = await prepareClip("1");
    // A dry run before the upload: everything to add, nothing there yet.
    const preview = await run(planOf(first), false);
    assert.equal(preview.site, "localhost:4300");
    assert.equal(preview.applied, false);
    assert.deepEqual(actions(preview), [
      ["poster", "create", first[2]?.uploads.length],
      ["captions", "create", 1],
      ["webm", "create", 1],
      ["video", "create", 1],
    ]);
    assert.equal(preview.clips[0]?.relink, true);
    assert.equal(
      (
        await db
          .select()
          .from(schema.mediaAssets)
          .where(inArray(schema.mediaAssets.id, ids))
      ).length,
      0,
    );
    // Applying before the files are there is refused, for the first one.
    await assert.rejects(
      run(planOf(first), true),
      /demo-poster\.jpg \([0-9a-f]{32}\) can't point at revision [0-9a-f]{8}: \d+ of its \d+ files aren't in storage/,
    );
    for (const each of first.flatMap((file) => file.uploads))
      await storage.put(each.key, each.data, each.type);
    const published = await run(planOf(first), true);
    assert.deepEqual(
      actions(published)?.map(([role, action]) => [role, action]),
      [
        ["poster", "create"],
        ["captions", "create"],
        ["webm", "create"],
        ["video", "create"],
      ],
    );
    const live = await media.get(demoMediaId(feature, "video"));
    assert.equal(live.url, `/media/${live.id}/original.mp4`);
    assert.equal(live.folder, "Demos");
    assert.equal(live.alt, "A demo.");
    assert.equal(live.video?.poster?.id, demoMediaId(feature, "poster"));
    assert.equal(live.video?.captions?.id, demoMediaId(feature, "captions"));
    assert.equal(live.video?.alternate?.id, demoMediaId(feature, "webm"));
    const posterNow = await media.get(demoMediaId(feature, "poster"));
    assert.ok(posterNow.renditions.length > 0, "the poster's WebP sizes");
    // Each write is in the audit log, by the demo publisher.
    const logged = await entries();
    assert.deepEqual(
      logged.map((each) => [each.action, each.targetLabel]),
      [
        ["media.uploaded", "demo-poster.jpg"],
        ["media.uploaded", "demo.vtt"],
        ["media.uploaded", "demo.webm"],
        ["media.uploaded", "demo.mp4"],
        ["media.updated", "demo.mp4"],
      ],
    );
    assert.ok(logged.every((each) => each.actorId === demosActorId));
    assert.equal(logged[0]?.actorEmail, "Demo publisher");
    assert.deepEqual(logged[3]?.details, {
      filename: "demo.mp4",
      mime: "video/mp4",
      bytes: first[0]?.file.columns.bytes,
      revision: first[0]?.file.revision,
    });

    // The same files again change nothing.
    const again = await run(planOf(first), true);
    assert.ok(again.clips[0]?.files.every((each) => each.action === "keep"));
    assert.equal(again.clips[0]?.relink, false);
    assert.equal((await entries()).length, 5);
    // A kept file storage lost is found, and not pointed at until it's back.
    const lost = first[2]?.uploads[1]?.key as string;
    await storage.remove([lost]);
    const checked = await run(planOf(first), false);
    assert.deepEqual(checked.clips[0]?.files[0], {
      role: "poster",
      id: demoMediaId(feature, "poster"),
      action: "keep",
      missing: 1,
    });
    await assert.rejects(
      run(planOf(first), true),
      /1 of its \d+ files isn't in storage/,
    );
    const back = first[2]?.uploads[1];
    if (back) await storage.put(back.key, back.data, back.type);

    // A new recording replaces the videos in place; the old revision's
    // files stay for pages still loading them, handed back to remove later.
    const second2 = await prepareClip("2");
    second2[2] = first[2] as (typeof second2)[number];
    second2[3] = first[3] as (typeof second2)[number];
    for (const each of second2.flatMap((file) => file.uploads))
      await storage.put(each.key, each.data, each.type);
    const replaced = await run(planOf(second2, "A better demo."), true);
    assert.deepEqual(
      actions(replaced)?.map(([role, action]) => [role, action]),
      [
        ["poster", "rename"],
        ["captions", "rename"],
        ["webm", "replace"],
        ["video", "replace"],
      ],
    );
    const oldVideo = first[0]?.uploads[0]?.key as string;
    assert.ok(replaced.clips[0]?.retired.includes(oldVideo));
    assert.ok(await storage.head(oldVideo), "kept for now");
    const after = await media.get(demoMediaId(feature, "video"));
    assert.equal(after.url, live.url);
    assert.equal(after.revision, second2[0]?.file.revision);
    assert.equal(after.alt, "A better demo.");
    const body = await call("GET", after.src);
    assert.deepEqual(
      new Uint8Array(await body.arrayBuffer()),
      mp4(`demo-${suffix}-2`),
    );
    const later = (await entries()).slice(5);
    assert.deepEqual(
      later.map((each) => each.action),
      ["media.updated", "media.updated", "media.replaced", "media.replaced"],
    );
    assert.equal(later[3]?.details.from, first[0]?.file.revision);

    // A file can't become another kind under its id.
    await assert.rejects(
      media.adopt(
        demoMediaId(feature, "video"),
        {
          filename: "demo.mp4",
          folder: "Demos",
          alt: "A demo.",
          revision: "ffffffff",
          columns: second2[3]?.file.columns as MediaFileColumns,
        },
        { apply: false },
      ),
      /demo\.mp4 is a video; this file is WebVTT/,
    );
  } finally {
    if (assets.length) {
      // Companions first: a video points at them.
      await db
        .update(schema.mediaAssets)
        .set({ posterId: null, captionsId: null, alternateId: null })
        .where(inArray(schema.mediaAssets.id, assets));
      await db
        .delete(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, assets));
    }
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});

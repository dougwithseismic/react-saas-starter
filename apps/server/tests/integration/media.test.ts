import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  AnswerPage,
  MediaAsset,
  MediaList,
  SitePage,
} from "@repo/contracts";
import { createDatabase, desc, eq, inArray, schema } from "@repo/db";
import sharp from "sharp";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createMedia } from "../../src/modules/media/service.js";
import { diskStorage } from "../../src/modules/media/storage.js";

// PRD 75: uploads end to end against a real database, with files kept in a
// temporary folder. No bucket, no network.

const photo = (width: number, height: number, background = "#3366cc") =>
  sharp({ create: { width, height, channels: 3, background } })
    .jpeg({ quality: 90 })
    .withMetadata({ exif: { IFD0: { Copyright: "A photographer" } } })
    .toBuffer();

// Random pixels compress badly: a PNG well over the 1 MB JSON limit.
const noisy = (size: number) =>
  sharp(
    Buffer.from(
      Array.from({ length: size * size * 3 }, () =>
        Math.floor(Math.random() * 256),
      ),
    ),
    {
      raw: { width: size, height: size, channels: 3 },
    },
  )
    .png({ compressionLevel: 0 })
    .toBuffer();

test("media library: upload, serve, use, replace and delete, admins only", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "media-int-"));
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
  const pageId = `page-media-${suffix}`;
  const slug = `media-${suffix}`;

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
    if (role)
      await db
        .update(schema.user)
        .set({ role })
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
  const upload = (
    cookie: string,
    file: Uint8Array,
    filename: string,
    folder?: string,
  ) =>
    call(
      "POST",
      `/api/admin/media?filename=${encodeURIComponent(filename)}${folder ? `&folder=${encodeURIComponent(folder)}` : ""}`,
      cookie,
      file,
      {
        "content-type": "application/octet-stream",
        "content-length": String(file.length),
      },
    );
  const errorOf = async (response: Response) =>
    ((await response.json()) as { error: { code: string; message: string } })
      .error;
  const files = async () =>
    (await readdir(dir, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
      .sort();

  try {
    // Only admins upload; viewers can look.
    const jpeg = new Uint8Array(await photo(2400, 1600));
    assert.equal((await upload("", jpeg, "x.jpg")).status, 401);
    const member = await account("media-member");
    assert.equal((await upload(member.cookie, jpeg, "x.jpg")).status, 403);
    assert.equal(
      (await call("GET", "/api/admin/media", member.cookie)).status,
      403,
    );
    const viewer = await account("media-viewer", "viewer");
    assert.equal((await upload(viewer.cookie, jpeg, "x.jpg")).status, 403);
    assert.equal(
      (await call("GET", "/api/admin/media", viewer.cookie)).status,
      200,
    );
    const admin = await account("media-admin", "admin");

    // A JPEG becomes WebP sizes up to 1920, with a placeholder and colour.
    const uploaded = await upload(
      admin.cookie,
      jpeg,
      "Team photo.jpg",
      "People",
    );
    assert.equal(uploaded.status, 201, await uploaded.clone().text());
    const asset = (await uploaded.json()) as MediaAsset;
    assets.push(asset.id);
    assert.match(asset.id, /^[0-9a-f]{32}$/);
    assert.equal(asset.kind, "image");
    assert.equal(asset.mime, "image/jpeg");
    assert.equal(asset.filename, "Team photo.jpg");
    assert.equal(asset.folder, "People");
    assert.equal(asset.width, 2400);
    assert.equal(asset.height, 1600);
    assert.deepEqual(
      asset.renditions.map((each) => each.width),
      [320, 640, 960, 1280, 1920],
    );
    // Pages store an address that doesn't name a width, so replacing the
    // file never shrinks an embed; it serves the largest WebP.
    assert.equal(asset.url, `/media/${asset.id}/original.jpg`);
    assert.equal(asset.src, `/media/${asset.id}/1920.webp?v=${asset.revision}`);
    assert.equal(
      asset.thumb,
      `/media/${asset.id}/640.webp?v=${asset.revision}`,
    );
    assert.match(asset.placeholder ?? "", /^data:image\/webp;base64,/);
    assert.match(asset.color ?? "", /^#[0-9a-f]{6}$/);
    assert.deepEqual(asset.uploadedBy, { id: admin.id, name: "media-admin" });
    assert.deepEqual(asset.usedOn, []);
    assert.equal((await files()).length, 6, "the original and five sizes");

    // Served with a year's cache at its versioned address.
    const served = await call("GET", asset.src);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("content-type"), "image/webp");
    assert.equal(
      served.headers.get("cache-control"),
      "public, max-age=31536000, immutable",
    );
    assert.equal(
      served.headers.get("cross-origin-resource-policy"),
      "cross-origin",
    );
    const servedBytes = Buffer.from(await served.arrayBuffer());
    assert.equal(servedBytes.length, asset.renditions.at(-1)?.bytes);
    assert.equal((await sharp(servedBytes).metadata()).width, 1920);
    assert.equal(
      (await sharp(servedBytes).metadata()).exif,
      undefined,
      "no EXIF served",
    );
    // Unversioned, briefly; a width between sizes gets the next one down.
    const unversioned = await call("GET", asset.url);
    assert.equal(
      unversioned.headers.get("cache-control"),
      "public, max-age=300",
    );
    const between = await call("GET", `/media/${asset.id}/700.webp`);
    assert.equal(
      (await sharp(Buffer.from(await between.arrayBuffer())).metadata()).width,
      640,
    );
    const tiny = await call("GET", `/media/${asset.id}/10.webp`);
    assert.equal(
      (await sharp(Buffer.from(await tiny.arrayBuffer())).metadata()).width,
      320,
    );
    // The raster original isn't public: its largest WebP answers instead.
    const original = await call("GET", asset.url);
    assert.equal(original.headers.get("content-type"), "image/webp");
    assert.equal(
      (await sharp(Buffer.from(await original.arrayBuffer())).metadata()).width,
      1920,
    );
    // HEAD answers with the headers alone, opening no file.
    const head = await call("HEAD", asset.src);
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-type"), "image/webp");
    assert.equal(
      head.headers.get("content-length"),
      String(asset.renditions.at(-1)?.bytes),
    );
    assert.equal(await head.text(), "");
    // A browser's copy is still good.
    const etag = served.headers.get("etag") ?? "";
    assert.equal(
      (
        await call("GET", asset.src, undefined, undefined, {
          "if-none-match": etag,
        })
      ).status,
      304,
    );
    assert.equal(
      (await call("GET", `/media/${"0".repeat(32)}/320.webp`)).status,
      404,
    );
    assert.equal(
      (await call("GET", `/media/${asset.id}/../../etc/passwd`)).status,
      404,
    );
    assert.equal(
      (await call("GET", `/media/${asset.id}/evil.html`)).status,
      404,
    );
    // Admins can download the file as uploaded.
    const download = await call(
      "GET",
      `/api/admin/media/${asset.id}/original`,
      admin.cookie,
    );
    assert.equal(download.status, 200);
    assert.equal(download.headers.get("content-type"), "image/jpeg");
    assert.match(
      download.headers.get("content-disposition") ?? "",
      /attachment; filename\*=UTF-8''Team%20photo\.jpg/,
    );
    assert.equal((await download.arrayBuffer()).byteLength, jpeg.length);
    const downloadHead = await call(
      "HEAD",
      `/api/admin/media/${asset.id}/original`,
      admin.cookie,
    );
    assert.equal(downloadHead.status, 200);
    assert.equal(
      downloadHead.headers.get("content-length"),
      String(jpeg.length),
    );
    assert.equal(await downloadHead.text(), "");
    assert.equal(
      (await call("GET", `/api/admin/media/${asset.id}/original`)).status,
      401,
    );
    // Viewers see the library, but not originals: they keep the metadata
    // (a photo's location) the public sizes leave out.
    for (const method of ["GET", "HEAD"]) {
      const viewed = await call(
        method,
        `/api/admin/media/${asset.id}/original`,
        viewer.cookie,
      );
      assert.equal(viewed.status, 403, method);
      await viewed.arrayBuffer();
    }
    assert.equal(
      (await call("GET", `/api/admin/media/${asset.id}`, viewer.cookie)).status,
      200,
    );

    // Refused by their bytes, whatever the name says, with the reason.
    const notes = await upload(
      admin.cookie,
      new TextEncoder().encode("shopping list: eggs"),
      "photo.jpg",
    );
    assert.equal(notes.status, 415);
    const notesError = await errorOf(notes);
    assert.equal(notesError.code, "UNSUPPORTED_MEDIA_TYPE");
    assert.match(notesError.message, /doesn't recognise/);
    const heic = new Uint8Array(32);
    heic.set([
      0,
      0,
      0,
      24,
      ...new TextEncoder().encode("ftypheic\0\0\0\0mif1heic"),
    ]);
    assert.match(
      (await errorOf(await upload(admin.cookie, heic, "IMG_0001.jpg"))).message,
      /HEIC/,
    );
    const script = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const scripted = await upload(admin.cookie, script, "logo.svg");
    assert.equal(scripted.status, 415);
    assert.match((await errorOf(scripted)).message, /script/);
    // Too large for an image, refused before it's processed.
    const huge = new Uint8Array(21 * 1024 * 1024);
    huge.set([0xff, 0xd8, 0xff, 0xe0]);
    const tooLarge = await upload(admin.cookie, huge, "huge.jpg");
    assert.equal(tooLarge.status, 413);
    assert.match(
      (await errorOf(tooLarge)).message,
      /JPEG files can be up to 20 MB; this one is 21 MB/,
    );
    // Damaged images are refused with a reason.
    const broken = await upload(
      admin.cookie,
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]),
      "broken.jpg",
    );
    assert.equal(broken.status, 422);
    assert.equal((await errorOf(broken)).code, "MEDIA_UNREADABLE");
    assert.equal((await files()).length, 6, "nothing stored for refusals");

    // Bodies over the 1 MB JSON limit are fine for uploads, not elsewhere.
    const big = new Uint8Array(await noisy(700));
    assert.ok(big.length > 1024 * 1024, `the PNG is ${big.length} bytes`);
    const bigUpload = await upload(admin.cookie, big, "noise.png");
    assert.equal(bigUpload.status, 201, await bigUpload.clone().text());
    const noise = (await bigUpload.json()) as MediaAsset;
    assets.push(noise.id);
    assert.deepEqual(
      noise.renditions.map((each) => each.width),
      [320, 640, 700],
    );
    const bigJson = await call(
      "PATCH",
      `/api/admin/media/${noise.id}`,
      admin.cookie,
      {
        alt: "x".repeat(1024 * 1024 + 10),
      },
    );
    assert.equal(bigJson.status, 413);

    // A safe SVG is served as it is, sandboxed.
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#123"/></svg>',
    );
    const svgUpload = await upload(admin.cookie, svg, "logo.svg", "Brand");
    assert.equal(svgUpload.status, 201, await svgUpload.clone().text());
    const logo = (await svgUpload.json()) as MediaAsset;
    assets.push(logo.id);
    assert.equal(logo.url, `/media/${logo.id}/original.svg`);
    assert.equal(logo.width, 120);
    assert.equal(logo.renditions.length, 0);
    const svgServed = await call("GET", logo.src);
    assert.equal(svgServed.headers.get("content-type"), "image/svg+xml");
    assert.match(
      svgServed.headers.get("content-security-policy") ?? "",
      /sandbox/,
    );
    assert.equal(await svgServed.text(), new TextDecoder().decode(svg));
    // PDFs open in the browser; video answers ranges.
    const pdfUpload = await upload(
      admin.cookie,
      new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF"),
      "Price list.pdf",
    );
    assert.equal(pdfUpload.status, 201);
    const pdf = (await pdfUpload.json()) as MediaAsset;
    assets.push(pdf.id);
    assert.equal(pdf.kind, "document");
    const ranged = await call("GET", pdf.src, undefined, undefined, {
      range: "bytes=0-7",
    });
    assert.equal(ranged.status, 206);
    assert.equal(ranged.headers.get("content-range"), `bytes 0-7/${pdf.bytes}`);
    assert.equal(await ranged.text(), "%PDF-1.4");
    assert.equal(
      (
        await call("GET", pdf.src, undefined, undefined, {
          range: "bytes=999-",
        })
      ).status,
      416,
    );

    // Alt text, focal point, folder and name.
    const patched = await call(
      "PATCH",
      `/api/admin/media/${asset.id}`,
      admin.cookie,
      {
        alt: "The team on the office steps",
        focus: { x: 0.3, y: 0.25 },
      },
    );
    assert.equal(patched.status, 200, await patched.clone().text());
    const edited = (await patched.json()) as MediaAsset;
    assert.equal(edited.alt, "The team on the office steps");
    assert.deepEqual(edited.focus, { x: 0.3, y: 0.25 });
    assert.equal(
      (await call("PATCH", `/api/admin/media/${asset.id}`, admin.cookie, {}))
        .status,
      400,
    );
    assert.equal(
      (
        await call("PATCH", `/api/admin/media/${asset.id}`, admin.cookie, {
          folder: "a/b",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("PATCH", `/api/admin/media/${asset.id}`, viewer.cookie, {
          alt: "x",
        })
      ).status,
      403,
    );

    // The list: search, kinds, folders and the ones missing alt text.
    const list = async (query = "") => {
      const response = await call(
        "GET",
        `/api/admin/media${query}`,
        admin.cookie,
      );
      assert.equal(response.status, 200);
      return (await response.json()) as MediaList;
    };
    const all = await list();
    for (const each of assets)
      assert.ok(all.assets.some((entry) => entry.id === each));
    assert.deepEqual(
      all.folders
        .filter((folder) => ["People", "Brand"].includes(folder.name))
        .map((folder) => folder.name),
      ["Brand", "People"],
    );
    assert.ok(all.counts.image >= 3);
    assert.ok(all.counts.document >= 1);
    assert.equal(all.limits.image, 20 * 1024 * 1024);
    assert.deepEqual(all.storage, { ready: true, kind: "disk", problem: null });
    assert.deepEqual(
      (await list("?q=team%20on%20the%20office")).assets.map((each) => each.id),
      [asset.id],
    );
    assert.ok(
      (await list("?kind=document")).assets.every(
        (each) => each.kind === "document",
      ),
    );
    assert.deepEqual(
      (await list("?folder=People")).assets.map((each) => each.id),
      [asset.id],
    );
    const missing = await list("?missingAlt=true");
    assert.ok(missing.assets.some((each) => each.id === noise.id));
    assert.ok(!missing.assets.some((each) => each.id === asset.id));
    assert.equal(
      (await list("?q=100%25")).total,
      0,
      "LIKE wildcards are matched literally",
    );

    // A page shows the photo: "Used on", and the page carries its sizes.
    const tree = {
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {},
        nodes: ["hero"],
      },
      hero: {
        type: { resolvedName: "Image" },
        props: { src: asset.url, alt: "" },
        nodes: [],
        parent: "ROOT",
      },
    };
    await db.insert(schema.pages).values({
      id: pageId,
      slug,
      title: "Our team",
      content: tree,
      published: { title: "Our team", description: "", content: tree },
      publishedAt: new Date(),
    });
    const used = await call(
      "GET",
      `/api/admin/media/${asset.id}`,
      admin.cookie,
    );
    assert.deepEqual(((await used.json()) as MediaAsset).usedOn, [
      {
        type: "page",
        id: pageId,
        title: "Our team",
        path: `/${slug}`,
        edit: `/admin/pages/${pageId}/edit`,
      },
    ]);
    const site = (await (
      await call("GET", `/api/pages?path=/${slug}`)
    ).json()) as SitePage;
    const entry = site.media?.[asset.id];
    assert.ok(entry, "the page response carries the asset");
    assert.equal(entry.width, 2400);
    assert.equal(entry.alt, "The team on the office steps");
    assert.deepEqual(entry.focus, { x: 0.3, y: 0.25 });
    assert.equal(entry.src, asset.src);
    assert.equal(entry.srcset.split(", ").length, 5);
    assert.match(
      entry.srcset,
      new RegExp(`/media/${asset.id}/320\\.webp\\?v=${asset.revision} 320w`),
    );
    // The editor asks for the same entries by id.
    const byId = await call(
      "GET",
      `/api/admin/media/manifest?ids=${asset.id},${"f".repeat(32)}`,
      admin.cookie,
    );
    assert.equal(byId.status, 200);
    assert.deepEqual(await byId.json(), { [asset.id]: entry });
    assert.equal(
      (await call("GET", "/api/admin/media/manifest?ids=nope", admin.cookie))
        .status,
      400,
    );
    // An audience's version of the page replaces it in the browser, so the
    // page response carries that version's images too.
    await db.insert(schema.pageRules).values({
      id: `rule-media-${suffix}`,
      pageId,
      segment: "device",
      value: "mobile",
      label: "Phones",
      content: {
        ...tree,
        hero: { ...tree.hero, props: { src: noise.url, alt: "" } },
      },
    });
    const personalised = (await (
      await call("GET", `/api/pages?path=/${slug}`)
    ).json()) as SitePage;
    assert.equal(personalised.personalised, true);
    assert.ok(personalised.media?.[noise.id], "the audience's image is there");
    await db
      .delete(schema.pageRules)
      .where(eq(schema.pageRules.pageId, pageId));

    // An answer's Markdown images come with their entries too, so the page
    // gives them srcset; a sealed answer's would go with its body.
    const shownAnswer = `answer-media-shown-${suffix}`;
    await db.insert(schema.answers).values({
      id: shownAnswer,
      slug: `media-answer-shown-${suffix}`,
      question: "What does the office look like?",
      body: `Like this:\n\n![](${asset.url})\n\nAnd [the price list](${pdf.url}).`,
      status: "published",
      publishedAt: new Date(),
    });
    try {
      const answerPage = (await (
        await call("GET", `/api/answers/media-answer-shown-${suffix}`)
      ).json()) as AnswerPage;
      assert.equal(answerPage.media?.[asset.id]?.srcset, entry.srcset);
      assert.equal(answerPage.media?.[asset.id]?.alt, entry.alt);
      assert.ok(answerPage.media?.[pdf.id], "a linked file has its entry");
    } finally {
      await db.delete(schema.answers).where(eq(schema.answers.id, shownAnswer));
    }

    // Deleting it is refused while the page uses it.
    const refused = await call(
      "DELETE",
      `/api/admin/media/${asset.id}`,
      admin.cookie,
    );
    assert.equal(refused.status, 409);
    const refusal = await errorOf(refused);
    assert.equal(refusal.code, "MEDIA_IN_USE");
    assert.match(refusal.message, /Team photo\.jpg is used on Our team/);

    // Replacing keeps the address and alt; caches get the new file.
    const smaller = new Uint8Array(await photo(1200, 800, "#cc3333"));
    const replaced = await call(
      "PUT",
      `/api/admin/media/${asset.id}/file?filename=${encodeURIComponent("Team photo 2.jpg")}`,
      admin.cookie,
      smaller,
      { "content-type": "application/octet-stream" },
    );
    assert.equal(replaced.status, 200, await replaced.clone().text());
    const next = (await replaced.json()) as MediaAsset;
    assert.notEqual(next.revision, asset.revision);
    assert.equal(next.alt, "The team on the office steps");
    assert.equal(next.filename, "Team photo 2.jpg");
    assert.equal(next.width, 1200);
    assert.deepEqual(
      next.renditions.map((each) => each.width),
      [320, 640, 960, 1200],
    );
    assert.equal(next.url, asset.url, "the same address");
    assert.equal(next.src, `/media/${asset.id}/1200.webp?v=${next.revision}`);
    // The old files stay a while (ten minutes by default), for cached pages
    // that link to them in a bucket directly.
    assert.ok(
      (await files()).some((file) => file.includes(asset.revision)),
      "the old files are kept for now",
    );
    // The page's address gets the largest size there is now.
    const afterReplace = await call("GET", asset.url);
    assert.equal(
      (await sharp(Buffer.from(await afterReplace.arrayBuffer())).metadata())
        .width,
      1200,
    );
    // An old versioned address now answers the new file, briefly cached.
    const stale = await call("GET", asset.src);
    assert.equal(stale.headers.get("cache-control"), "public, max-age=300");
    await stale.arrayBuffer();
    const wrongKind = await call(
      "PUT",
      `/api/admin/media/${asset.id}/file`,
      admin.cookie,
      svg,
      {
        "content-type": "application/octet-stream",
      },
    );
    assert.equal(wrongKind.status, 200, "an SVG is an image too");
    const svgNow = (await wrongKind.json()) as MediaAsset;
    assert.equal(svgNow.url, `/media/${asset.id}/original.svg`);
    const toPdf = await call(
      "PUT",
      `/api/admin/media/${asset.id}/file`,
      admin.cookie,
      new TextEncoder().encode("%PDF-1.4"),
      { "content-type": "application/octet-stream" },
    );
    assert.equal(toPdf.status, 409);
    assert.equal((await errorOf(toPdf)).code, "MEDIA_KIND_MISMATCH");

    // Everywhere else an address can sit also keeps a file from deletion:
    // downloads, forms, authors, answers' translations, an agent's edit
    // or call waiting for approval, and the store's products and categories.
    const link = `https://example.test${pdf.url}`;
    const otherPage = `page-media-other-${suffix}`;
    const answerId = `answer-media-${suffix}`;
    await db.insert(schema.pages).values({
      id: otherPage,
      slug: `media-other-${suffix}`,
      title: "Pricing",
      content: {},
    });
    await db.insert(schema.answers).values({
      id: answerId,
      slug: `media-answer-${suffix}`,
      question: "How much is it?",
    });
    const words = { question: "", shortAnswer: "", body: "" };
    const references: {
      what: string;
      add: () => Promise<unknown>;
      undo: () => Promise<unknown>;
      named: RegExp;
      type: string;
      edit?: string;
    }[] = [
      {
        what: "a download's address",
        add: () =>
          db.insert(schema.downloads).values({
            id: `download-${suffix}`,
            slug: `price-list-${suffix}`,
            title: "Price list",
            url: link,
          }),
        undo: () =>
          db
            .delete(schema.downloads)
            .where(eq(schema.downloads.id, `download-${suffix}`)),
        named: /Price list \(download\)/,
        type: "download",
      },
      {
        what: "a form's redirect",
        add: () =>
          db.insert(schema.forms).values({
            id: `form-${suffix}`,
            name: "Quote request",
            slug: `quote-${suffix}`,
            draft: { fields: [], redirectUrl: pdf.url },
          }),
        undo: () =>
          db.delete(schema.forms).where(eq(schema.forms.id, `form-${suffix}`)),
        named: /Quote request \(form\)/,
        type: "form",
      },
      {
        what: "an author's photo",
        add: () =>
          db.insert(schema.authors).values({
            id: `author-${suffix}`,
            slug: `sam-${suffix}`,
            name: "Sam",
            photoUrl: pdf.url,
          }),
        undo: () =>
          db
            .delete(schema.authors)
            .where(eq(schema.authors.id, `author-${suffix}`)),
        named: /Sam \(author\)/,
        type: "author",
      },
      {
        what: "an answer's translation",
        add: () =>
          db.insert(schema.answerTranslations).values({
            answerId,
            language: "fr",
            question: "Combien ça coûte ?",
            body: `[La liste](${pdf.url})`,
            source: words,
          }),
        undo: () =>
          db
            .delete(schema.answerTranslations)
            .where(eq(schema.answerTranslations.answerId, answerId)),
        named: /Combien ça coûte \? \(fr\)/,
        type: "answer",
      },
      {
        what: "an agent's suggested edit",
        add: () =>
          db.insert(schema.pageEdits).values({
            id: `edit-${suffix}`,
            pageId: otherPage,
            status: "pending",
            note: "Link the price list",
            fields: [
              {
                key: "k",
                sectionId: "s",
                sectionLabel: "Hero",
                label: "Text",
                before: "",
                text: `See [the list](${pdf.url})`,
                status: "pending",
              },
            ],
            baseUpdatedAt: new Date(),
          }),
        undo: () =>
          db
            .delete(schema.pageEdits)
            .where(eq(schema.pageEdits.id, `edit-${suffix}`)),
        named: /Pricing \(an agent's suggested edit\)/,
        type: "page",
      },
      {
        what: "an agent's call waiting for approval",
        add: () =>
          db.insert(schema.agentToolProposals).values({
            id: `proposal-${suffix}`,
            tool: "pages_update",
            input: { content: { hero: { props: { href: pdf.url } } } },
            source: "mcp",
            status: "pending",
          }),
        undo: () =>
          db
            .delete(schema.agentToolProposals)
            .where(eq(schema.agentToolProposals.id, `proposal-${suffix}`)),
        named: /An agent's pages_update call waiting for approval/,
        type: "proposal",
      },
      // The store (PRD 93): a product's images, its share image, the image
      // a variant shows, and a category's image.
      ...(
        [
          ["a product's images", { media: [{ src: pdf.url, alt: "" }] }],
          ["a product's share image", { shareImage: link }],
          ["a variant's image", {}],
        ] satisfies [
          string,
          Partial<typeof schema.storeProducts.$inferInsert>,
        ][]
      ).map(([what, values]) => ({
        what,
        add: async () => {
          await db.insert(schema.storeProducts).values({
            id: `product-${suffix}`,
            slug: `media-tee-${suffix}`,
            title: "Linen tee",
            ...values,
          });
          if (what === "a variant's image")
            await db.insert(schema.storeVariants).values({
              id: `variant-${suffix}`,
              productId: `product-${suffix}`,
              image: pdf.url,
            });
        },
        undo: () =>
          db
            .delete(schema.storeProducts)
            .where(eq(schema.storeProducts.id, `product-${suffix}`)),
        named: /Linen tee \(product\)/,
        type: "product",
        edit: `/admin/store/products/product-${suffix}`,
      })),
      {
        what: "a category's image",
        add: () =>
          db.insert(schema.storeCategories).values({
            id: `category-${suffix}`,
            slug: `media-tops-${suffix}`,
            title: "Tops",
            image: pdf.url,
          }),
        undo: () =>
          db
            .delete(schema.storeCategories)
            .where(eq(schema.storeCategories.id, `category-${suffix}`)),
        named: /Tops \(category\)/,
        type: "category",
        edit: `/admin/store/categories?category=category-${suffix}`,
      },
    ];
    try {
      for (const reference of references) {
        await reference.add();
        const blocked = await call(
          "DELETE",
          `/api/admin/media/${pdf.id}`,
          admin.cookie,
        );
        assert.equal(blocked.status, 409, reference.what);
        assert.match((await errorOf(blocked)).message, reference.named);
        const detail = (await (
          await call("GET", `/api/admin/media/${pdf.id}`, admin.cookie)
        ).json()) as MediaAsset;
        assert.deepEqual(
          detail.usedOn.map((each) => each.type),
          [reference.type],
          reference.what,
        );
        if (reference.edit)
          assert.equal(detail.usedOn[0]?.edit, reference.edit, reference.what);
        await reference.undo();
      }
      // Decided edits and calls don't count.
      await references[4]?.add();
      await db
        .update(schema.pageEdits)
        .set({ status: "declined" })
        .where(eq(schema.pageEdits.id, `edit-${suffix}`));
      await references[5]?.add();
      await db
        .update(schema.agentToolProposals)
        .set({ status: "approved" })
        .where(eq(schema.agentToolProposals.id, `proposal-${suffix}`));
      const free = (await (
        await call("GET", `/api/admin/media/${pdf.id}`, admin.cookie)
      ).json()) as MediaAsset;
      assert.deepEqual(free.usedOn, []);
    } finally {
      for (const reference of references) await reference.undo();
      await db.delete(schema.answers).where(eq(schema.answers.id, answerId));
      await db.delete(schema.pages).where(eq(schema.pages.id, otherPage));
    }

    // Once the page stops using it, it can be deleted, files and all.
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    assert.equal(
      (await call("DELETE", `/api/admin/media/${asset.id}`, admin.cookie))
        .status,
      204,
    );
    assert.ok(
      !(await files()).some((file) => file.startsWith(asset.id)),
      "its files and the replaced revisions' files are gone",
    );
    assert.equal((await call("GET", asset.url)).status, 404);
    assert.equal(
      (await call("GET", `/api/admin/media/${asset.id}`, admin.cookie)).status,
      404,
    );
    assert.equal(
      (await call("DELETE", `/api/admin/media/${asset.id}`, admin.cookie))
        .status,
      404,
    );

    // Every change is in the audit log, with the file's name.
    const log = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, asset.id))
      .orderBy(desc(schema.auditLog.createdAt));
    const actions = log.map((row) => row.action).reverse();
    assert.deepEqual(actions, [
      "media.uploaded",
      "media.updated",
      "media.replaced",
      "media.replaced",
      "media.deleted",
    ]);
    const uploadEntry = log.find((row) => row.action === "media.uploaded");
    assert.equal(uploadEntry?.targetLabel, "Team photo.jpg");
    assert.deepEqual(uploadEntry?.details, {
      filename: "Team photo.jpg",
      mime: "image/jpeg",
      bytes: jpeg.length,
    });
    assert.equal(
      log.find((row) => row.action === "media.deleted")?.targetLabel,
      "Team photo 2.jpg",
    );

    // A replaced revision's files go once the delay is up. (The delay
    // outlasts the answer, which reads where the file is used.)
    const quick = createMedia(db, {
      storage: diskStorage(dir),
      secret: env.BETTER_AUTH_SECRET,
      retireAfterMs: 1500,
    });
    const first = await quick.upload(
      admin.id,
      { filename: "first.jpg" },
      new Uint8Array(await photo(400, 300)),
    );
    assets.push(first.id);
    const second = await quick.replace(
      first.id,
      "second.jpg",
      new Uint8Array(await photo(500, 300)),
    );
    const revisionFiles = async (revision: string) =>
      (await files()).filter((file) => file.includes(`/${revision}/`));
    assert.ok((await revisionFiles(first.revision)).length > 0);
    await new Promise((resolve) => setTimeout(resolve, 1800));
    assert.deepEqual(await revisionFiles(first.revision), []);
    assert.ok((await revisionFiles(second.revision)).length > 0);

    // The sweep: a replaced revision a restart kept from going goes once
    // its files are a day old and its asset hasn't changed for
    // retireAfterMs. The current revision, a revision still being written,
    // a just-replaced file's old revision and a file of an asset this
    // database doesn't have all stay.
    const storage = diskStorage(dir);
    const restarted = createMedia(db, {
      storage,
      secret: env.BETTER_AUTH_SECRET,
      // As good as never, like a timer a restart lost.
      retireAfterMs: 60 * 60 * 1000,
    });
    const kept = await restarted.upload(
      admin.id,
      { filename: "kept.jpg" },
      new Uint8Array(await photo(400, 300)),
    );
    assets.push(kept.id);
    const keptNow = await restarted.replace(
      kept.id,
      "kept 2.jpg",
      new Uint8Array(await photo(500, 300)),
    );
    const recent = await restarted.upload(
      admin.id,
      { filename: "recent.jpg" },
      new Uint8Array(await photo(400, 300)),
    );
    assets.push(recent.id);
    await restarted.replace(
      recent.id,
      "recent 2.jpg",
      new Uint8Array(await photo(500, 300)),
    );
    const foreign = `${"ab".repeat(16)}/0000cafe/original.jpg`;
    await storage.put(foreign, new Uint8Array([1, 2, 3]), "image/jpeg");
    const dayAgo = new Date(Date.now() - 25 * 60 * 60 * 1000);
    for (const file of await files())
      await utimes(join(dir, file), dayAgo, dayAgo);
    await db
      .update(schema.mediaAssets)
      .set({ updatedAt: new Date(Date.now() - 60 * 60 * 1000) })
      .where(eq(schema.mediaAssets.id, kept.id));
    const writing = `${kept.id}/0000beef/original.jpg`;
    await storage.put(writing, new Uint8Array([1, 2, 3]), "image/jpeg");
    const oldFiles = await revisionFiles(kept.revision);
    assert.ok(oldFiles.length > 0);
    const sweeper = createMedia(db, {
      storage,
      secret: env.BETTER_AUTH_SECRET,
    });
    const swept = await sweeper.sweep();
    assert.ok(swept >= oldFiles.length);
    assert.deepEqual(await revisionFiles(kept.revision), []);
    assert.ok((await revisionFiles(keptNow.revision)).length > 0);
    assert.ok((await revisionFiles(recent.revision)).length > 0);
    const left = await files();
    assert.ok(left.includes(writing), "a revision being written stays");
    assert.ok(left.includes(foreign), "another database's file stays");
    assert.equal(await sweeper.sweep(), 0, "nothing left to sweep");
    // Storage that isn't set up is never swept.
    const unset = createMedia(db, {
      storage,
      secret: env.BETTER_AUTH_SECRET,
      status: { ready: false, kind: "disk", problem: "Not set up" },
    });
    assert.equal(await unset.sweep(), 0);
  } finally {
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    // The audit log is append-only, so its entries stay.
    if (assets.length)
      await db
        .delete(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, assets));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});

// Reusable components (PRD 78): a file in a component's main is in use
// while the component is (it's on every page the component's placed on),
// labelled with the component's name, and a page carries the images that
// the instances in its audiences' content show.
test("media in components: in use while a component holds it, and carried for an audience's instance", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "media-components-"));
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
  const componentIds: string[] = [];
  const pageId = `page-media-components-${suffix}`;
  const slug = `media-components-${suffix}`;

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
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  const node = (
    resolvedName: string,
    props: Record<string, unknown>,
    parent: string | null,
    nodes: string[] = [],
  ) => ({
    type: { resolvedName },
    isCanvas: nodes.length > 0 || resolvedName === "Page",
    props,
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  });

  try {
    const response = await auth.api.signUpEmail({
      body: {
        email: `media-components-${suffix}@example.com`,
        name: "media-components",
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const adminId = ((await response.json()) as { user: { id: string } }).user
      .id;
    users.push(adminId);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, adminId));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, adminId));

    const jpeg = new Uint8Array(await photo(800, 600));
    const logo = await ok<MediaAsset>(
      await call(
        "POST",
        `/api/admin/media?filename=${encodeURIComponent("Logo.jpg")}`,
        cookie,
        jpeg,
        {
          "content-type": "application/octet-stream",
          "content-length": String(jpeg.length),
        },
      ),
      201,
    );
    assets.push(logo.id);

    // A published component whose main shows the logo, on no page yet.
    const name = `Brand bar ${suffix}`;
    const brand = await ok<{ id: string }>(
      await call("POST", "/api/admin/components", cookie, {
        name,
        tree: {
          ROOT: node("Page", {}, null, ["bar"]),
          bar: node("Stack", {}, "ROOT", ["logo"]),
          logo: node("Image", { src: logo.url, alt: "" }, "bar"),
        },
      }),
      201,
    );
    componentIds.push(brand.id);
    await ok(
      await call("POST", `/api/admin/components/${brand.id}/publish`, cookie),
    );
    const usedOn = async () =>
      (
        await ok<MediaAsset>(
          await call("GET", `/api/admin/media/${logo.id}`, cookie),
        )
      ).usedOn;
    assert.deepEqual(await usedOn(), [
      {
        type: "page",
        id: brand.id,
        title: `${name} (component)`,
        path: "",
        edit: "/admin/pages",
      },
    ]);
    const refused = await call("DELETE", `/api/admin/media/${logo.id}`, cookie);
    assert.equal(refused.status, 409);
    const refusal = (
      (await refused.json()) as { error: { code: string; message: string } }
    ).error;
    assert.equal(refusal.code, "MEDIA_IN_USE");
    assert.match(
      refusal.message,
      new RegExp(`is used on ${name} \\(component\\)`),
    );

    // A page whose audience's content holds the component: the page
    // response carries the logo the instance shows.
    const plain = {
      ROOT: node("Page", {}, null, ["intro"]),
      intro: node("Text", { text: "Hello", tag: "p" }, "ROOT"),
    };
    const placed = {
      ...plain,
      ROOT: node("Page", {}, null, ["intro", "brand"]),
      brand: node(
        "ComponentInstance",
        { component: brand.id, values: {}, overrides: [] },
        "ROOT",
      ),
    };
    await db.insert(schema.pages).values({
      id: pageId,
      slug,
      title: "Brand",
      content: plain,
      published: { title: "Brand", description: "", content: plain },
      publishedAt: new Date(),
    });
    await db.insert(schema.pageRules).values({
      id: `rule-media-components-${suffix}`,
      pageId,
      segment: "device",
      value: "mobile",
      label: "Phones",
      content: placed,
    });
    const site = await ok<SitePage>(
      await call("GET", `/api/pages?path=/${slug}`),
    );
    assert.equal(site.personalised, true);
    assert.ok(site.media?.[logo.id], "the audience's instance shows the logo");

    // Placed on the page itself, the component opens from there.
    await db
      .update(schema.pages)
      .set({ content: placed })
      .where(eq(schema.pages.id, pageId));
    assert.deepEqual(
      (await usedOn()).map((each) => each.edit),
      [`/admin/pages/${pageId}/edit`],
    );

    // A deleted component is left out, so the file can go.
    await db
      .update(schema.siteComponents)
      .set({ deletedAt: new Date() })
      .where(eq(schema.siteComponents.id, brand.id));
    assert.deepEqual(await usedOn(), []);
    assert.equal(
      (await call("DELETE", `/api/admin/media/${logo.id}`, cookie)).status,
      204,
    );
  } finally {
    await db
      .delete(schema.pageRules)
      .where(eq(schema.pageRules.pageId, pageId));
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    if (componentIds.length)
      await db
        .delete(schema.siteComponents)
        .where(inArray(schema.siteComponents.id, componentIds));
    if (assets.length)
      await db
        .delete(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, assets));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});

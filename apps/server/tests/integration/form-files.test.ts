import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import {
  defaultFormSettings,
  type FormDefinition,
  type FormDetail,
  type FormFile,
  type Submission,
  type SubmissionList,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { submittedForm } from "../../src/modules/forms/destinations.js";
import {
  createFormFiles,
  formFileLink,
  withFileLinks,
} from "../../src/modules/forms/files.js";
import { diskStorage } from "../../src/modules/media/storage.js";
import { testIp } from "./client-ip.js";

// PRD 75, part B: a form's file upload field. Visitors' files are stored
// when picked, claimed when the form is sent, downloaded only by admins
// (and through a webhook's signed link), and swept when never sent.

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const pdf = (size = 64) => {
  const bytes = new Uint8Array(size).fill(0x20);
  bytes.set(new TextEncoder().encode("%PDF-1.7\n"));
  return bytes;
};
// A real ZIP, compressed the way Office saves its files.
const zip = (files: Record<string, string>) =>
  new Uint8Array(
    Buffer.concat(
      Object.entries(files).flatMap(([name, text]) => {
        const data = deflateRawSync(Buffer.from(text));
        const header = Buffer.alloc(30);
        header.writeUInt32LE(0x04034b50, 0);
        header.writeUInt16LE(20, 4);
        header.writeUInt16LE(8, 8);
        header.writeUInt32LE(data.length, 18);
        header.writeUInt32LE(Buffer.byteLength(text), 22);
        header.writeUInt16LE(Buffer.byteLength(name), 26);
        return [header, Buffer.from(name), data];
      }),
    ),
  );
const word = {
  "[Content_Types].xml":
    '<Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  "word/document.xml": "<w:document/>",
};
const png = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);

test("file upload fields: upload, send, download, links and clean-up", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "form-files-"));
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
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const formIds: string[] = [];
  const ip = testIp();

  async function call(
    method: string,
    path: string,
    body?: unknown,
    cookie?: string,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        [CLIENT_IP_HEADER]: ip,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  const upload = (
    form: string,
    field: string,
    name: string,
    bytes: Uint8Array,
  ) =>
    app.request(
      `/api/forms/${form}/files?field=${field}&name=${encodeURIComponent(name)}`,
      {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          origin: env.APP_ORIGIN,
          "user-agent": browser,
          [CLIENT_IP_HEADER]: ip,
        },
        body: new Blob([new Uint8Array(bytes)]),
      },
    );
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function account(name: string, role?: "admin" | "viewer") {
    const response = await call("POST", "/api/auth/sign-up/email", {
      email: `${name}-${suffix}@example.com`,
      name,
      password: "correct-horse-battery-staple",
    });
    const result = await ok<{ user: { id: string } }>(response);
    users.push(result.user.id);
    if (role)
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: result.user.id, cookie };
  }
  const stored = async () =>
    (await readdir(join(dir, "forms")).catch(() => [])).length;
  const human = { elapsedMs: 6000, nickname: "" };

  try {
    const boss = await account("files-admin", "admin");
    const viewer = await account("files-viewer", "viewer");
    const member = await account("files-member");

    const created = await ok<FormDetail>(
      await call(
        "POST",
        "/api/admin/forms",
        { name: `Jobs ${suffix}` },
        boss.cookie,
      ),
      201,
    );
    formIds.push(created.id);
    const definition: FormDefinition = {
      steps: [
        {
          id: "s1",
          fields: [
            {
              id: "f1",
              key: "name",
              type: "text",
              label: "Name",
              required: true,
            },
            {
              id: "f2",
              key: "cv",
              type: "file",
              label: "CV",
              required: true,
              accept: ["pdf", "document"],
              maxSize: 1,
              max: 2,
            },
          ],
        },
      ],
      settings: defaultFormSettings,
    };
    // More files than a field may take is refused when building.
    const tooMany = await call(
      "PATCH",
      `/api/admin/forms/${created.id}`,
      {
        draft: {
          ...definition,
          steps: [
            {
              id: "s1",
              fields: [{ ...definition.steps[0]?.fields[1], max: 11 }],
            },
          ],
        },
      },
      boss.cookie,
    );
    assert.equal(tooMany.status, 400);
    await ok(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { draft: definition },
        boss.cookie,
      ),
    );

    // A draft takes no files.
    assert.equal((await upload(created.id, "cv", "cv.pdf", pdf())).status, 409);
    await ok(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/publish`,
        undefined,
        boss.cookie,
      ),
    );

    // Refused: no such field, a type the field doesn't take, too large,
    // empty, a macro-enabled document.
    assert.equal(
      (await upload(created.slug, "name", "cv.pdf", pdf())).status,
      404,
    );
    const image = await upload(created.slug, "cv", "photo.png", png);
    assert.equal(image.status, 400);
    assert.match(
      (await image.json()).error.message,
      /PDF or Word, Excel or PowerPoint/,
    );
    assert.equal(
      (await upload(created.slug, "cv", "big.pdf", pdf(1024 * 1024 + 1)))
        .status,
      413,
    );
    assert.equal(
      (await upload(created.slug, "cv", "empty.pdf", new Uint8Array())).status,
      400,
    );
    assert.equal(
      (
        await upload(
          created.slug,
          "cv",
          "macro.docm",
          zip({ ...word, "word/vbaProject.bin": "macros" }),
        )
      ).status,
      400,
    );
    // Macros under another name are still listed in its content types.
    assert.equal(
      (
        await upload(
          created.slug,
          "cv",
          "renamed.docx",
          zip({
            ...word,
            "[Content_Types].xml":
              '<Types><Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>',
            "word/code.bin": "macros",
          }),
        )
      ).status,
      400,
    );

    // Taken: a PDF (named without its folder, with the extension its bytes
    // say) and a Word file.
    const cv = await ok<FormFile>(
      await upload(created.slug, "cv", "../My CV.exe", pdf()),
    );
    assert.deepEqual(
      { name: cv.name, type: cv.type, size: cv.size },
      { name: "My CV.pdf", type: "application/pdf", size: 64 },
    );
    const letter = await ok<FormFile>(
      await upload(created.slug, "cv", "letter.docx", zip(word)),
    );
    assert.equal(letter.name, "letter.docx");
    const extra = await ok<FormFile>(
      await upload(created.slug, "cv", "extra.pdf", pdf()),
    );
    assert.equal(await stored(), 3);

    // Required, at most two, and only real uploads.
    const send = (answers: Record<string, unknown>) =>
      call("POST", `/api/forms/${created.slug}/submissions`, {
        answers,
        ...human,
      });
    assert.deepEqual(await ok(await send({ name: "Ada" })), {
      ok: false,
      errors: { cv: "Add a file" },
    });
    assert.deepEqual(
      await ok(await send({ name: "Ada", cv: [cv.id, letter.id, extra.id] })),
      {
        ok: false,
        errors: { cv: "Add up to 2 files" },
      },
    );
    assert.deepEqual(
      await ok(await send({ name: "Ada", cv: ["0".repeat(32)] })),
      {
        ok: false,
        errors: { cv: "This file has expired. Remove it and upload it again." },
      },
    );

    const sent = await ok<{ ok: true; id: string }>(
      await send({ name: "Ada", cv: [cv.id, letter.id] }),
    );
    assert.equal(sent.ok, true);
    // A file goes with one submission only.
    assert.equal(
      (await ok<{ ok: boolean }>(await send({ name: "Bob", cv: [cv.id] }))).ok,
      false,
    );

    const inbox = await ok<SubmissionList>(
      await call(
        "GET",
        `/api/admin/forms/${created.id}/submissions`,
        undefined,
        boss.cookie,
      ),
    );
    const entry = inbox.submissions.find((item) => item.id === sent.id);
    assert.deepEqual(entry?.answers.cv, [
      `${cv.id}/My CV.pdf`,
      `${letter.id}/letter.docx`,
    ]);

    // Admins download; viewers and members can't; another form's id or an
    // unsent file isn't found.
    const fileUrl = `/api/admin/forms/${created.id}/files/${cv.id}`;
    const got = await call("GET", fileUrl, undefined, boss.cookie);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get("content-type"), "application/pdf");
    assert.match(
      got.headers.get("content-disposition") ?? "",
      /^attachment; filename\*=UTF-8''My%20CV\.pdf$/,
    );
    assert.equal(got.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(new Uint8Array(await got.arrayBuffer()), pdf());
    assert.equal(
      (await call("GET", fileUrl, undefined, viewer.cookie)).status,
      403,
    );
    assert.equal(
      (await call("GET", fileUrl, undefined, member.cookie)).status,
      403,
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/forms/${created.id}/files/${extra.id}`,
          undefined,
          boss.cookie,
        )
      ).status,
      404,
    );

    // The export names each file with its admin link.
    const csv = await (
      await call(
        "GET",
        `/api/admin/forms/${created.id}/submissions/export`,
        undefined,
        boss.cookie,
      )
    ).text();
    assert.ok(
      csv.includes(
        `My CV.pdf (http://localhost:4300/api/admin/forms/${created.id}/files/${cv.id})`,
      ),
      csv,
    );

    // A webhook's signed link works until it expires, and only as signed.
    const link = new URL(
      formFileLink(
        { secret: env.BETTER_AUTH_SECRET, origin: env.APP_ORIGIN },
        cv,
      ),
    );
    const signed = await call("GET", `${link.pathname}${link.search}`);
    assert.equal(signed.status, 200);
    assert.deepEqual(new Uint8Array(await signed.arrayBuffer()), pdf());
    assert.equal(
      (
        await call(
          "GET",
          // Another first character: one the signature already starts
          // with would leave the link as signed.
          `${link.pathname}${link.search.replace(/sig=(.)/, (_, first) => `sig=${first === "x" ? "y" : "x"}`)}`,
        )
      ).status,
      403,
    );
    const old = new URL(
      formFileLink(
        {
          secret: env.BETTER_AUTH_SECRET,
          origin: env.APP_ORIGIN,
          now: () => new Date(Date.now() - 8 * 86_400_000),
        },
        cv,
      ),
    );
    assert.equal(
      (await call("GET", `${old.pathname}${old.search}`)).status,
      403,
    );
    const payload = submittedForm({
      form: {
        id: created.id,
        name: created.name,
        slug: created.slug,
        definition,
      },
      submission: {
        id: sent.id,
        answers: entry?.answers ?? {},
        context: entry?.context ?? ({} as Submission["context"]),
        createdAt: new Date(),
      },
    });
    const cvField = payload.submission.fields.find(
      (field) => field.key === "cv",
    );
    assert.equal(cvField?.value, "My CV.pdf, letter.docx");
    assert.equal(cvField?.files?.length, 2);
    // The stored payload (viewers can read the delivery log) has no links;
    // each send signs them.
    assert.equal(cvField?.files?.[0]?.url, null);
    const delivered = withFileLinks(
      {
        id: "evt_1",
        type: "form.submitted",
        created: 0,
        data: { ...payload, test: false },
      },
      { secret: env.BETTER_AUTH_SECRET, origin: env.APP_ORIGIN },
    );
    const signedCv = (
      delivered.data.submission as typeof payload.submission
    ).fields.find((field) => field.key === "cv");
    assert.match(
      signedCv?.files?.[0]?.url ?? "",
      /\/api\/forms\/files\/[0-9a-f]{32}\?exp=\d+&sig=/,
    );

    // An edit by hand keeps the files.
    const edited = await ok<Submission>(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}/submissions/${sent.id}`,
        { answers: { name: "Ada Lovelace", cv: ["0".repeat(32)] } },
        boss.cookie,
      ),
    );
    assert.deepEqual(edited.answers.cv, entry?.answers.cv);
    assert.equal(edited.answers.name, "Ada Lovelace");

    // Deleting the submission deletes its files at once.
    await ok(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/submissions/bulk`,
        { ids: [sent.id], action: "delete" },
        boss.cookie,
      ),
    );
    const left = await db
      .select()
      .from(schema.formFiles)
      .where(inArray(schema.formFiles.id, [cv.id, letter.id]));
    assert.equal(left.length, 0);
    assert.equal(await stored(), 1);

    // An upload never sent is swept after a day.
    const later = createFormFiles(db, {
      storage: diskStorage(dir),
      secret: env.BETTER_AUTH_SECRET,
      origin: env.APP_ORIGIN,
      now: () => new Date(Date.now() + 25 * 3_600_000),
    });
    // One the sweep may be removing can't be claimed by a late send.
    assert.equal(
      await db.transaction((tx) =>
        later.attach(tx, created.id, randomUUID(), [extra.id]),
      ),
      0,
    );
    assert.ok((await later.sweep()) >= 1);
    assert.equal(
      (
        await db
          .select()
          .from(schema.formFiles)
          .where(eq(schema.formFiles.id, extra.id))
      ).length,
      0,
    );
    assert.equal(await stored(), 0);

    // Deleting the form deletes what's waiting too.
    const waiting = await ok<FormFile>(
      await upload(created.slug, "cv", "late.pdf", pdf()),
    );
    await ok(
      await call(
        "DELETE",
        `/api/admin/forms/${created.id}`,
        undefined,
        boss.cookie,
      ),
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.formFiles)
          .where(eq(schema.formFiles.id, waiting.id))
      ).length,
      0,
    );
    assert.equal(await stored(), 0);
  } finally {
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});

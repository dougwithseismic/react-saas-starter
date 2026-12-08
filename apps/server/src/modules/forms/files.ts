import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants, inflateRawSync } from "node:zlib";
import {
  type FormDefinition,
  type FormField,
  type FormFile,
  type FormFileMime,
  type FormValue,
  fileAnswers,
  formFields,
  formFileHint,
  formFileRules,
  formFileTypes,
  formLimits,
  type MediaStorageStatus,
  mediaErrorCodes,
  type WebhookPayload,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  gt,
  inArray,
  isNull,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import { sniff } from "../media/sniff.js";
import type { MediaStorage } from "../media/storage.js";
import type { SubmittedForm } from "../webhooks/service.js";

/**
 * Files visitors send with a form's file upload field (PRD 75, part B). An
 * upload is stored as soon as it's picked and waits, unclaimed, until the
 * form is sent; the submission then claims it. Files are private: admins
 * download them through the admin API, and webhooks get links that expire.
 * Uploads never sent, and files whose submission or form was deleted, are
 * swept.
 */

const { formFiles, formSubmissions } = schema;
type Row = typeof formFiles.$inferSelect;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

/** Names inside an Office file's ZIP that mean it carries macros. */
const macroParts = [
  "vbaProject",
  "vbaData",
  "macroEnabled",
  "macrosheet",
  "/macros/",
];

/**
 * True when an Office file carries macros. Names in the ZIP's directory are
 * stored uncompressed; the content types list is compressed, so it's read
 * too, as a macro part can be named anything.
 */
function macros(zip: Buffer) {
  if (macroParts.some((part) => zip.includes(part))) return true;
  const types = zipEntry(zip, "[Content_Types].xml");
  return types === null || macroParts.some((part) => types.includes(part));
}

/** One file from a ZIP, by its local header; null if unreadable. */
function zipEntry(zip: Buffer, name: string): string | null {
  const at = zip.indexOf(Buffer.from(name));
  const header = at - 30;
  if (header < 0 || zip.readUInt32LE(header) !== 0x04034b50) return null;
  const method = zip.readUInt16LE(header + 8);
  const size = zip.readUInt32LE(header + 18);
  const nameLength = zip.readUInt16LE(header + 26);
  const extra = zip.readUInt16LE(header + 28);
  const start = header + 30 + nameLength + extra;
  // Sizes kept in a data descriptor (bit 3) aren't in the header.
  const end = size > 0 ? start + size : zip.length;
  const data = zip.subarray(start, Math.min(end, zip.length));
  try {
    if (method === 0) return data.toString("utf8");
    if (method === 8)
      return inflateRawSync(data, { maxOutputLength: 1_000_000 }).toString(
        "utf8",
      );
  } catch {
    // A data descriptor's stream runs past the entry: inflate what's there.
    try {
      return inflateRawSync(data, {
        finishFlush: constants.Z_SYNC_FLUSH,
        maxOutputLength: 1_000_000,
      }).toString("utf8");
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * What a sent file is, from its bytes: an image, a PDF, or a Word, Excel or
 * PowerPoint file (told apart by the names inside the ZIP). Null for
 * anything else, macro-enabled Office files included.
 */
export function sniffFormFile(bytes: Uint8Array): FormFileMime | null {
  if (bytes.length < 4) return null;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03) {
    const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
    if (!zip.includes("[Content_Types].xml") || macros(zip)) return null;
    if (zip.includes("word/document.xml"))
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    if (zip.includes("xl/workbook.xml"))
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    if (zip.includes("ppt/presentation.xml"))
      return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    return null;
  }
  // Phones' photos: stored as they are, since nothing here shows them.
  if (
    ascii(bytes, 4, 4) === "ftyp" &&
    /^(heic|heix|heim|heis|mif1|msf1)$/.test(ascii(bytes, 8, 4)) &&
    !ascii(bytes, 8, 64).includes("avif")
  )
    return "image/heic";
  const found = sniff(bytes);
  return found.ok && found.mime in formFileTypes
    ? (found.mime as FormFileMime)
    : null;
}

/** The visitor's file name without folders or odd characters, with the extension its bytes say. */
export function cleanFileName(raw: string, ext: string) {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const tidy = base
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const stem =
    tidy
      .replace(/\.[^.]*$/, "")
      .slice(0, 100)
      .trim() || "file";
  return `${stem}.${ext}`;
}

/**
 * Reads a request's body up to `max` bytes: a larger Content-Length is
 * refused before anything is read, and a body without one stops at the
 * limit.
 */
export async function readCapped(
  request: Request,
  max: number,
  tooLarge: string,
  /**
   * Drops a body that sends nothing for `stallMs`, or is still sending
   * after `totalMs` (408), so a slow one can't hold its memory for long.
   */
  timeouts?: { stallMs: number; totalMs: number },
): Promise<Uint8Array> {
  const refuse = () =>
    new HTTPException(413, {
      message: tooLarge,
      cause: { code: mediaErrorCodes.tooLarge },
    });
  const length = request.headers.get("content-length");
  if (length !== null && Number(length) > max) throw refuse();
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const deadline = timeouts ? Date.now() + timeouts.totalMs : 0;
  const next = () => {
    if (!timeouts) return reader.read();
    const wait = Math.min(timeouts.stallMs, deadline - Date.now());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new HTTPException(408, {
              message: "The upload stopped part way. Try again.",
            }),
          ),
        Math.max(wait, 0),
      );
    });
    return Promise.race([reader.read(), late]).finally(() =>
      clearTimeout(timer),
    );
  };
  try {
    for (;;) {
      const { done, value } = await next();
      if (done) break;
      total += value.length;
      if (total > max) throw refuse();
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  return Buffer.concat(chunks, total);
}

/** Uploads to a form's file field, outside the app's 1 MB body limit. */
export const isFormUpload = (method: string, path: string) =>
  method === "POST" && /^\/api\/forms\/[^/]+\/files$/.test(path);

type LinkOptions = { secret: string; origin: string; now?: () => Date };

const signature = (secret: string, id: string, expires: number) =>
  createHmac("sha256", secret)
    .update(`form-file:${id}:${expires}`)
    .digest("base64url");

/** A link to a sent file that works for a week, for webhooks. */
export function formFileLink(
  { secret, origin, now = () => new Date() }: LinkOptions,
  file: { id: string },
) {
  const expires =
    Math.floor(now().getTime() / 1000) + formLimits.fileLinkDays * 86_400;
  return `${origin.replace(/\/$/, "")}/api/forms/files/${file.id}?exp=${expires}&sig=${signature(secret, file.id, expires)}`;
}

function validLink(
  secret: string,
  id: string,
  exp: string | undefined,
  sig: string | undefined,
  now: Date,
) {
  const expires = Number(exp);
  if (!sig || !Number.isSafeInteger(expires)) return false;
  if (expires < now.getTime() / 1000) return false;
  const want = Buffer.from(signature(secret, id, expires));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Raster images an admin may open in the browser rather than download. */
const viewable = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

export type FormFilesOptions = LinkOptions & {
  storage: MediaStorage;
  status?: MediaStorageStatus;
  logger?: Pick<Logger, "warn">;
};

/**
 * Uploads are read into memory, so the bytes being read at once are
 * capped: each upload reserves its field's limit, and past the budget
 * visitors are asked to try again in a moment.
 */
const uploadBudget = 200 * 1024 * 1024;

export function createFormFiles(db: Database, options: FormFilesOptions) {
  const { storage, secret, origin } = options;
  let reading = 0;
  const status = options.status ?? {
    ready: true,
    kind: storage.kind,
    problem: null,
  };
  const now = options.now ?? (() => new Date());
  const logger = options.logger ?? { warn() {} };
  const expired = () =>
    new Date(now().getTime() - formLimits.unclaimedHours * 3_600_000);

  // Rows go first, then their objects: a file is never listed without its
  // bytes, and an object left by a failed remove is only storage.
  async function removeRows(where: SQL | undefined) {
    const gone = await db
      .delete(formFiles)
      .where(where)
      .returning({ key: formFiles.key });
    if (gone.length)
      await storage
        .remove(gone.map((row) => row.key))
        .catch((error) =>
          logger.warn(
            { err: error },
            "Removing form files from storage failed",
          ),
        );
    return gone.length;
  }

  function download(row: Row, inline = false) {
    return {
      row,
      headers: {
        "Content-Type": row.mime,
        "Content-Length": String(row.size),
        "Content-Disposition": `${inline && viewable.has(row.mime) ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(row.name)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
      read: () => storage.get(row.key),
    };
  }

  return {
    /** Stores one file for a live form's file field. */
    async store(
      form: { id: string },
      field: FormField,
      filename: string,
      request: Request,
    ): Promise<FormFile> {
      if (!status.ready)
        throw new HTTPException(503, {
          message:
            "This form can't take files right now. Try again later, or send it without the file.",
          cause: { code: mediaErrorCodes.storageUnset },
        });
      const rules = formFileRules(field);
      const mb = field.maxSize ?? formLimits.defaultFileMb;
      const declared = Number(request.headers.get("content-length"));
      const reserve =
        declared > 0 ? Math.min(declared, rules.maxBytes) : rules.maxBytes;
      if (reading + reserve > uploadBudget)
        throw new HTTPException(503, {
          message:
            "Lots of files are uploading right now. Try again in a moment.",
        });
      reading += reserve;
      let bytes: Uint8Array;
      try {
        bytes = await readCapped(
          request,
          // A body longer than it said is refused, so the reserve holds.
          reserve,
          `Files can be up to ${mb} MB; this one is larger.`,
        );
      } finally {
        reading -= reserve;
      }
      if (!bytes.length)
        throw new HTTPException(400, { message: "This file is empty." });
      const mime = sniffFormFile(bytes);
      if (!mime || !rules.mimes.includes(mime))
        throw new HTTPException(400, {
          message: `This form doesn't take this type of file. ${formFileHint(field)}`,
        });
      const { ext } = formFileTypes[mime];
      const id = randomBytes(16).toString("hex");
      const key = `forms/${id}/${randomBytes(4).toString("hex")}/original.${ext}`;
      const name = cleanFileName(filename, ext);
      await storage.put(key, bytes, mime);
      try {
        await db.insert(formFiles).values({
          id,
          formId: form.id,
          fieldKey: field.key,
          name,
          mime,
          size: bytes.length,
          key,
          createdAt: now(),
        });
      } catch (error) {
        await storage.remove([key]).catch(() => {});
        throw error;
      }
      return { id, name, type: mime, size: bytes.length };
    },

    /**
     * Checks the files a submission names are this form's own uploads to
     * those fields, still waiting, and gives the answers to store: each
     * file as `<id>/<name>`.
     */
    async prepare(
      formId: string,
      definition: FormDefinition,
      values: Record<string, FormValue>,
    ): Promise<
      | { ok: true; values: Record<string, FormValue>; ids: string[] }
      | { ok: false; errors: Record<string, string> }
    > {
      const fields = formFields(definition).filter(
        (field) => field.type === "file" && Array.isArray(values[field.key]),
      );
      const ids = fields.flatMap((field) => values[field.key] as string[]);
      if (!ids.length) return { ok: true, values, ids };
      const rows = await db
        .select()
        .from(formFiles)
        .where(inArray(formFiles.id, ids));
      const byId = new Map(rows.map((row) => [row.id, row]));
      const errors: Record<string, string> = {};
      const out = { ...values };
      for (const field of fields) {
        const named = values[field.key] as string[];
        const found = named.map((id) => byId.get(id));
        if (
          found.some(
            (row) =>
              !row ||
              row.formId !== formId ||
              row.fieldKey !== field.key ||
              row.submissionId !== null ||
              row.createdAt < expired(),
          )
        )
          errors[field.key] =
            "This file has expired. Remove it and upload it again.";
        else out[field.key] = found.map((row) => `${row?.id}/${row?.name}`);
      }
      return Object.keys(errors).length
        ? { ok: false, errors }
        : { ok: true, values: out, ids };
    },

    /** Gives waiting files to a submission; how many it got. */
    async attach(tx: Tx, formId: string, submissionId: string, ids: string[]) {
      if (!ids.length) return 0;
      const claimed = await tx
        .update(formFiles)
        .set({ submissionId })
        .where(
          and(
            inArray(formFiles.id, ids),
            eq(formFiles.formId, formId),
            isNull(formFiles.submissionId),
            // Not one the sweep may be removing now.
            gt(formFiles.createdAt, expired()),
          ),
        )
        .returning({ id: formFiles.id });
      return claimed.length;
    },

    /** A sent file of this form, for an admin. */
    async forAdmin(formId: string, fileId: string, inline = false) {
      const [found] = await db
        .select({ file: formFiles })
        .from(formFiles)
        .innerJoin(
          formSubmissions,
          eq(formSubmissions.id, formFiles.submissionId),
        )
        .where(
          and(eq(formFiles.id, fileId), eq(formSubmissions.formId, formId)),
        )
        .limit(1);
      if (!found)
        throw new HTTPException(404, { message: "That file isn't here" });
      return download(found.file, inline);
    },

    /** A sent file, through a webhook's signed link. */
    async forLink(fileId: string, exp?: string, sig?: string) {
      if (!validLink(secret, fileId, exp, sig, now()))
        throw new HTTPException(403, {
          message:
            "This link has expired or isn't valid. Download the file from the form's inbox.",
        });
      const [found] = await db
        .select()
        .from(formFiles)
        .where(eq(formFiles.id, fileId))
        .limit(1);
      if (!found?.submissionId)
        throw new HTTPException(404, { message: "That file isn't here" });
      return download(found);
    },

    /** Where an admin downloads a file (the export links here). */
    adminLink: (formId: string, fileId: string) =>
      `${origin.replace(/\/$/, "")}/api/admin/forms/${encodeURIComponent(formId)}/files/${fileId}`,

    /**
     * Deletes the files of these submissions, before they go. Without
     * storage the rows stay: they lose their submission when it goes, and
     * the sweep removes them, bytes and all, once storage is back.
     */
    async removeForSubmissions(submissionIds: string[]) {
      if (!submissionIds.length || !status.ready) return 0;
      return removeRows(inArray(formFiles.submissionId, submissionIds));
    },

    /** Deletes every file sent to a form, before it goes (as above). */
    async removeForForm(formId: string) {
      if (!status.ready) return 0;
      return removeRows(eq(formFiles.formId, formId));
    },

    /**
     * Deletes uploads never sent, and files left without a submission (one
     * deleted another way), once they're a day old, in batches until none
     * are left. Never throws: it runs on a timer.
     */
    async sweep() {
      if (!status.ready) return 0;
      let removed = 0;
      try {
        for (let batch = 0; batch < 100; batch++) {
          const old = db
            .select({ id: formFiles.id })
            .from(formFiles)
            .where(
              and(
                isNull(formFiles.submissionId),
                sql`${formFiles.createdAt} < ${expired().toISOString()}::timestamptz`,
              ),
            )
            .limit(500);
          // Claimed since it was picked? The row stays.
          const count = await removeRows(
            and(inArray(formFiles.id, old), isNull(formFiles.submissionId)),
          );
          removed += count;
          if (count < 500) break;
        }
      } catch (error) {
        logger.warn({ err: error }, "Sweeping form files failed");
      }
      return removed;
    },
  };
}

export type FormFiles = ReturnType<typeof createFormFiles>;

/** A file answer's files, for `form.submitted` (links are added on send). */
export function linkedFiles(value: unknown) {
  return fileAnswers(value).map((file) => ({
    id: file.id,
    name: file.name,
    url: null,
  }));
}

type LinkEnv = { BETTER_AUTH_SECRET: string; APP_ORIGIN: string };
const linkOptions = (env: LinkEnv): LinkOptions => ({
  secret: env.BETTER_AUTH_SECRET,
  origin: env.APP_ORIGIN,
});

/** The webhooks' `beforeSend`: signs form files' links as each is sent. */
export const signFileLinks = (env: LinkEnv) => (payload: WebhookPayload) =>
  withFileLinks(payload, linkOptions(env));

/** The same for the app's hooks (PRD 105), as each run starts. */
export const signHookFileLinks =
  (env: LinkEnv) =>
  (name: string, payload: unknown): unknown =>
    name === "form.submitted"
      ? withSignedFiles(payload as WebhookPayload["data"], linkOptions(env))
      : payload;

/**
 * Signs a `form.submitted` payload's file links as it's sent, so each
 * attempt carries a fresh week and the stored payload (which viewers can
 * read in the delivery log) never holds a working link.
 */
export function withFileLinks(
  payload: WebhookPayload,
  link: LinkOptions,
): WebhookPayload {
  if (payload.type !== "form.submitted") return payload;
  const data = withSignedFiles(payload.data, link);
  return data === payload.data ? payload : { ...payload, data };
}

/** A `form.submitted` event's data with its files' links signed. */
function withSignedFiles(
  data: WebhookPayload["data"],
  link: LinkOptions,
): WebhookPayload["data"] {
  const submission = data.submission as SubmittedForm["submission"] | undefined;
  if (!submission?.fields?.some((field) => field.files?.length)) return data;
  return {
    ...data,
    submission: {
      ...submission,
      fields: submission.fields.map((field) =>
        field.files
          ? {
              ...field,
              files: field.files.map((file) => ({
                ...file,
                url: formFileLink(link, file),
              })),
            }
          : field,
      ),
    },
  };
}

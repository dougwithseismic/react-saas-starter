/*
 * Files in support chat (PRD 140, part B2): images and PDFs, sent by the
 * customer or the team. Shapes and limits are in
 * packages/contracts/src/support-files.ts.
 *
 * A file is stored as soon as it's picked and waits, unsent, until a
 * message carries it (`claim`). It's private: kept in media storage under
 * `support/`, and opened only through the support routes, by the
 * conversation's customer (never a note's file) or the team. An image is
 * kept as WebP, turned upright and without its metadata (location,
 * camera), with a smaller copy for the conversation; a PDF as it came.
 * Files never sent, and files whose message went (the conversation or the
 * account deleted: `message_id` is cleared), are swept after a day. A
 * file's row is written before its bytes and deleted after them, so bytes
 * are never left without a row that the sweep will find.
 */
import { randomBytes } from "node:crypto";
import {
  type MediaStorageStatus,
  mediaErrorCodes,
  type SupportAttachment,
  type SupportFileMime,
  type SupportUpload,
  supportFileLimits,
  supportFileTypes,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import { cleanFileName, readCapped } from "../forms/files.js";
import { prepareRaster, UnreadableImageError } from "../media/images.js";
import { sniff } from "../media/sniff.js";
import type { MediaStorage } from "../media/storage.js";

const {
  supportAttachments: files,
  supportMessages: messages,
  supportConversations: conversations,
  supportContacts: contacts,
} = schema;
type Row = typeof files.$inferSelect;

/** Who's asking: their account, or the visitor their cookie names. */
type Who = { userId: string | null; visitorId: string | null };

/** Who uploaded a file, so only they can send it. */
export const fileOwner = {
  customer: (who: Who) =>
    who.userId ? `user:${who.userId}` : `visitor:${who.visitorId ?? ""}`,
  team: (userId: string) => `team:${userId}`,
  /**
   * Whose uploads a customer's message may send: theirs; a new visitor's,
   * picked before they had a cookie; and, signed in, the visitor's their
   * cookie still names (picked before they signed in).
   */
  senders: (who: Who) => [
    ...new Set([
      fileOwner.customer(who),
      fileOwner.customer({ userId: null, visitorId: null }),
      fileOwner.customer({ userId: null, visitorId: who.visitorId }),
    ]),
  ],
};

/** What a blocked contact hears when they attach a file. */
export const supportFilesRefused = "Files can't be sent from this chat.";

/** Who reads a message's files: its customer, or the team. */
export type FileView = "customer" | "team";

/** Uploads outside the app's 1 MB body limit (app.ts). */
export const isSupportUpload = (method: string, path: string) =>
  method === "POST" && /^\/api\/(admin\/)?support\/attachments$/.test(path);

// Uploads are read into memory: past this many bytes being read at once,
// people are asked to try again in a moment.
const readingBudget = 100 * 1024 * 1024;
// The conversation's copy of an image.
const thumbWidth = 640;
// The sweep waits this long past the hour a file can no longer be sent, so
// it never removes the bytes of one a message is taking that moment.
const sweepGraceMs = 3_600_000;

const hex = (bytes: number) => randomBytes(bytes).toString("hex");

export function createSupportFiles(
  db: Database,
  {
    storage,
    status = { ready: true, kind: storage.kind, problem: null },
    logger,
    now = () => new Date(),
  }: {
    storage: MediaStorage;
    status?: MediaStorageStatus;
    logger?: Pick<Logger, "warn">;
    now?: () => Date;
  },
) {
  let reading = 0;

  /** Reads and checks the bytes: what they are, within the limit. */
  async function readFile(request: Request) {
    const declared = Number(request.headers.get("content-length"));
    const reserve =
      declared > 0
        ? Math.min(declared, supportFileLimits.bytes)
        : supportFileLimits.bytes;
    if (reading + reserve > readingBudget)
      throw new HTTPException(503, {
        message:
          "Lots of files are uploading right now. Try again in a moment.",
      });
    reading += reserve;
    try {
      return await readCapped(
        request,
        reserve,
        "Files can be up to 10 MB; this one is larger.",
        {
          stallMs: supportFileLimits.stallSeconds * 1000,
          totalMs: supportFileLimits.readSeconds * 1000,
        },
      );
    } finally {
      reading -= reserve;
    }
  }

  /** What's kept: an image's WebP copies, or the PDF as it came. */
  async function prepare(bytes: Uint8Array, mime: SupportFileMime) {
    if (!supportFileTypes[mime].image)
      return {
        kind: "pdf" as const,
        width: null,
        height: null,
        files: [{ file: "original.pdf", data: bytes, type: mime }],
      };
    // Only the two sizes kept: the largest, and the thumbnail.
    const kept = (all: number[]) => {
      const largest = all.at(-1);
      const thumb = all.find((width) => width >= thumbWidth);
      return thumb && thumb !== largest
        ? [thumb, largest ?? thumb]
        : all.slice(-1);
    };
    const image = await prepareRaster(bytes, kept).catch((error: unknown) => {
      if (error instanceof UnreadableImageError)
        throw new HTTPException(422, { message: error.message });
      throw error;
    });
    const largest = image.renditions.at(-1);
    if (!largest)
      throw new HTTPException(422, {
        message: "This image couldn't be read; it may be damaged.",
      });
    const thumb = image.renditions.find((each) => each.width >= thumbWidth);
    const files = [
      {
        file: `${largest.width}.webp`,
        data: largest.data as Uint8Array,
        type: "image/webp",
      },
    ];
    if (thumb && thumb !== largest)
      files.push({
        file: `${thumb.width}.webp`,
        data: thumb.data,
        type: "image/webp",
      });
    return {
      kind: "image" as const,
      width: image.width,
      height: image.height,
      files,
    };
  }

  /** Stores one file for `owner` to send with a message. */
  async function store(
    owner: string,
    filename: string,
    request: Request,
  ): Promise<SupportUpload> {
    if (!status.ready)
      throw new HTTPException(503, {
        message: "Files can't be sent right now. Write it in words instead.",
        cause: { code: mediaErrorCodes.storageUnset },
      });
    const bytes = await readFile(request);
    if (!bytes.length)
      throw new HTTPException(400, { message: "This file is empty." });
    const found = sniff(bytes);
    const mime = found.ok && found.mime in supportFileTypes ? found.mime : null;
    if (!mime)
      throw new HTTPException(415, {
        message: "Attach an image (JPEG, PNG, WebP, GIF or AVIF) or a PDF.",
      });
    const prepared = await prepare(bytes, mime as SupportFileMime);
    const id = hex(16);
    const folder = `support/${id}/${hex(4)}`;
    const stored = prepared.files.map((each) => ({
      ...each,
      key: `${folder}/${each.file}`,
    }));
    const keys = stored.map((each) => each.key);
    const [main, thumb] = stored;
    if (!main) throw new Error("A prepared file came back empty");
    const size = main.data.length;
    const ext = prepared.kind === "pdf" ? "pdf" : "webp";
    const name = cleanFileName(filename, ext).slice(-supportFileLimits.name);
    // The row first: if the server stops part way, the sweep finds it and
    // removes whatever bytes were written. Its id isn't known to anyone
    // until this answers, so nothing sends it before its bytes are there.
    await db.insert(files).values({
      id,
      owner,
      kind: prepared.kind,
      name,
      mime: prepared.kind === "pdf" ? mime : "image/webp",
      size,
      width: prepared.width,
      height: prepared.height,
      key: main.key,
      thumbKey: thumb?.key ?? null,
      createdAt: now(),
    });
    try {
      await Promise.all(
        stored.map((each) => storage.put(each.key, each.data, each.type)),
      );
    } catch (error) {
      // Bytes, then the row; left for the sweep if either fails.
      await storage
        .remove(keys)
        .then(() => db.delete(files).where(eq(files.id, id)))
        .catch(() => {});
      throw error;
    }
    return {
      id,
      kind: prepared.kind,
      name,
      size,
      width: prepared.width,
      height: prepared.height,
    };
  }

  const unsentSince = () =>
    new Date(now().getTime() - supportFileLimits.unsentHours * 3_600_000);

  /**
   * Whether the asker is blocked: their account's contact, or the visitor's
   * their cookie names (a block on either holds once they're one).
   */
  async function blocked(who: Who) {
    const asker = or(
      who.userId ? eq(contacts.userId, who.userId) : undefined,
      who.visitorId
        ? and(
            eq(contacts.id, who.visitorId),
            isNull(contacts.mergedIntoId),
            isNull(contacts.deletedAt),
          )
        : undefined,
    );
    if (!asker) return false;
    const [found] = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(asker, isNotNull(contacts.blockedAt)))
      .limit(1);
    return !!found;
  }

  /** Hands unsent uploads to another owner: a visitor who signed in. */
  async function reown(tx: Transaction, from: string, to: string) {
    await tx
      .update(files)
      .set({ owner: to })
      .where(and(eq(files.owner, from), isNull(files.messageId)));
  }

  /**
   * Gives a message the files its sender uploaded and hasn't sent yet.
   * `owners`: whose uploads count (a new visitor's are `visitor:`).
   */
  async function claim(
    tx: Transaction,
    ids: string[] | undefined,
    owners: string[],
    messageId: string,
  ) {
    const unique = [...new Set(ids ?? [])];
    if (!unique.length) return;
    const taken = await tx
      .update(files)
      .set({ messageId })
      .where(
        and(
          inArray(files.id, unique),
          inArray(files.owner, owners),
          isNull(files.messageId),
          // Not one the sweep may be removing now.
          sql`${files.createdAt} > ${unsentSince().toISOString()}::timestamptz`,
        ),
      )
      .returning({ id: files.id });
    if (taken.length !== unique.length)
      throw new HTTPException(400, {
        message: "A file has expired or was already sent. Attach it again.",
      });
  }

  /** Each message's files, oldest first. */
  async function ofMessages(messageIds: string[]) {
    const byMessage = new Map<string, Row[]>();
    if (!messageIds.length) return byMessage;
    const rows = await db
      .select()
      .from(files)
      .where(inArray(files.messageId, messageIds))
      .orderBy(files.createdAt, files.id);
    for (const row of rows) {
      const id = row.messageId as string;
      const list = byMessage.get(id);
      if (list) list.push(row);
      else byMessage.set(id, [row]);
    }
    return byMessage;
  }

  /** A file as `view` sees it. */
  function shaped(row: Row, view: FileView): SupportAttachment {
    const base =
      view === "team"
        ? `/api/admin/support/attachments/${row.id}`
        : `/api/support/attachments/${row.id}`;
    return {
      id: row.id,
      kind: row.kind as SupportAttachment["kind"],
      name: row.name,
      size: row.size,
      width: row.width,
      height: row.height,
      url: base,
      thumb: row.kind === "image" ? `${base}?size=thumb` : null,
    };
  }

  function download(row: Row, thumb: boolean) {
    const key = thumb && row.thumbKey ? row.thumbKey : row.key;
    return {
      headers: {
        "Content-Type": row.mime,
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(row.name)}`,
        "X-Content-Type-Options": "nosniff",
        // Same origin only: another site can't show a customer's file.
        "Cross-Origin-Resource-Policy": "same-origin",
        // An image opened on its own can't run or load anything. Not a PDF:
        // browsers show a blank page for one under any such policy, and
        // their viewers keep a PDF's scripts away from the page (as the
        // media library's PDFs).
        ...(row.kind === "image"
          ? { "Content-Security-Policy": "default-src 'none'; sandbox" }
          : {}),
      },
      read: () => storage.get(key),
    };
  }

  const missing = () => new HTTPException(404, { message: "No such file" });

  /**
   * A sent file for its conversation's customer: their account's, or the
   * visitor's their cookie names. Never a note's.
   */
  async function forCustomer(id: string, who: Who, thumb = false) {
    if (!who.userId && !who.visitorId) throw missing();
    const [found] = await db
      .select({ file: files })
      .from(files)
      .innerJoin(messages, eq(messages.id, files.messageId))
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .where(
        and(
          eq(files.id, id),
          inArray(messages.kind, ["customer", "team"]),
          or(
            who.userId ? eq(contacts.userId, who.userId) : undefined,
            who.visitorId
              ? and(
                  eq(contacts.id, who.visitorId),
                  isNull(contacts.userId),
                  isNull(contacts.mergedIntoId),
                )
              : undefined,
          ),
        ),
      )
      .limit(1);
    if (!found) throw missing();
    return download(found.file, thumb);
  }

  /** A sent file, notes' included, for the team. */
  async function forTeam(id: string, thumb = false) {
    const [found] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, id), sql`${files.messageId} is not null`))
      .limit(1);
    if (!found) throw missing();
    return download(found, thumb);
  }

  /**
   * Deletes files never sent, and files whose message went, once they're
   * a day old, in batches: the bytes first, then the rows, so bytes that
   * couldn't be removed are tried again next time. Never throws: it runs
   * on a timer.
   */
  async function sweep() {
    if (!status.ready) return 0;
    let removed = 0;
    try {
      const before = new Date(unsentSince().getTime() - sweepGraceMs);
      for (let batch = 0; batch < 100; batch++) {
        const due = await db
          .select({ id: files.id, key: files.key, thumbKey: files.thumbKey })
          .from(files)
          .where(and(isNull(files.messageId), lt(files.createdAt, before)))
          .limit(500);
        if (!due.length) break;
        try {
          await storage.remove(
            due.flatMap((row) =>
              row.thumbKey ? [row.key, row.thumbKey] : [row.key],
            ),
          );
        } catch (error) {
          logger?.warn(
            { err: error },
            "Removing support files from storage failed",
          );
          break;
        }
        await db.delete(files).where(
          inArray(
            files.id,
            due.map((row) => row.id),
          ),
        );
        removed += due.length;
        if (due.length < 500) break;
      }
    } catch (error) {
      logger?.warn({ err: error }, "Sweeping support files failed");
    }
    return removed;
  }

  return {
    store,
    blocked,
    reown,
    claim,
    ofMessages,
    shaped,
    forCustomer,
    forTeam,
    sweep,
  };
}

export type SupportFiles = ReturnType<typeof createSupportFiles>;

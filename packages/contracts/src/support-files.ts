/*
 * Files in support chat (PRD 140, part B2): images and PDFs, both ways.
 * A file is uploaded on its own first (`POST /api/support/attachments` for
 * the customer, `POST /api/admin/support/attachments` for the team, the
 * bytes as the body) and then sent with a message by its id. Files are
 * private: kept in media storage under `support/`, opened only through the
 * support routes, by that conversation's customer or the team. A note's
 * files stay with the team. Images are kept as WebP without their metadata.
 */
import { z } from "zod";
import { formatBytes } from "./media.js";

const megabytes = (n: number) => n * 1024 * 1024;

export const supportFileLimits = {
  /** The largest file. */
  bytes: megabytes(10),
  /** Files one message carries. */
  perMessage: 4,
  /** Files one customer (or address) may upload in ten minutes. */
  perTenMinutes: 20,
  /** Files one customer uploads at once; the rest wait their turn. */
  atOnce: 2,
  /**
   * One address, whatever cookies it sends: a few people behind one
   * connection, but not a free file host.
   */
  fromAddress: {
    atOnce: 4,
    perTenMinutes: 40,
    bytesPerDay: megabytes(200),
  },
  /** An upload that sends nothing for this long is dropped (seconds). */
  stallSeconds: 20,
  /** An upload still sending after this long is dropped (seconds). */
  readSeconds: 120,
  /** A file not sent with a message within this long is deleted (hours). */
  unsentHours: 24,
  /** A file's name's characters. */
  name: 120,
} as const;

/** What a file may be, by its bytes. */
export const supportFileTypes = {
  "image/jpeg": { label: "JPEG", image: true },
  "image/png": { label: "PNG", image: true },
  "image/webp": { label: "WebP", image: true },
  "image/gif": { label: "GIF", image: true },
  "image/avif": { label: "AVIF", image: true },
  "application/pdf": { label: "PDF", image: false },
} as const;
export type SupportFileMime = keyof typeof supportFileTypes;
/** What the file picker offers. */
export const supportFileAccept = Object.keys(supportFileTypes).join(",");

/**
 * Why a file can't go, before it's sent; null when it can. A file the
 * browser can't name the type of goes, and the server reads its bytes.
 */
export function supportFileProblem(file: { type: string; size: number }) {
  if (file.type && !(file.type in supportFileTypes))
    return "Attach an image (JPEG, PNG, WebP, GIF or AVIF) or a PDF.";
  if (file.size > supportFileLimits.bytes)
    return `Files can be up to ${formatBytes(supportFileLimits.bytes)}; this one is ${formatBytes(file.size)}.`;
  if (!file.size) return "This file is empty.";
  return null;
}

export const supportFileKinds = ["image", "pdf"] as const;
export type SupportFileKind = (typeof supportFileKinds)[number];

/** A file on a message, as whoever reads the message sees it. */
export const supportAttachmentSchema = z.object({
  id: z.string(),
  kind: z.enum(supportFileKinds),
  name: z.string(),
  size: z.number().int(),
  /** An image's size, to keep its place while it loads. */
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  /** Where it opens: the customer's route, or the team's. */
  url: z.string(),
  /** An image's smaller copy for the conversation; null for a PDF. */
  thumb: z.string().nullable(),
});
export type SupportAttachment = z.infer<typeof supportAttachmentSchema>;

/** The answer to an upload: the id a message sends it with. */
export const supportUploadSchema = supportAttachmentSchema.omit({
  url: true,
  thumb: true,
});
export type SupportUpload = z.infer<typeof supportUploadSchema>;

/** The files a message sends, by the ids their uploads answered. */
export const supportAttachmentIdsSchema = z
  .array(z.string().regex(/^[0-9a-f]{32}$/))
  .max(supportFileLimits.perMessage, {
    message: `Send up to ${supportFileLimits.perMessage} files with a message`,
  });

/** A message's words, or what stands for them when it's only files. */
export const supportFilesText = (count: number) =>
  count === 1 ? "Sent a file" : `Sent ${count} files`;

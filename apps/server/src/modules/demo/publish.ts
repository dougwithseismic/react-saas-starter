/*
 * Publishing the feature clips (PRD 89) in two halves, so production's
 * database never needs a public address:
 *
 * - the files, from the machine that recorded them (scripts/demos-publish.ts):
 *   each is prepared as the library would (a poster's WebP sizes and all),
 *   checked against the bucket by HEAD and uploaded when it isn't there;
 * - the library's rows, by the server itself (src/demos-apply.ts, run in
 *   its container over `railway ssh`, or in-process for a local database):
 *   applyDemoPlan points each fixed id at its revision, links the video's
 *   companions and writes the audit log.
 *
 * The plan between them names the storage the files went to; the server
 * refuses one that isn't its own. Both halves only ever print hosts and
 * bucket names, never a password or key.
 */
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  type DemoRole,
  demoFeatureSchema,
  demoRoles,
  demosActorId,
  type MediaMime,
  mediaIdPattern,
  mediaKinds,
  mediaLimits,
  mediaTypes,
} from "@repo/contracts";
import { createDatabase } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { type Environment, readEnvironment } from "../../config/env.js";
import type { Audit } from "../audit/service.js";
import { createAudit } from "../audit/service.js";
import {
  createMedia,
  type Media,
  type MediaAdoptAction,
} from "../media/service.js";
import { defaultMediaDir, storageFromEnv } from "../media/storage.js";
import { demoFolder } from "./clips.js";

/** A refusal or failure to show as it is, without a stack. */
export class DemoPublishError extends Error {}

// ---- Where the files are kept ----------------------------------------------

/** Media storage as both halves can compare it: no keys, just where. */
export const storageTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("disk"), dir: z.string().min(1) }),
  z.object({
    kind: z.literal("s3"),
    endpoint: z.string().min(1),
    bucket: z.string().min(1),
  }),
]);
export type StorageTarget = z.infer<typeof storageTargetSchema>;

type StorageEnv = Pick<Environment, "MEDIA_DIR" | "S3_BUCKET" | "S3_ENDPOINT">;

export function storageTargetOf(env: StorageEnv): StorageTarget {
  if (env.S3_BUCKET)
    return {
      kind: "s3",
      endpoint: env.S3_ENDPOINT
        ? new URL(env.S3_ENDPOINT).origin.toLowerCase()
        : "",
      bucket: env.S3_BUCKET,
    };
  return { kind: "disk", dir: resolve(env.MEDIA_DIR ?? defaultMediaDir) };
}

export const sameStorage = (a: StorageTarget, b: StorageTarget) =>
  a.kind === "s3" && b.kind === "s3"
    ? a.endpoint === b.endpoint && a.bucket === b.bucket
    : a.kind === "disk" && b.kind === "disk" && a.dir === b.dir;

export const describeStorage = (target: StorageTarget) =>
  target.kind === "s3"
    ? `the bucket ${target.bucket} at ${target.endpoint ? new URL(target.endpoint).host : "(no endpoint)"}`
    : `the folder ${target.dir}`;

/** This machine, by any of its names. */
export const isLocalHost = (host: string) => {
  const name = host.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    name === "localhost" ||
    name === "::1" ||
    name === "127.0.0.1" ||
    name.endsWith(".localhost")
  );
};

/** Whether files go somewhere on this machine: a folder, or a bucket served from it. */
export const storageIsLocal = (target: StorageTarget) =>
  target.kind === "disk" ||
  (Boolean(target.endpoint) && isLocalHost(new URL(target.endpoint).hostname));

// ---- The plan --------------------------------------------------------------

const mimes = Object.keys(mediaTypes) as [MediaMime, ...MediaMime[]];

/** What the library's row says about a prepared file (mediaFileColumns). */
const columnsSchema = z.object({
  mime: z.enum(mimes),
  kind: z.enum(mediaKinds),
  bytes: z.number().int().nonnegative(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  renditions: z
    .array(
      z.object({
        width: z.number().int().positive(),
        height: z.number().int().positive(),
        bytes: z.number().int().nonnegative(),
      }),
    )
    .max(24),
  placeholder: z.string().max(20_000).nullable(),
  color: z.string().max(32).nullable(),
});

const plannedFileSchema = z
  .object({
    role: z.enum(demoRoles),
    id: z.string().regex(mediaIdPattern),
    filename: z.string().min(1).max(255),
    revision: z.string().regex(/^[0-9a-f]{8}$/),
    columns: columnsSchema,
  })
  .refine((file) => mediaTypes[file.columns.mime].kind === file.columns.kind, {
    message: "The file's kind doesn't match its type",
  });

const plannedClipSchema = z.object({
  feature: demoFeatureSchema,
  alt: z.string().trim().min(1).max(mediaLimits.alt),
  files: z
    .array(plannedFileSchema)
    .length(demoRoles.length)
    .refine(
      (files) =>
        demoRoles.every((role) => files.some((file) => file.role === role)),
      { message: "Each clip has a video, a WebM, a poster and captions" },
    ),
});

/** What the file half sends the library half. */
export const demoPlanSchema = z.object({
  version: z.literal(1),
  /** Where the files were uploaded: the library half must keep its files there. */
  storage: storageTargetSchema,
  clips: z.array(plannedClipSchema).min(1),
});
export type DemoPlan = z.infer<typeof demoPlanSchema>;
export type DemoPlannedFile = DemoPlan["clips"][number]["files"][number];

/** A plan as one shell-safe word (gzipped JSON in base64url, starting "H4sI"). */
export const encodePlan = (plan: DemoPlan) =>
  gzipSync(JSON.stringify(plan)).toString("base64url");

export function decodePlan(encoded: string): DemoPlan {
  let json: unknown;
  try {
    json = JSON.parse(
      gunzipSync(Buffer.from(encoded.trim(), "base64url")).toString("utf8"),
    );
  } catch {
    throw new DemoPublishError(
      "The plan didn't arrive whole: it isn't gzipped JSON. Run pnpm demos:publish again.",
    );
  }
  const parsed = demoPlanSchema.safeParse(json);
  if (!parsed.success)
    throw new DemoPublishError(
      `The plan isn't one this server reads: ${parsed.error.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join(".")} ${issue.message}`)
        .join(
          "; ",
        )}. Deploy the same version as the publisher's, then run it again.`,
    );
  return parsed.data;
}

// ---- The library half ------------------------------------------------------

export type DemoFileOutcome = {
  role: DemoRole;
  id: string;
  action: MediaAdoptAction;
  /** How many of its files storage doesn't have. */
  missing: number;
};
export type DemoClipOutcome = {
  feature: string;
  files: DemoFileOutcome[];
  /** Whether the video's poster, captions or WebM needed linking. */
  relink: boolean;
  /** Replaced revisions' files, to remove once pages are done with them. */
  retired: string[];
};
export type DemoApplyResult = {
  version: 1;
  /** The host of the site whose library this is (APP_ORIGIN). */
  site: string;
  applied: boolean;
  clips: DemoClipOutcome[];
};

/** The line the library half ends with, read by the file half. */
export const demoResultMarker = "DEMOS-RESULT";
export const demoErrorMarker = "DEMOS-ERROR";
export const encodeResult = (result: DemoApplyResult) =>
  `${demoResultMarker} ${Buffer.from(JSON.stringify(result)).toString("base64url")}`;
export const encodeError = (message: string) =>
  `${demoErrorMarker} ${Buffer.from(message).toString("base64url")}`;

/** The result or refusal in a run's output, or null when it has neither. */
export function readOutcome(
  output: string,
): { result: DemoApplyResult } | { error: string } | null {
  for (const line of output.split(/\r?\n/).reverse()) {
    const [marker, payload] = line.trim().split(/\s+/);
    if (!payload) continue;
    if (marker === demoResultMarker)
      return {
        result: JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
      };
    if (marker === demoErrorMarker)
      return { error: Buffer.from(payload, "base64url").toString("utf8") };
  }
  return null;
}

const auditActor = { actorId: demosActorId, actorEmail: "Demo publisher" };
// The companions first, so the video can link them.
const order: DemoRole[] = ["poster", "captions", "webm", "video"];

/**
 * Points each clip's fixed ids at the plan's revisions, then links the
 * video to its poster, captions and WebM. Without `apply` it only says
 * what it would do. Every write is in the audit log, by the demo publisher.
 */
export async function applyDemoPlan({
  media,
  audit,
  storage,
  site,
  plan,
  apply,
}: {
  media: Pick<Media, "adopt" | "get" | "update">;
  audit: Pick<Audit, "record">;
  /** This server's storage, which must be where the files went. */
  storage: StorageTarget;
  site: string;
  plan: DemoPlan;
  apply: boolean;
}): Promise<DemoApplyResult> {
  if (!sameStorage(plan.storage, storage))
    throw new DemoPublishError(
      `The files went to ${describeStorage(plan.storage)}, but ${site} keeps its files in ${describeStorage(storage)}. Run the publisher with this server's variables (railway run -s server) so both are the same.`,
    );
  const clips: DemoClipOutcome[] = [];
  for (const clip of plan.clips) {
    const byRole = new Map(clip.files.map((file) => [file.role, file]));
    const fileOf = (role: DemoRole) => byRole.get(role) as DemoPlannedFile;
    const outcome: DemoClipOutcome = {
      feature: clip.feature,
      files: [],
      relink: false,
      retired: [],
    };
    for (const role of order) {
      const file = fileOf(role);
      const adopted = await media.adopt(
        file.id,
        {
          filename: file.filename,
          folder: demoFolder,
          alt: clip.alt,
          revision: file.revision,
          columns: file.columns,
        },
        { apply },
      );
      outcome.files.push({
        role,
        id: file.id,
        action: adopted.action,
        missing: adopted.missing.length,
      });
      if (!apply || adopted.action === "keep") continue;
      if (adopted.previous) outcome.retired.push(...adopted.previous.keys);
      const label = { targetType: "media" as const, targetId: file.id };
      const about = {
        filename: file.filename,
        mime: file.columns.mime,
        bytes: file.columns.bytes,
        revision: file.revision,
      };
      await audit.record({
        ...auditActor,
        ...label,
        targetLabel: file.filename,
        ...(adopted.action === "create"
          ? { action: "media.uploaded", details: about }
          : adopted.action === "replace"
            ? {
                action: "media.replaced",
                details: { ...about, from: adopted.previous?.revision },
              }
            : {
                action: "media.updated",
                details: {
                  filename: file.filename,
                  folder: demoFolder,
                  alt: clip.alt,
                },
              }),
      });
    }

    const video = fileOf("video");
    const wanted = {
      poster: fileOf("poster").id,
      captions: fileOf("captions").id,
      alternate: fileOf("webm").id,
    };
    const current = await media.get(video.id).catch((error: unknown) => {
      if (error instanceof HTTPException && error.status === 404) return null;
      throw error;
    });
    outcome.relink =
      !current ||
      current.video?.poster?.id !== wanted.poster ||
      current.video?.captions?.id !== wanted.captions ||
      current.video?.alternate?.id !== wanted.alternate;
    if (apply && outcome.relink) {
      await media.update(video.id, wanted);
      await audit.record({
        ...auditActor,
        action: "media.updated",
        targetType: "media",
        targetId: video.id,
        targetLabel: video.filename,
        details: wanted,
      });
    }
    clips.push(outcome);
  }
  return { version: 1, site, applied: apply, clips };
}

/**
 * The server's settings, as it reads them. Publishing signs no links and
 * sets no cookies, so the server's address and secret only need to be
 * valid where they aren't set (a local run).
 */
export function demoSettings(source: NodeJS.ProcessEnv) {
  try {
    return readEnvironment({
      BETTER_AUTH_URL: "http://localhost:3000",
      APP_ORIGIN: "http://localhost:3000",
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
      ...source,
    });
  } catch (error) {
    if (error instanceof z.ZodError)
      throw new DemoPublishError(
        `These settings aren't right: ${error.issues.map((issue) => `${issue.path.join(".")} (${issue.message})`).join(", ")}. Run with the server's variables.`,
      );
    throw error;
  }
}

/** The site a library belongs to: its address's host. */
export const siteOf = (env: Pick<Environment, "APP_ORIGIN">) =>
  new URL(env.APP_ORIGIN).host;

/**
 * The library half, against the database and storage in `source` (the
 * server's environment): reads an encoded plan, applies it (or not), and
 * returns what it did.
 */
export async function runDemoApply({
  source,
  encoded,
  apply,
  warn = (message) => console.warn(message),
}: {
  source: NodeJS.ProcessEnv;
  encoded: string;
  apply: boolean;
  warn?: (message: string) => void;
}): Promise<DemoApplyResult> {
  const plan = decodePlan(encoded);
  const env = demoSettings(source);
  const { storage, status } = storageFromEnv(env);
  if (!status.ready)
    throw new DemoPublishError(`Media storage isn't ready: ${status.problem}`);
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const logger = {
    warn: (_details: unknown, message?: string) => warn(message ?? "warning"),
    info() {},
    error: (_details: unknown, message?: string) => warn(message ?? "error"),
  };
  try {
    const media = createMedia(db, {
      storage,
      status,
      secret: env.BETTER_AUTH_SECRET,
      publicUrl: env.S3_PUBLIC_URL,
      logger: logger as never,
    });
    return await applyDemoPlan({
      media,
      audit: createAudit(db, { logger: logger as never }),
      storage: storageTargetOf(env),
      site: siteOf(env),
      plan,
      apply,
    });
  } finally {
    await pool.end();
  }
}

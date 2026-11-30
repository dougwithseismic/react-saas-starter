import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac, randomBytes } from "node:crypto";
import {
  type MediaStorageStatus,
  mediaErrorCodes,
  organizationLogoLimits,
  organizationLogoTypes,
} from "@repo/contracts";
import { and, type Database, eq, schema, sql } from "@repo/db";
import { isAPIError } from "better-auth/api";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import sharp from "sharp";
import type { Logger } from "../../lib/logger.js";
import type { Auth } from "../auth/auth.js";
import { sniff } from "../media/sniff.js";
import type { MediaStorage } from "../media/storage.js";

/**
 * Organisation logos (PRD 90). Owners and admins upload one image; the
 * server crops it to a square WebP without its metadata, keeps it in media
 * storage, and sets the organisation's logo through Better Auth's
 * organization plugin, which checks the member may update it. Each upload
 * gets a new address, so a logo is cached for a year.
 *
 * Every organisation's files sit in a folder of its own, named by an HMAC
 * of its id under the server's secret, so no organisation can name, keep
 * or delete another's file. Only this service sets a logo; once one is set
 * (or cleared) every other file in the folder is deleted, so a failed or
 * overtaken upload leaves nothing behind.
 */

export const organizationLogoPath = "/api/organization-logos";
const urlPattern =
  /^\/api\/organization-logos\/([0-9a-f]{32})\/([0-9a-f]{8})\.webp$/;

/** The organisation's own folder name: 32 hex characters no one can guess. */
export function logoAsset(secret: string, organizationId: string) {
  return createHmac("sha256", secret)
    .update(`organization-logo:${organizationId}`)
    .digest("hex")
    .slice(0, 32);
}
const folderOf = (asset: string) => `logos/${asset}/`;
const keyOf = (asset: string, revision: string) =>
  `logos/${asset}/${revision}/256.webp`;

/**
 * The storage key behind a logo address, only when the address is in this
 * organisation's own folder; null for anyone else's, or none.
 */
export function ownLogoKey(
  secret: string,
  organizationId: string,
  url: string | null | undefined,
) {
  const match = url ? urlPattern.exec(url) : null;
  if (!match?.[1] || !match[2]) return null;
  return match[1] === logoAsset(secret, organizationId)
    ? keyOf(match[1], match[2])
    : null;
}

// Set while the logo service writes, so the organisation hooks can tell its
// update from anyone else's call to Better Auth's update endpoint.
const serviceWrite = new AsyncLocalStorage<{
  organizationId: string;
  logo: string | null;
}>();

/** Whether this update is the logo service setting exactly this logo. */
export function isServiceLogoWrite(organizationId: string, logo: unknown) {
  const write = serviceWrite.getStore();
  return write?.organizationId === organizationId && write.logo === logo;
}
/** Whether any logo service write is under way here. */
export const inServiceLogoWrite = () => serviceWrite.getStore() !== undefined;

/**
 * One logo change at a time per organisation, across server processes, so
 * two uploads can't each delete the other's file.
 */
export function withLogoLock<T>(
  db: Database,
  organizationId: string,
  work: () => Promise<T>,
) {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(90, hashtext(${organizationId}))`,
    );
    return work();
  });
}

/**
 * Deletes every file in the organisation's folder except `keep`'s (the
 * logo it has now). Failures are logged: a stray file is only a stray file.
 */
export async function tidyLogos(
  storage: MediaStorage,
  secret: string,
  organizationId: string,
  keep: string | null,
  logger?: Logger,
) {
  const kept = ownLogoKey(secret, organizationId, keep);
  try {
    const stray = (
      await storage.list(folderOf(logoAsset(secret, organizationId)))
    ).filter((key) => key !== kept);
    if (stray.length) await storage.remove(stray);
  } catch (error) {
    logger?.warn(
      { organizationId, err: error },
      "organisation logo files not tidied",
    );
  }
}

const fail = (status: ContentfulStatusCode, message: string, code?: string) =>
  new HTTPException(status, { message, cause: code ? { code } : {} });

/** Better Auth's refusal, as this API answers errors. */
function translate(error: unknown): never {
  if (isAPIError(error)) {
    const body = (error.body ?? {}) as { message?: string; code?: string };
    throw fail(
      error.statusCode as ContentfulStatusCode,
      body.message || "The logo couldn't be saved",
      body.code,
    );
  }
  throw error;
}

const managerRole = (role: string) =>
  role.split(",").some((value) => ["owner", "admin"].includes(value.trim()));

/** A square WebP of the image: turned upright, no metadata, first frame. */
export async function squareLogo(bytes: Uint8Array) {
  const found = sniff(bytes);
  if (
    !found.ok ||
    !(organizationLogoTypes as readonly string[]).includes(found.mime)
  )
    throw fail(
      415,
      "Use a PNG, JPEG, WebP, GIF or AVIF image for the logo.",
      mediaErrorCodes.unsupported,
    );
  const { size } = organizationLogoLimits;
  try {
    return await sharp(bytes, {
      limitInputPixels: 40_000_000,
      failOn: "error",
    })
      .rotate()
      .resize(size, size, { fit: "cover" })
      .webp({ quality: 86 })
      .toBuffer();
  } catch {
    throw fail(
      422,
      "That image couldn't be read; it may be damaged. Export it again and try that.",
      mediaErrorCodes.unreadable,
    );
  }
}

export function createOrganizationLogos(
  db: Database,
  auth: Auth,
  options: {
    storage: MediaStorage;
    status: MediaStorageStatus;
    /** The server's secret, which names each organisation's folder. */
    secret: string;
    logger?: Logger;
  },
) {
  const { storage, status, secret, logger } = options;
  const { member } = schema;

  async function assertManager(organizationId: string, userId: string) {
    const [row] = await db
      .select({ role: member.role })
      .from(member)
      .where(
        and(
          eq(member.organizationId, organizationId),
          eq(member.userId, userId),
        ),
      );
    if (!row) throw fail(403, "You're not a member of this organisation");
    if (!managerRole(row.role))
      throw fail(
        403,
        "Only the organisation's owners and admins can change its logo",
        "ADMIN_REQUIRED",
      );
  }

  // Through Better Auth, so its own permission check applies, marked as
  // this service's write so the hooks let the address through.
  function setLogo(
    organizationId: string,
    headers: Headers,
    logo: string | null,
  ) {
    return serviceWrite.run({ organizationId, logo }, () =>
      auth.api
        .updateOrganization({
          headers,
          body: { organizationId, data: { logo } },
        })
        .catch(translate),
    );
  }

  return {
    async save(
      organizationId: string,
      userId: string,
      headers: Headers,
      bytes: Uint8Array,
    ) {
      await assertManager(organizationId, userId);
      if (!status.ready)
        throw fail(
          503,
          "Uploads aren't set up on this server yet, so logos can't be kept.",
          mediaErrorCodes.storageUnset,
        );
      if (bytes.length > organizationLogoLimits.bytes)
        throw fail(
          413,
          "That image is too large for a logo: use one under 900 KB.",
          mediaErrorCodes.tooLarge,
        );
      const webp = await squareLogo(bytes);
      const asset = logoAsset(secret, organizationId);
      const revision = randomBytes(4).toString("hex");
      const url = `${organizationLogoPath}/${asset}/${revision}.webp`;
      return withLogoLock(db, organizationId, async () => {
        const key = keyOf(asset, revision);
        await storage.put(key, webp, "image/webp");
        try {
          await setLogo(organizationId, headers, url);
        } catch (error) {
          // Refused: only the file just stored goes; the logo stays.
          await storage.remove([key]).catch(() => {});
          throw error;
        }
        await tidyLogos(storage, secret, organizationId, url, logger);
        return { logo: url };
      });
    },

    async remove(organizationId: string, userId: string, headers: Headers) {
      await assertManager(organizationId, userId);
      return withLogoLock(db, organizationId, async () => {
        await setLogo(organizationId, headers, null);
        await tidyLogos(storage, secret, organizationId, null, logger);
        return { logo: null };
      });
    },

    /** A logo's bytes by its address's parts, or null. */
    read(asset: string, revision: string) {
      return storage.get(keyOf(asset, revision));
    },
  };
}
export type OrganizationLogos = ReturnType<typeof createOrganizationLogos>;

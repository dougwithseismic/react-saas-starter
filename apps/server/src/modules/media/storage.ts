import { createReadStream } from "node:fs";
import { mkdir, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { AwsClient } from "aws4fetch";
import type { Environment } from "../../config/env.js";

/**
 * Where uploaded files' bytes live (PRD 75): an S3-compatible bucket in
 * production (Railway Buckets, S3, R2, MinIO), a folder on disk in
 * development and tests. Keys are `<id>/<revision>/<file>`, checked against
 * one pattern before either store sees them, so a key can never reach
 * outside its asset's folder.
 */
export type MediaStorage = {
  readonly kind: "disk" | "s3";
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** The file's bytes (a range of them when asked), or null when missing. */
  get(
    key: string,
    range?: { start: number; end: number },
  ): Promise<ReadableStream<Uint8Array> | null>;
  remove(keys: string[]): Promise<void>;
};

const keyPattern =
  /^[0-9a-f]{32}\/[0-9a-f]{8}\/(?:original\.[a-z0-9]{2,5}|\d{1,4}\.webp)$/;

export class MediaKeyError extends Error {}
export function checkKey(key: string) {
  if (!keyPattern.test(key))
    throw new MediaKeyError(`Not a media storage key: ${key.slice(0, 80)}`);
  return key;
}

/** Files in a folder, by default `.data/media` under the working directory. */
export function diskStorage(dir: string): MediaStorage {
  const root = resolve(dir);
  const pathOf = (key: string) => {
    const path = join(root, checkKey(key));
    if (!path.startsWith(`${root}/`)) throw new MediaKeyError(key);
    return path;
  };
  return {
    kind: "disk",
    async put(key, body) {
      const path = pathOf(key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, body);
    },
    async get(key, range) {
      const path = pathOf(key);
      const found = await stat(path).catch(() => null);
      if (!found?.isFile()) return null;
      return Readable.toWeb(
        createReadStream(path, range),
      ) as ReadableStream<Uint8Array>;
    },
    async remove(keys) {
      const folders = new Set<string>();
      for (const key of keys) {
        const path = pathOf(key);
        await rm(path, { force: true });
        folders.add(dirname(path));
      }
      // The revision's folder, then the asset's, once empty.
      for (const folder of folders)
        for (const each of [folder, dirname(folder)])
          await rmdir(each).catch(() => {});
    },
  };
}

export type S3Settings = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  /** `virtual` puts the bucket in the host name; `path` in the path. */
  urlStyle: "virtual" | "path";
};

export class MediaStorageError extends Error {}

/**
 * A bucket over S3's REST API, signed with SigV4. `fetch` is swappable so
 * tests check the requests without a network.
 */
export function s3Storage(
  settings: S3Settings,
  fetchImpl: (request: Request) => Promise<Response> = (request) =>
    fetch(request),
): MediaStorage {
  const client = new AwsClient({
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    region: settings.region,
    service: "s3",
  });
  const endpoint = new URL(settings.endpoint);
  const urlOf = (key: string) => {
    checkKey(key);
    const base =
      settings.urlStyle === "path"
        ? `${endpoint.origin}/${encodeURIComponent(settings.bucket)}`
        : `${endpoint.protocol}//${settings.bucket}.${endpoint.host}`;
    return `${base}/${key}`;
  };
  const send = async (key: string, init: RequestInit) => {
    const request = await client.sign(urlOf(key), init);
    return fetchImpl(request);
  };
  const failed = async (response: Response, what: string) => {
    const text = await response.text().catch(() => "");
    const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1];
    return new MediaStorageError(
      `The bucket refused to ${what} (${response.status}${code ? ` ${code}` : ""})`,
    );
  };
  return {
    kind: "s3",
    async put(key, body, contentType) {
      const response = await send(key, {
        method: "PUT",
        body: body as Uint8Array<ArrayBuffer>,
        headers: {
          "content-type": contentType,
          // Keys change with every revision, so a copy never goes stale.
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
      if (!response.ok) throw await failed(response, "store a file");
    },
    async get(key, range) {
      const response = await send(key, {
        method: "GET",
        headers: range ? { range: `bytes=${range.start}-${range.end}` } : {},
      });
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      if (!response.ok || !response.body)
        throw await failed(response, "read a file");
      return response.body;
    },
    async remove(keys) {
      await Promise.all(
        keys.map(async (key) => {
          const response = await send(key, { method: "DELETE" });
          await response.body?.cancel();
          if (!response.ok && response.status !== 404)
            throw await failed(response, "delete a file");
        }),
      );
    },
  };
}

/** The bucket's settings missing while S3_BUCKET is set. */
export function missingBucketSettings(env: Environment) {
  if (!env.S3_BUCKET) return [];
  return (
    ["S3_ENDPOINT", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const
  ).filter((name) => !env[name]);
}

/** The bucket when S3_BUCKET is set, otherwise MEDIA_DIR on disk. */
export function storageFromEnv(env: Environment): MediaStorage {
  if (!env.S3_BUCKET) return diskStorage(env.MEDIA_DIR);
  const missing = missingBucketSettings(env);
  if (missing.length)
    throw new Error(
      `S3_BUCKET is set but ${missing.join(", ")} ${missing.length === 1 ? "isn't" : "aren't"}; set them or unset S3_BUCKET to keep uploads on disk`,
    );
  return s3Storage({
    endpoint: env.S3_ENDPOINT ?? "",
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID ?? "",
    secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? "",
    region: env.S3_REGION,
    urlStyle: env.S3_URL_STYLE,
  });
}

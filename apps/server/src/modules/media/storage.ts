import { createReadStream } from "node:fs";
import { mkdir, readdir, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import type { MediaStorageStatus } from "@repo/contracts";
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
  /** Whether the file is there (PRD 89: publishing checks before it relies on one). */
  head(key: string): Promise<boolean>;
  remove(keys: string[]): Promise<void>;
  /** Every file in one asset's folder (`logos/<asset>/`), all revisions. */
  list(folder: string): Promise<string[]>;
  /**
   * Every library file (at the root, not under forms/, logos/ or design/),
   * with when it was written, for the sweep of replaced revisions.
   */
  listLibrary(): Promise<StoredFile[]>;
};

export type StoredFile = { key: string; modified: Date };

// Library files at the root, form uploads under forms/, organisation logos
// (PRD 90) under logos/, Explore's design task images (PRD 109) under
// design/ and support chat's files (PRD 140) under support/. Only library
// files are ever public.
const keyPattern =
  /^(?:forms\/|logos\/|design\/|support\/)?[0-9a-f]{32}\/[0-9a-f]{8}\/(?:original\.[a-z0-9]{2,5}|\d{1,4}\.webp)$/;
const libraryKeyPattern =
  /^[0-9a-f]{32}\/[0-9a-f]{8}\/(?:original\.[a-z0-9]{2,5}|\d{1,4}\.webp)$/;
const byKey = (a: StoredFile, b: StoredFile) =>
  a.key < b.key ? -1 : a.key > b.key ? 1 : 0;

const folderPattern = /^(?:forms\/|logos\/|design\/|support\/)?[0-9a-f]{32}\/$/;

export class MediaKeyError extends Error {}
export function checkKey(key: string) {
  if (!keyPattern.test(key))
    throw new MediaKeyError(`Not a media storage key: ${key.slice(0, 80)}`);
  return key;
}
function checkFolder(folder: string) {
  if (!folderPattern.test(folder))
    throw new MediaKeyError(`Not an asset folder: ${folder.slice(0, 80)}`);
  return folder;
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
    async head(key) {
      const found = await stat(pathOf(key)).catch(() => null);
      return Boolean(found?.isFile());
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
    async list(folder) {
      const dir = join(root, checkFolder(folder));
      const keys: string[] = [];
      const revisions = await readdir(dir, { withFileTypes: true }).catch(
        () => [],
      );
      for (const revision of revisions) {
        if (!revision.isDirectory()) continue;
        const names = await readdir(join(dir, revision.name)).catch(() => []);
        for (const name of names) {
          const key = `${folder}${revision.name}/${name}`;
          if (keyPattern.test(key)) keys.push(key);
        }
      }
      return keys.sort();
    },
    async listLibrary() {
      const files: StoredFile[] = [];
      const dirs = async (path: string) =>
        (await readdir(path, { withFileTypes: true }).catch(() => []))
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name);
      for (const id of await dirs(root)) {
        if (!/^[0-9a-f]{32}$/.test(id)) continue;
        for (const revision of await dirs(join(root, id))) {
          const names = await readdir(join(root, id, revision)).catch(() => []);
          for (const name of names) {
            const key = `${id}/${revision}/${name}`;
            if (!libraryKeyPattern.test(key)) continue;
            const found = await stat(join(root, key)).catch(() => null);
            if (found?.isFile()) files.push({ key, modified: found.mtime });
          }
        }
      }
      return files.sort(byKey);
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
  const base =
    settings.urlStyle === "path"
      ? `${endpoint.origin}/${encodeURIComponent(settings.bucket)}`
      : `${endpoint.protocol}//${settings.bucket}.${endpoint.host}`;
  const urlOf = (key: string) => `${base}/${checkKey(key)}`;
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
  /** ListObjectsV2, a page at a time: each object's key and LastModified. */
  const listObjects = async (prefix: string) => {
    const objects: { key: string; modified: string }[] = [];
    let token: string | undefined;
    do {
      const url = new URL(`${base}/`);
      url.searchParams.set("list-type", "2");
      if (prefix) url.searchParams.set("prefix", prefix);
      if (token) url.searchParams.set("continuation-token", token);
      const response = await fetchImpl(
        await client.sign(url.toString(), { method: "GET" }),
      );
      if (!response.ok) throw await failed(response, "list files");
      const xml = await response.text();
      for (const [, entry = ""] of xml.matchAll(
        /<Contents>([\s\S]*?)<\/Contents>/g,
      )) {
        const key = /<Key>([^<]+)<\/Key>/.exec(entry)?.[1];
        const modified = /<LastModified>([^<]+)<\/LastModified>/.exec(entry);
        if (key) objects.push({ key, modified: modified?.[1] ?? "" });
      }
      token = /<IsTruncated>true<\/IsTruncated>/.test(xml)
        ? /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(
            xml,
          )?.[1]
        : undefined;
    } while (token);
    return objects;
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
    async head(key) {
      const response = await send(key, { method: "HEAD" });
      await response.body?.cancel();
      if (response.status === 404) return false;
      if (!response.ok) throw await failed(response, "check a file");
      return true;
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
    async list(folder) {
      const objects = await listObjects(checkFolder(folder));
      return objects
        .map(({ key }) => key)
        .filter((key) => keyPattern.test(key))
        .sort();
    },
    // The whole bucket, since library keys share no prefix; the other
    // folders' keys are left out. An object without a readable date is
    // left out too, so the sweep never takes it for an old one.
    async listLibrary() {
      const files: StoredFile[] = [];
      for (const { key, modified } of await listObjects("")) {
        const date = new Date(modified);
        if (libraryKeyPattern.test(key) && !Number.isNaN(date.getTime()))
          files.push({ key, modified: date });
      }
      return files.sort(byKey);
    },
  };
}

type StorageEnv = Pick<
  Environment,
  | "NODE_ENV"
  | "MEDIA_DIR"
  | "S3_BUCKET"
  | "S3_ENDPOINT"
  | "S3_ACCESS_KEY_ID"
  | "S3_SECRET_ACCESS_KEY"
>;

/** The bucket's settings missing while S3_BUCKET is set. */
export function missingBucketSettings(env: StorageEnv) {
  if (!env.S3_BUCKET) return [];
  return (
    ["S3_ENDPOINT", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const
  ).filter((name) => !env[name]);
}

/** Where uploads are kept on disk when MEDIA_DIR isn't set. */
export const defaultMediaDir = ".data/media";

/**
 * Whether uploads can be kept. A bucket needs its endpoint and keys; disk is
 * fine in development and tests, but in production only once MEDIA_DIR is
 * set, as a deploy's own disk is usually replaced by the next deploy. While
 * it isn't ready, uploads are refused and the rest of the site carries on.
 */
export function mediaStorageStatus(env: StorageEnv): MediaStorageStatus {
  if (env.S3_BUCKET) {
    const missing = missingBucketSettings(env);
    if (!missing.length) return { ready: true, kind: "s3", problem: null };
    const one = missing.length === 1;
    return {
      ready: false,
      kind: "s3",
      problem: `S3_BUCKET is set but ${missing.join(", ")} ${one ? "isn't" : "aren't"}: set ${one ? "it" : "them"} on the server, or unset S3_BUCKET.`,
    };
  }
  if (env.NODE_ENV === "production" && !env.MEDIA_DIR)
    return {
      ready: false,
      kind: "disk",
      problem:
        "Set S3_BUCKET, S3_ENDPOINT, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY on the server for a bucket (a Railway Bucket, S3 or R2), or MEDIA_DIR for a folder on a persistent volume.",
    };
  return { ready: true, kind: "disk", problem: null };
}

/**
 * The bucket when S3_BUCKET is set with its endpoint and keys, otherwise the
 * folder on disk (MEDIA_DIR, else .data/media), with whether uploads can be
 * kept there.
 */
export function storageFromEnv(env: Environment): {
  storage: MediaStorage;
  status: MediaStorageStatus;
} {
  const status = mediaStorageStatus(env);
  if (status.kind === "disk" || !status.ready)
    return { storage: diskStorage(env.MEDIA_DIR ?? defaultMediaDir), status };
  const storage = s3Storage({
    endpoint: env.S3_ENDPOINT ?? "",
    bucket: env.S3_BUCKET ?? "",
    accessKeyId: env.S3_ACCESS_KEY_ID ?? "",
    secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? "",
    region: env.S3_REGION,
    urlStyle: env.S3_FORCE_PATH_STYLE === "true" ? "path" : env.S3_URL_STYLE,
  });
  return { storage, status };
}

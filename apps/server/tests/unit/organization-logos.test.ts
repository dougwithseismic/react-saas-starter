import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  diskStorage,
  MediaKeyError,
  s3Storage,
} from "../../src/modules/media/storage.js";
import { logoAsset, ownLogoKey } from "../../src/modules/organizations/logo.js";

const secret = "test-secret-with-at-least-thirty-two-characters";
const text = (value: string) => new TextEncoder().encode(value);

test("each organisation's logos sit in a folder only it can name (PRD 90)", () => {
  const acme = logoAsset(secret, "org_acme");
  const rival = logoAsset(secret, "org_rival");
  assert.match(acme, /^[0-9a-f]{32}$/);
  assert.notEqual(acme, rival);
  // The same organisation, the same folder; another secret, another one.
  assert.equal(logoAsset(secret, "org_acme"), acme);
  assert.notEqual(logoAsset(`${secret}-other`, "org_acme"), acme);

  const url = `/api/organization-logos/${acme}/0a1b2c3d.webp`;
  assert.equal(
    ownLogoKey(secret, "org_acme", url),
    `logos/${acme}/0a1b2c3d/256.webp`,
  );
  // Acme's address is nothing to the rival, and other addresses nothing to anyone.
  assert.equal(ownLogoKey(secret, "org_rival", url), null);
  for (const other of [
    null,
    undefined,
    "",
    "https://tracker.example.net/pixel.gif",
    `/api/organization-logos/${acme}/0a1b2c3d.png`,
    `/api/organization-logos/${acme}/../x/0a1b2c3d.webp`,
  ])
    assert.equal(ownLogoKey(secret, "org_acme", other), null);
});

test("storage lists one asset folder's files, on disk and in a bucket", async () => {
  const asset = logoAsset(secret, "org_acme");
  const folder = `logos/${asset}/`;
  const dir = await mkdtemp(join(tmpdir(), "logo-list-"));
  try {
    const disk = diskStorage(dir);
    assert.deepEqual(await disk.list(folder), []);
    await disk.put(`${folder}0000000a/256.webp`, text("a"), "image/webp");
    await disk.put(`${folder}0000000b/256.webp`, text("b"), "image/webp");
    await disk.put(
      `logos/${logoAsset(secret, "org_rival")}/0000000c/256.webp`,
      text("c"),
      "image/webp",
    );
    assert.deepEqual(await disk.list(folder), [
      `${folder}0000000a/256.webp`,
      `${folder}0000000b/256.webp`,
    ]);
    await assert.rejects(disk.list("logos/../"), MediaKeyError);
    await assert.rejects(disk.list(`logos/${asset}`), MediaKeyError);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  // ListObjectsV2, following the continuation token.
  const requests: Request[] = [];
  const pages = [
    `<ListBucketResult><Contents><Key>${folder}0000000a/256.webp</Key></Contents><IsTruncated>true</IsTruncated><NextContinuationToken>next-page</NextContinuationToken></ListBucketResult>`,
    `<ListBucketResult><Contents><Key>${folder}0000000b/256.webp</Key></Contents><Contents><Key>${folder}not-a-key.txt</Key></Contents><IsTruncated>false</IsTruncated></ListBucketResult>`,
  ];
  const bucket = s3Storage(
    {
      endpoint: "https://storage.example.test",
      bucket: "site-media",
      accessKeyId: "AKIDEXAMPLE",
      secretAccessKey: "secret-example-key",
      region: "auto",
      urlStyle: "virtual",
    },
    async (request) => {
      requests.push(request);
      return new Response(pages[requests.length - 1], { status: 200 });
    },
  );
  assert.deepEqual(await bucket.list(folder), [
    `${folder}0000000a/256.webp`,
    `${folder}0000000b/256.webp`,
  ]);
  const [first, second] = requests.map((request) => new URL(request.url));
  assert.equal(first?.host, "site-media.storage.example.test");
  assert.equal(first?.searchParams.get("list-type"), "2");
  assert.equal(first?.searchParams.get("prefix"), folder);
  assert.equal(second?.searchParams.get("continuation-token"), "next-page");
  assert.match(
    requests[0]?.headers.get("authorization") ?? "",
    /^AWS4-HMAC-SHA256 /,
  );
});

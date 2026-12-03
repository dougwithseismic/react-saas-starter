import assert from "node:assert/strict";
import { mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { HTTPException } from "hono/http-exception";
import {
  blankMp4Metadata,
  stripSvgMetadata,
} from "../../src/modules/media/metadata.js";
import { prepareMediaFile } from "../../src/modules/media/service.js";
import { diskStorage, s3Storage } from "../../src/modules/media/storage.js";

// PRD 75's polish: metadata taken off files served as uploaded, and the
// listing the sweep of replaced revisions reads. No database, no network.

const encode = (source: string) => new TextEncoder().encode(source);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

test("an SVG loses its comments and <metadata>, and is checked as it's kept", async () => {
  const inkscape = encode(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      "<!-- Created with Inkscape (http://www.inkscape.org/) by /Users/someone/Desktop -->",
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40">',
      "<metadata><rdf:RDF><cc:Work><dc:creator>Someone</dc:creator></cc:Work></rdf:RDF></metadata>",
      '<style><![CDATA[ .a { fill: "<!-- kept -->" } ]]></style>',
      '<rect class="a" width="120" height="40" fill="#123"/>',
      "</svg>",
    ].join("\n"),
  );
  const prepared = await prepareMediaFile(inkscape);
  const kept = decode(prepared.bytes);
  assert.doesNotMatch(kept, /Inkscape|Someone|rdf:RDF|<metadata/);
  assert.match(kept, /<!-- kept -->/, "CDATA is left as it is");
  assert.match(kept, /<rect class="a"/);
  assert.match(kept, /^<\?xml version="1\.0"/);
  assert.equal(prepared.image?.width, 120);

  // Nested, self-closing and with a ">" in a value.
  assert.equal(
    decode(
      stripSvgMetadata(
        encode(
          '<svg><metadata title="a > b"><metadata/><x>1</x></metadata><metadata /><g/></svg>',
        ),
      ),
    ),
    "<svg><g/></svg>",
  );
  // Nothing to take out: the same bytes back.
  const plain = encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
  assert.equal(stripSvgMetadata(plain), plain);
  // Any ASCII-compatible encoding comes back byte for byte.
  const latin1 = Uint8Array.from([
    ...encode("<svg><!-- x --><text>caf"),
    0xe9,
    ...encode("</text></svg>"),
  ]);
  assert.deepEqual(
    [...stripSvgMetadata(latin1)],
    [...encode("<svg><text>caf"), 0xe9, ...encode("</text></svg>")],
  );

  // Taking a comment out can't sneak a script past the check.
  await assert.rejects(
    prepareMediaFile(
      encode(
        '<svg xmlns="http://www.w3.org/2000/svg"><scr<!-- -->ipt>alert(1)</script></svg>',
      ),
    ),
    (error: unknown) => {
      assert.ok(error instanceof HTTPException);
      assert.equal(error.status, 415);
      assert.match(error.message, /script/);
      return true;
    },
  );
  // An unclosed comment is left for the browser to refuse.
  assert.equal(
    decode(stripSvgMetadata(encode("<svg><g/><!-- open"))),
    "<svg><g/><!-- open",
  );
});

/** An MP4 box: size, type and payload. */
function box(type: string, ...payload: Uint8Array[]) {
  const size = 8 + payload.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, size);
  out.set(Buffer.from(type, "latin1"), 4);
  let at = 8;
  for (const part of payload) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
const join8 = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};
const xmp = Uint8Array.from(
  Buffer.from("be7acfcb97a942e89c71999491e3afac", "hex"),
);

test("an MP4's tags are blanked in place: same size, nothing moved", async () => {
  const ftyp = box("ftyp", encode("isom\0\0\x02\0isomiso2avc1mp41"));
  const mvhd = box("mvhd", encode("movie header"));
  const location = box("udta", box("\xa9xyz", encode("+52.3700+004.8900/")));
  const trackTags = box(
    "meta",
    encode("\0\0\0\0"),
    box("ilst", encode("Pixel 9")),
  );
  const trak = box("trak", box("tkhd", encode("track")), trackTags);
  const moov = box("moov", mvhd, location, trak);
  const packet = box("uuid", xmp, encode("<x:xmpmeta>Someone</x:xmpmeta>"));
  const other = box("uuid", new Uint8Array(16), encode("not xmp"));
  const mdat = box("mdat", encode("frames"));
  const file = join8(ftyp, moov, packet, other, mdat);
  const before = file.length;

  const prepared = await prepareMediaFile(file);
  assert.equal(prepared.mime, "video/mp4");
  assert.equal(prepared.bytes, file, "blanked in the buffer given");
  assert.equal(file.length, before);
  const text = Buffer.from(file).toString("latin1");
  assert.doesNotMatch(text, /52\.37|Pixel 9|Someone|udta|meta|\xa9xyz/);
  assert.match(text, /movie header/);
  assert.match(text, /tkhd/);
  assert.match(text, /not xmp/, "other uuid boxes stay");
  assert.match(text, /mdatframes$/);
  // Each blanked box is a free box of the same size, full of zeros.
  const at = ftyp.length + 8 + mvhd.length;
  const view = new DataView(file.buffer);
  assert.equal(view.getUint32(at), location.length);
  assert.equal(text.slice(at + 4, at + 8), "free");
  assert.ok(file.subarray(at + 8, at + location.length).every((b) => b === 0));

  // A file with no tags is left alone; a box that doesn't add up stops
  // the walk without changing anything.
  assert.equal(blankMp4Metadata(join8(ftyp, mdat)), 0);
  const broken = join8(ftyp, box("moov", mvhd), location);
  new DataView(broken.buffer).setUint32(ftyp.length, 9999);
  const copy = broken.slice();
  assert.equal(blankMp4Metadata(broken), 0);
  assert.deepEqual(broken, copy);
  // A 64-bit size reads too.
  const large = new Uint8Array(16 + 8);
  new DataView(large.buffer).setUint32(0, 1);
  large.set(encode("udta"), 4);
  new DataView(large.buffer).setBigUint64(8, 24n);
  large.set(encode("tagsdata"), 16);
  assert.equal(blankMp4Metadata(large), 1);
  assert.equal(Buffer.from(large.subarray(4, 8)).toString(), "free");
  assert.ok(large.subarray(16).every((b) => b === 0));
});

test("the library's files are listed with when they were written, other folders left out", async () => {
  const dir = await mkdtemp(join(tmpdir(), "media-list-"));
  try {
    const disk = diskStorage(dir);
    const id = "0123456789abcdef0123456789abcdef";
    const files = [
      `${id}/a1b2c3d4/original.jpg`,
      `${id}/a1b2c3d4/320.webp`,
      `${id}/0000beef/original.png`,
      `forms/${id}/a1b2c3d4/original.pdf`,
      `logos/${id}/a1b2c3d4/256.webp`,
    ];
    for (const key of files) await disk.put(key, encode("x"), "image/jpeg");
    const when = new Date("2026-11-01T10:00:00Z");
    await utimes(join(dir, files[0] as string), when, when);
    const listed = await disk.listLibrary();
    assert.deepEqual(
      listed.map((file) => file.key),
      [
        `${id}/0000beef/original.png`,
        `${id}/a1b2c3d4/320.webp`,
        `${id}/a1b2c3d4/original.jpg`,
      ],
    );
    assert.equal(listed.at(-1)?.modified.toISOString(), when.toISOString());
    // An empty or missing folder lists nothing.
    assert.deepEqual(await diskStorage(join(dir, "none")).listLibrary(), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  // The bucket: every page, library keys only, each with its date.
  const requests: Request[] = [];
  const id = "fedcba9876543210fedcba9876543210";
  const pages = [
    `<ListBucketResult><Contents><Key>${id}/a1b2c3d4/original.jpg</Key><LastModified>2026-11-01T10:00:00.000Z</LastModified></Contents><Contents><Key>forms/${id}/a1b2c3d4/original.pdf</Key><LastModified>2026-11-01T10:00:00.000Z</LastModified></Contents><IsTruncated>true</IsTruncated><NextContinuationToken>page-2</NextContinuationToken></ListBucketResult>`,
    `<ListBucketResult><Contents><Key>${id}/a1b2c3d4/640.webp</Key><LastModified>2026-11-02T10:00:00.000Z</LastModified></Contents><Contents><Key>${id}/a1b2c3d4/960.webp</Key></Contents><Contents><Key>notes.txt</Key><LastModified>2026-11-02T10:00:00.000Z</LastModified></Contents><IsTruncated>false</IsTruncated></ListBucketResult>`,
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
      return new Response(pages[requests.length - 1] ?? "", { status: 200 });
    },
  );
  const listed = await bucket.listLibrary();
  assert.deepEqual(listed, [
    {
      key: `${id}/a1b2c3d4/640.webp`,
      modified: new Date("2026-11-02T10:00:00.000Z"),
    },
    {
      key: `${id}/a1b2c3d4/original.jpg`,
      modified: new Date("2026-11-01T10:00:00.000Z"),
    },
  ]);
  const [first, second] = requests.map((request) => new URL(request.url));
  assert.equal(first?.searchParams.get("list-type"), "2");
  assert.equal(first?.searchParams.has("prefix"), false);
  assert.equal(second?.searchParams.get("continuation-token"), "page-2");
});

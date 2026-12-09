import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { strFromU8, unzipSync } from "fflate";
import {
  segment,
  uniqueNames,
} from "../../src/modules/data-export/collect-site.js";
import {
  cellOf,
  ZipTooBig,
  zipWriter,
} from "../../src/modules/data-export/zip.js";

/*
 * The site's zip (PRD 134, part B) is written a file at a time, each piece
 * compressed as it's written, so a big table is never held as text.
 */

const at = new Date("2026-12-09T10:00:00Z");
const read = (zip: Buffer) =>
  Object.fromEntries(
    Object.entries(unzipSync(new Uint8Array(zip))).map(([name, bytes]) => [
      name,
      strFromU8(bytes),
    ]),
  );

test("zipWriter: files come out whole, in the order they're opened", () => {
  const zip = zipWriter(at);
  zip.add("README.txt", "Read me first\n");
  // Two written at once, as a table's JSON and CSV are: a piece at a time.
  const json = zip.open("json/posts.json");
  const csv = zip.open("csv/posts.csv");
  json.write("[\n");
  csv.write("id,title\r\n");
  for (let page = 0; page < 3; page += 1) {
    json.write(`${page ? ",\n" : ""}  {"id":"p${page}"}`);
    csv.write(`p${page},Post ${page}\r\n`);
  }
  json.write("\n]\n");
  json.close();
  csv.close();
  // An empty piece is no piece.
  const empty = zip.open("empty.txt");
  empty.write("");
  empty.close();
  const files = read(zip.finish());
  assert.deepEqual(Object.keys(files), [
    "README.txt",
    "json/posts.json",
    "csv/posts.csv",
    "empty.txt",
  ]);
  assert.equal(files["README.txt"], "Read me first\n");
  assert.deepEqual(
    JSON.parse(files["json/posts.json"] ?? "").map(
      (row: { id: string }) => row.id,
    ),
    ["p0", "p1", "p2"],
  );
  assert.equal(
    files["csv/posts.csv"],
    "id,title\r\np0,Post 0\r\np1,Post 1\r\np2,Post 2\r\n",
  );
  assert.equal(files["empty.txt"], "");
});

test("zipWriter: a file left open is a mistake, not a short zip", () => {
  const zip = zipWriter(at);
  zip.open("half.txt").write("Half");
  assert.throws(() => zip.finish(), /left open/);
});

test("zipWriter: a big file is held compressed", () => {
  const zip = zipWriter(at);
  const file = zip.open("big.csv");
  const line = "sz_row,The same words again and again\r\n";
  for (let row = 0; row < 20_000; row += 1) file.write(line);
  file.close();
  const bytes = zip.finish();
  assert.ok(bytes.length < (line.length * 20_000) / 20);
  assert.equal(read(bytes)["big.csv"]?.length, line.length * 20_000);
});

test("zipWriter: past its limit it gives up rather than grow", () => {
  const zip = zipWriter(at, { limit: 64 * 1024 });
  const file = zip.open("noise.txt");
  // Text that hardly compresses, so the zip grows with it.
  const noise = () => randomBytes(4096).toString("base64");
  let pieces = 0;
  assert.throws(() => {
    for (; pieces < 64; pieces += 1) file.write(noise());
    file.close();
    zip.finish();
  }, ZipTooBig);
  // It stopped soon after the limit, not at the end.
  assert.ok(pieces < 64);
  // Under it, the same writer is fine.
  const small = zipWriter(at, { limit: 64 * 1024 });
  small.add("a.txt", noise());
  assert.ok(small.finish().length < 64 * 1024);
});

test("lesson files: slugs that fold into one name still get a file each", () => {
  // Two courses or lessons whose slugs differ only in what a file name
  // can't hold would otherwise overwrite each other in the zip.
  assert.equal(segment("Intro_1"), "intro-1");
  assert.equal(segment("intro-1"), "intro-1");
  assert.equal(segment("日本語"), "untitled");
  const name = uniqueNames();
  const names = [
    "Intro_1",
    "intro-1",
    "INTRO 1",
    "日本語",
    "한국어",
    "intro-1-2",
  ].map((slug) => name(segment(slug)));
  assert.deepEqual(names, [
    "intro-1",
    "intro-1-2",
    "intro-1-3",
    "untitled",
    "untitled-2",
    // Its own name was taken by the second: it gets the next one free.
    "intro-1-2-2",
  ]);
  assert.equal(new Set(names).size, names.length);
});

test("cellOf: a value as a CSV cell holds it", () => {
  assert.equal(cellOf(null), null);
  assert.equal(cellOf(undefined), null);
  assert.equal(cellOf(1200), 1200);
  assert.equal(cellOf(true), "true");
  assert.equal(cellOf("=SUM(A1)"), "=SUM(A1)");
  assert.equal(cellOf({ a: [1] }), '{"a":[1]}');
  assert.equal(
    cellOf(new Date("2026-12-09T10:00:00Z")),
    "2026-12-09T10:00:00.000Z",
  );
});

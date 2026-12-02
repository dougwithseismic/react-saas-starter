import assert from "node:assert/strict";
import test from "node:test";
import { certificateLimits, type PublicCertificate } from "@repo/contracts";
import {
  createCertificateFiles,
  nameSize,
} from "../../src/modules/courses/certificates.js";
import { finishedEvery } from "../../src/modules/courses/service.js";

/*
 * Certificates (PRD 99, part B2), without a database: who has finished
 * every lesson published now, how a long name fits, and that a file's ETag
 * is known before it's drawn.
 */

const at = (day: number) => new Date(Date.UTC(2026, 10, day));

test("finishing means a first completion of every lesson published now", () => {
  const rows = [
    { lessonId: "one", firstCompletedAt: at(1) },
    { lessonId: "two", firstCompletedAt: at(3) },
    // Opened, never completed.
    { lessonId: "three", firstCompletedAt: null },
    // A lesson that isn't published any more doesn't count.
    { lessonId: "gone", firstCompletedAt: at(9) },
  ];
  assert.deepEqual(finishedEvery(["one", "two"], rows), at(3));
  assert.equal(finishedEvery(["one", "two", "three"], rows), null);
  // A lesson published since they finished keeps it back until it's done.
  assert.equal(finishedEvery(["one", "two", "four"], rows), null);
  assert.deepEqual(
    finishedEvery(
      ["one", "two", "four"],
      [...rows, { lessonId: "four", firstCompletedAt: at(5) }],
    ),
    at(5),
  );
  // Nothing published: nothing to finish.
  assert.equal(finishedEvery([], rows), null);
});

test("the longer the name, the smaller it's set, down to the longest allowed", () => {
  assert.equal(nameSize("Ada Lovelace"), 88);
  assert.equal(nameSize("A".repeat(30)), 72);
  assert.equal(nameSize("A".repeat(50)), 56);
  assert.equal(nameSize("A".repeat(80)), 46);
  assert.equal(nameSize("A".repeat(certificateLimits.name)), 40);
});

const certificate: PublicCertificate = {
  id: "Zk3v9QpLmN2xR7tYb4WcAe",
  name: "Ada Lovelace",
  course: { title: "Growth for challengers", path: "/courses/growth" },
  teachers: ["Sam Rivera"],
  lessons: 3,
  minutes: 30,
  completedAt: at(3).toISOString(),
  issuedAt: at(4).toISOString(),
  site: { name: "Northwind", url: "https://northwind.example" },
};

test("a certificate's ETag comes before drawing, and each file is drawn once", async () => {
  const drawn: string[] = [];
  const files = createCertificateFiles({
    png: async (one) => {
      drawn.push(`png ${one.name}`);
      return Buffer.from("png");
    },
    pdf: async (one) => {
      drawn.push(`pdf ${one.name}`);
      return Buffer.from("pdf");
    },
  });
  // Asking for the ETag draws nothing, so a 304 costs nothing.
  const cold = files.png(certificate);
  assert.match(cold.etag, /^"[A-Za-z0-9_-]{16}"$/);
  assert.equal(cold.cached, false);
  assert.deepEqual(drawn, []);
  assert.equal((await cold.file()).toString(), "png");
  assert.deepEqual(drawn, ["png Ada Lovelace"]);
  // Drawn once: the same certificate is answered from memory.
  const warm = files.png(certificate);
  assert.equal(warm.etag, cold.etag);
  assert.equal(warm.cached, true);
  await warm.file();
  assert.deepEqual(drawn, ["png Ada Lovelace"]);
  // The PDF, and a renamed certificate, are other files.
  const pdf = files.pdf(certificate);
  assert.notEqual(pdf.etag, cold.etag);
  assert.equal(pdf.cached, false);
  const renamed = files.png({ ...certificate, name: "Ada King" });
  assert.notEqual(renamed.etag, cold.etag);
  assert.equal(renamed.cached, false);
  assert.deepEqual(drawn, ["png Ada Lovelace"]);
});

test("a drawing that fails isn't kept, so the next ask tries again", async () => {
  let tries = 0;
  const files = createCertificateFiles({
    png: async () => {
      tries += 1;
      if (tries === 1) throw new Error("no fonts");
      return Buffer.from("png");
    },
  });
  await assert.rejects(files.png(certificate).file(), /no fonts/);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(files.png(certificate).cached, false);
  assert.equal((await files.png(certificate).file()).toString(), "png");
  assert.equal(tries, 2);
});

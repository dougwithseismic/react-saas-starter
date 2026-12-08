import assert from "node:assert/strict";
import test from "node:test";
import { supportFileLimits } from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { readCapped } from "../../src/modules/forms/files.js";
import { createUploadLimits } from "../../src/modules/support/upload-limits.js";

/*
 * The limits on customers' uploads to support chat (PRD 140, part B2):
 * by customer and by address, at once, in ten minutes and in bytes a day,
 * and an upload that stalls or drags on is dropped.
 */

const megabyte = 1024 * 1024;

function clock() {
  let at = Date.parse("2026-12-08T10:00:00Z");
  return {
    now: () => at,
    pass: (ms: number) => {
      at += ms;
    },
  };
}

test("a customer uploads two files at once; the next waits for one to finish", () => {
  const limits = createUploadLimits();
  const first = limits.start("visitor-a", "198.18.0.1", 1000);
  const second = limits.start("visitor-a", "198.18.0.1", 1000);
  assert.ok(first.ok && second.ok);
  const third = limits.start("visitor-a", "198.18.0.1", 1000);
  assert.equal(third.ok, false);
  assert.match(third.ok ? "" : third.message, /still uploading/);
  first.finish(1000);
  // Finishing twice doesn't free another place.
  first.finish(1000);
  assert.ok(limits.start("visitor-a", "198.18.0.1", 1000).ok);
  assert.equal(limits.start("visitor-a", "198.18.0.1", 1000).ok, false);
});

test("fresh cookies from one address don't buy more uploads at once", () => {
  const limits = createUploadLimits();
  const most = supportFileLimits.fromAddress.atOnce;
  for (let n = 0; n < most; n++)
    assert.ok(limits.start(`visitor-${n}`, "198.18.0.2", 1000).ok);
  assert.equal(limits.start("visitor-new", "198.18.0.2", 1000).ok, false);
  // Another address isn't held up.
  assert.ok(limits.start("visitor-new", "198.18.0.3", 1000).ok);
});

test("an address uploads a set number of files in ten minutes, whatever cookies it sends", () => {
  const time = clock();
  const limits = createUploadLimits({ now: time.now });
  const most = supportFileLimits.fromAddress.perTenMinutes;
  for (let n = 0; n < most; n++) {
    const started = limits.start(`visitor-${n}`, "198.18.0.4", 1000);
    assert.ok(started.ok, `upload ${n}`);
    started.finish(1000);
  }
  const over = limits.start("visitor-new", "198.18.0.4", 1000);
  assert.equal(over.ok, false);
  assert.ok(!over.ok && over.retryAfter > 0 && over.retryAfter <= 600);
  time.pass(10 * 60_000);
  assert.ok(limits.start("visitor-new", "198.18.0.4", 1000).ok);
});

test("a customer uploads a set number of files in ten minutes", () => {
  const limits = createUploadLimits();
  for (let n = 0; n < supportFileLimits.perTenMinutes; n++)
    (
      limits.start("user-1", "198.18.0.5", 1000) as { finish(n: number): void }
    ).finish(1000);
  const over = limits.start("user-1", "198.18.0.5", 1000);
  assert.equal(over.ok, false);
  assert.match(over.ok ? "" : over.message, /a lot of files at once/);
});

test("an address keeps a set number of bytes a day", () => {
  const time = clock();
  const limits = createUploadLimits({ now: time.now });
  const cap = supportFileLimits.fromAddress.bytesPerDay;
  const files = cap / (10 * megabyte);
  for (let n = 0; n < files; n++) {
    time.pass(10 * 60_000);
    const started = limits.start(`visitor-${n}`, "198.18.0.6", 10 * megabyte);
    assert.ok(started.ok, `upload ${n}`);
    started.finish(10 * megabyte);
  }
  time.pass(10 * 60_000);
  const over = limits.start("visitor-new", "198.18.0.6", 1);
  assert.equal(over.ok, false);
  assert.match(over.ok ? "" : over.message, /for one day/);
  assert.ok(!over.ok && over.retryAfter > 3600);
  // A failed upload keeps nothing; an unsaid size counts as the largest.
  const other = limits.start("visitor-x", "198.18.0.7", 0);
  assert.ok(other.ok);
  other.finish(0);
  time.pass(86_400_000);
  assert.ok(limits.start("visitor-new", "198.18.0.6", 10 * megabyte).ok);
});

const slowBody = (chunks: number, every: number) => {
  let sent = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      timer = setInterval(() => {
        if (sent++ < chunks) controller.enqueue(new Uint8Array(10));
      }, every);
    },
    cancel() {
      clearInterval(timer);
    },
  });
  return {
    request: new Request("http://localhost/upload", {
      method: "POST",
      body,
      duplex: "half",
    } as RequestInit),
    stop: () => clearInterval(timer),
  };
};

test("an upload that stops sending is dropped", async () => {
  const { request, stop } = slowBody(1, 5);
  try {
    await assert.rejects(
      readCapped(request, 1000, "Too large", { stallMs: 50, totalMs: 5000 }),
      (error) => error instanceof HTTPException && error.status === 408,
    );
  } finally {
    stop();
  }
});

test("an upload still sending after the time allowed is dropped", async () => {
  const { request, stop } = slowBody(10_000, 5);
  try {
    await assert.rejects(
      readCapped(request, 1_000_000, "Too large", {
        stallMs: 1000,
        totalMs: 80,
      }),
      (error) => error instanceof HTTPException && error.status === 408,
    );
  } finally {
    stop();
  }
});

test("an upload that keeps sending within the time allowed is read", async () => {
  const body = new Uint8Array(64);
  const read = await readCapped(
    new Request("http://localhost/upload", { method: "POST", body }),
    1000,
    "Too large",
    { stallMs: 1000, totalMs: 1000 },
  );
  assert.equal(read.length, 64);
});

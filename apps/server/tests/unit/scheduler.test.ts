import assert from "node:assert/strict";
import test from "node:test";
import { createTaskScheduler } from "../../src/lib/scheduler.js";

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

test("scheduler runs tasks on interval, skips overlapping runs, and stops cleanly", async () => {
  const warnings: Array<{ meta: unknown; msg: string }> = [];
  const scheduler = createTaskScheduler({
    warn(meta: unknown, msg?: string) {
      warnings.push({ meta, msg: msg ?? "" });
    },
  } as Parameters<typeof createTaskScheduler>[0]);

  let inFlight = 0;
  let maxConcurrent = 0;
  let started = 0;
  let completed = 0;
  const firstStarted = deferred();
  const releaseFirst = deferred();
  const secondCompleted = deferred();

  const handle = scheduler.every(
    "slow-job",
    10,
    async () => {
      started += 1;
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      if (started === 1) {
        firstStarted.resolve();
        await releaseFirst.promise;
      }
      inFlight -= 1;
      completed += 1;
      if (completed === 2) secondCompleted.resolve();
    },
    { immediate: true },
  );

  assert.equal(handle.active, true);
  assert.equal(scheduler.size(), 1);
  assert.deepEqual(scheduler.names(), ["slow-job"]);

  await firstStarted.promise;
  // Let several 10ms intervals fire while the first run is still in flight.
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(started, 1, "overlap: 'skip' prevents overlapping runs");

  releaseFirst.resolve();
  await secondCompleted.promise;
  scheduler.stopAll();

  assert.equal(handle.active, false);
  assert.equal(scheduler.size(), 0);
  assert.equal(maxConcurrent, 1, "at most one run executes at a time");
  assert.ok(completed >= 2, `expected at least 2 runs, got ${completed}`);
  assert.equal(warnings.length, 0);
});

test("scheduler logs failures without stopping future ticks and respects enabled: false", async () => {
  const warnings: Array<{ meta: Record<string, unknown>; msg: string }> = [];
  const scheduler = createTaskScheduler({
    warn(meta: Record<string, unknown>, msg?: string) {
      warnings.push({ meta, msg: msg ?? "" });
    },
  } as Parameters<typeof createTaskScheduler>[0]);

  const disabled = scheduler.every(
    "disabled-job",
    5,
    () => {
      throw new Error("should never run");
    },
    { enabled: false, immediate: true },
  );
  assert.equal(disabled.active, false);
  assert.equal(scheduler.size(), 0);

  let attempts = 0;
  const recovered = deferred();
  scheduler.every(
    "flaky-job",
    10,
    () => {
      attempts += 1;
      if (attempts === 1) throw new TypeError("transient");
      recovered.resolve();
    },
    { immediate: true, errorMessage: "Flaky job failed" },
  );

  await recovered.promise;
  // Yield one tick so `await run()` finishes and clears `lastError`.
  await new Promise((resolve) => setTimeout(resolve, 10));
  const adminSnapshot = scheduler.snapshot(true);
  const viewerSnapshot = scheduler.snapshot(false);
  scheduler.stopAll();

  assert.ok(attempts >= 2, "ticks continue after a thrown error");
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0]?.meta.task, "flaky-job");
  assert.equal(warnings[0]?.meta.errorName, "TypeError");
  assert.equal(warnings[0]?.msg, "Flaky job failed");
  assert.equal(adminSnapshot.length, 1);
  assert.equal(adminSnapshot[0]?.name, "flaky-job");
  assert.equal(adminSnapshot[0]?.errorCount, 1);
  assert.equal(adminSnapshot[0]?.lastError, null, "cleared after recovery");
  assert.equal(viewerSnapshot[0]?.lastError, null);
});

test("scheduler snapshot hides lastError when includeErrors is false", async () => {
  const scheduler = createTaskScheduler({ warn() {} } as Parameters<
    typeof createTaskScheduler
  >[0]);
  const failed = deferred();
  scheduler.every(
    "always-fails",
    60_000,
    () => {
      failed.resolve();
      throw new Error("secret db detail");
    },
    { immediate: true },
  );
  await failed.promise;
  // Yield one tick so finally block records error telemetry.
  await new Promise((resolve) => setTimeout(resolve, 10));
  const full = scheduler.snapshot(true);
  const masked = scheduler.snapshot(false);
  scheduler.stopAll();

  assert.equal(full[0]?.errorCount, 1);
  assert.match(full[0]?.lastError ?? "", /Error: secret db detail/);
  assert.equal(masked[0]?.lastError, null);
});

test("scheduler rejects duplicate task names and allows stopping one handle", () => {
  const scheduler = createTaskScheduler({ warn() {} } as Parameters<
    typeof createTaskScheduler
  >[0]);

  const first = scheduler.every("dup-task", 60_000, () => {});
  assert.throws(
    () => scheduler.every("dup-task", 60_000, () => {}),
    /already registered/,
  );

  first.stop();
  assert.equal(first.active, false);
  assert.equal(scheduler.size(), 0);

  // Re-registering after stopping succeeds.
  const second = scheduler.every("dup-task", 60_000, () => {});
  assert.equal(second.active, true);
  scheduler.stopAll();
  assert.equal(scheduler.size(), 0);
});

/*
 * Background task scheduler for periodic server work (tickers, sweeps and
 * pruners). Replaces hand-rolled `setInterval` + overlap-flag + `try/catch`
 * + manual `clearInterval` lists in `apps/server/src/index.ts`.
 *
 * Every registered task is automatically `.unref()`ed so it never holds the
 * process open, guarded against overlapping runs by default, wrapped in
 * consistent error logging, tracked for live health inspection via
 * `snapshot()`, and cleared when `stopAll()` runs at shutdown.
 */
import {
  type BackgroundWorker,
  moduleForTaskName,
  type ResolvedPlatformModules,
} from "@repo/contracts";
import type { Logger } from "./logger.js";

export type ScheduledTaskOptions = {
  /**
   * "skip" (default) drops a tick when the previous one is still running;
   * "allow" lets ticks overlap (for idempotent kicks like queue nudges).
   */
  overlap?: "skip" | "allow";
  /** Run once straight away when registered, before the first interval fires. */
  immediate?: boolean;
  /** False leaves the task dormant (for production-only sweeps). */
  enabled?: boolean;
  /** Custom warning text logged when the task throws. */
  errorMessage?: string;
};

export type ScheduledTaskHandle = {
  readonly name: string;
  readonly active: boolean;
  stop(): void;
};

type TaskRecord = {
  name: string;
  intervalMs: number;
  overlap: "skip" | "allow";
  timer: ReturnType<typeof setInterval>;
  running: boolean;
  runCount: number;
  errorCount: number;
  lastRunAt: string | null;
  lastDurationMs: number | null;
  lastError: string | null;
};

export function createTaskScheduler(
  logger: Pick<Logger, "warn">,
  schedulerOptions: { modules?: ResolvedPlatformModules } = {},
) {
  const tasks = new Map<string, TaskRecord>();
  const activeModules = schedulerOptions.modules;

  function every(
    name: string,
    intervalMs: number,
    run: () => unknown | Promise<unknown>,
    options: ScheduledTaskOptions = {},
  ): ScheduledTaskHandle {
    const {
      overlap = "skip",
      immediate = false,
      enabled = true,
      errorMessage = `Background task "${name}" failed; the next run retries`,
    } = options;

    const ownerModule = moduleForTaskName(name);
    const moduleActive =
      !activeModules ||
      ownerModule === null ||
      activeModules.enabled.has(ownerModule);

    if (!enabled || !moduleActive) {
      return {
        name,
        active: false,
        stop() {},
      };
    }

    if (tasks.has(name)) {
      throw new Error(`Background task "${name}" is already registered`);
    }

    const record: TaskRecord = {
      name,
      intervalMs,
      overlap,
      timer: undefined as unknown as ReturnType<typeof setInterval>,
      running: false,
      runCount: 0,
      errorCount: 0,
      lastRunAt: null,
      lastDurationMs: null,
      lastError: null,
    };

    const tick = async () => {
      if (overlap === "skip" && record.running) return;
      record.running = true;
      const startedAt = Date.now();
      try {
        await run();
        record.lastError = null;
      } catch (error) {
        record.errorCount += 1;
        record.lastError =
          error instanceof Error
            ? `${error.name}: ${error.message}`.slice(0, 300)
            : "Error";
        logger.warn(
          {
            task: name,
            errorName: error instanceof Error ? error.name : "Error",
          },
          errorMessage,
        );
      } finally {
        record.runCount += 1;
        record.lastRunAt = new Date().toISOString();
        record.lastDurationMs = Math.max(0, Date.now() - startedAt);
        record.running = false;
      }
    };

    const timer = setInterval(() => void tick(), intervalMs);
    timer.unref();
    record.timer = timer;
    tasks.set(name, record);
    if (immediate) void tick();

    return {
      name,
      get active() {
        return tasks.has(name);
      },
      stop() {
        const active = tasks.get(name);
        if (!active) return;
        clearInterval(active.timer);
        tasks.delete(name);
      },
    };
  }

  function stopAll() {
    for (const record of tasks.values()) clearInterval(record.timer);
    tasks.clear();
  }

  function snapshot(includeErrors = true): BackgroundWorker[] {
    return [...tasks.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((record) => ({
        name: record.name,
        intervalMs: record.intervalMs,
        overlap: record.overlap,
        running: record.running,
        runCount: record.runCount,
        errorCount: record.errorCount,
        lastRunAt: record.lastRunAt,
        lastDurationMs: record.lastDurationMs,
        lastError: includeErrors ? record.lastError : null,
      }));
  }

  return {
    every,
    stopAll,
    snapshot,
    size: () => tasks.size,
    names: () => [...tasks.keys()],
  };
}

export type TaskScheduler = ReturnType<typeof createTaskScheduler>;

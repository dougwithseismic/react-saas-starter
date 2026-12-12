/*
 * The status page (PRD 72). Once a minute one replica claims the minute in
 * `job_runs` and checks each component: the API answers its own /health,
 * the database answers `select 1`, the web service serves its index.html,
 * and email and payments have their settings (Stripe is never called). Each
 * result is a row in `status_checks`; two failures in a row mark the
 * component degraded and one pass brings it back. The minute rows are
 * rolled up into `status_daily` on every run (today and yesterday, so a run
 * just after midnight finishes the day) and pruned after seven days; the
 * daily rows drive the 90-day bars and are kept a year.
 *
 * Incidents are posted by admins (or an agent's draft an admin approves).
 * The public read carries states, dates and the incidents' notes, nothing
 * about who wrote them or why a check failed.
 */
import { randomUUID } from "node:crypto";
import {
  type AdminStatus,
  type Incident,
  type IncidentInput,
  type IncidentStatus,
  incidentInputSchema,
  overallStatus,
  type Status,
  type StatusCheckState,
  type StatusComponentId,
  type StatusSummary,
  statusComponentIds,
  statusComponentInfo,
  statusLimits,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import { type EmailEnv, missingEmailSettings } from "../auth/email.js";
import {
  type ActivePaymentEnv,
  hasAnyActivePaymentSetting,
  missingActivePaymentSettings,
} from "../billing/config.js";
import { attemptTask, describeError } from "../hooks/run.js";

export const statusChecksJob = "status-checks";
const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;
/** How long a check may take before it counts as failed. */
const checkTimeout = 5_000;
/** How long the public read is reused before it's read again. */
const readTtl = 10_000;
/** Daily counts older than this are pruned. */
const dailyRowDays = 366;

/**
 * One check's result. `off` is a feature with none of its settings set:
 * it's left off the public page, not counted as a failure.
 */
export type CheckResult = {
  ok: boolean;
  off?: boolean;
  latencyMs?: number | null;
  /** Why it failed, for Admin → Status only. */
  detail?: string | null;
};
export type StatusCheck = () => Promise<CheckResult>;
export type StatusChecks = Record<StatusComponentId, StatusCheck>;

/** Runs a check with a time limit; a throw or a timeout is a failure. */
async function timed(
  run: (signal: AbortSignal) => Promise<void>,
): Promise<CheckResult> {
  const { outcome, durationMs, error } = await attemptTask(run, checkTimeout);
  return { ok: outcome === "succeeded", latencyMs: durationMs, detail: error };
}

/** Fetches an address and fails on anything but a 2xx. */
async function answers(
  transport: typeof fetch,
  url: string,
  signal: AbortSignal,
) {
  const response = await transport(url, { signal, redirect: "manual" });
  await response.body?.cancel();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

/**
 * A feature's settings: without its key it's off (switched off on purpose),
 * with every setting it's up, and with some missing it fails.
 */
function settings(key: string | undefined, missing: string[]): CheckResult {
  if (!key) return { ok: false, off: true };
  if (missing.length === 0) return { ok: true };
  return { ok: false, detail: `Not set: ${missing.join(", ")}` };
}

/** The real checks, from the server's own settings. */
export function statusChecksFor(
  db: Database,
  env: Pick<Environment, "PORT" | "WEB_TEMPLATE_URL" | "APP_ORIGIN"> &
    ActivePaymentEnv &
    EmailEnv,
  transport: typeof fetch = fetch,
): StatusChecks {
  const web = (env.WEB_TEMPLATE_URL ?? env.APP_ORIGIN).replace(/\/+$/, "");
  return {
    api: () =>
      timed((signal) =>
        answers(transport, `http://127.0.0.1:${env.PORT}/health`, signal),
      ),
    database: () =>
      timed(async () => {
        await db.execute(sql`select 1`);
      }),
    web: () =>
      timed((signal) => answers(transport, `${web}/index.html`, signal)),
    // Email isn't sent and Stripe isn't called: only their settings count.
    email: async () =>
      settings(
        env.EMAIL_FROM ?? env.RESEND_API_KEY ?? env.AWS_SES_ACCESS_KEY_ID,
        missingEmailSettings(env),
      ),
    billing: async () =>
      settings(
        hasAnyActivePaymentSetting(env) ? "configured" : undefined,
        missingActivePaymentSettings(env),
      ),
  };
}

type ComponentRow = typeof schema.statusComponents.$inferSelect;

/**
 * A component's next state after a check: up as soon as one passes,
 * degraded after `failuresToDegrade` failures in a row, and `since` moved
 * only when the state changes.
 */
export function nextState(
  previous: Pick<ComponentRow, "state" | "failures" | "since"> | undefined,
  result: CheckResult,
  at: Date,
): {
  state: StatusCheckState;
  failures: number;
  since: Date;
  detail: string | null;
} {
  const failed = !result.ok && !result.off;
  const failures = failed ? (previous?.failures ?? 0) + 1 : 0;
  let state: StatusCheckState = result.off ? "off" : "up";
  if (
    failed &&
    (failures >= statusLimits.failuresToDegrade ||
      previous?.state === "degraded")
  )
    state = "degraded";
  return {
    state,
    failures,
    since: previous && previous.state === state ? previous.since : at,
    detail: failed ? (result.detail ?? null) : null,
  };
}

const minuteOf = (at: Date) =>
  new Date(Math.floor(at.getTime() / minuteMs) * minuteMs);
const dayOf = (at: Date) => at.toISOString().slice(0, 10);
const iso = (at: Date | null) => at?.toISOString() ?? null;
/** An upsert's incoming value for a column. */
const excluded = (column: { name: string }) =>
  sql.raw(`excluded.${column.name}`);

type Options = {
  checks?: StatusChecks;
  now?: () => Date;
  logger?: Pick<Logger, "info" | "warn">;
};

export function createStatus(db: Database, options: Options = {}) {
  const now = options.now ?? (() => new Date());
  const {
    statusChecks,
    statusComponents,
    statusDaily,
    statusIncidents,
    statusIncidentUpdates,
    jobRuns,
  } = schema;
  // The public read in flight or done, shared by every caller for readTtl.
  let cached: { at: number; value: Promise<Status> } | null = null;
  const forget = () => {
    cached = null;
  };
  // Told when a component changes state, so rendered pages (the footer's
  // dot) are made again.
  const listeners: (() => void)[] = [];

  /** Writes one round of results and moves each component's state. */
  async function record(
    results: Record<StatusComponentId, CheckResult>,
    at: Date,
  ) {
    const minute = minuteOf(at);
    const previous = new Map(
      (await db.select().from(statusComponents)).map((row) => [
        row.component,
        row,
      ]),
    );
    const rounds = statusComponentIds.map((component) => {
      const result = results[component];
      const before = previous.get(component);
      return { component, result, before, next: nextState(before, result, at) };
    });
    const checked = rounds.filter(({ result }) => !result.off);
    if (checked.length)
      await db
        .insert(statusChecks)
        .values(
          checked.map(({ component, result }) => ({
            component,
            minute,
            ok: result.ok,
            latencyMs: result.latencyMs ?? null,
          })),
        )
        .onConflictDoNothing();
    await db
      .insert(statusComponents)
      .values(
        rounds.map(({ component, next }) => ({
          component,
          ...next,
          lastCheckedAt: at,
        })),
      )
      .onConflictDoUpdate({
        target: statusComponents.component,
        set: {
          state: excluded(statusComponents.state),
          failures: excluded(statusComponents.failures),
          since: excluded(statusComponents.since),
          detail: excluded(statusComponents.detail),
          lastCheckedAt: excluded(statusComponents.lastCheckedAt),
        },
      });
    const changed = rounds
      .filter(({ before, next }) => before && before.state !== next.state)
      .map(({ component, next }) => ({ component, state: next.state }));
    if (changed.length) {
      forget();
      for (const listener of listeners) listener();
    }
    return changed;
  }

  /**
   * Rolls today's and yesterday's minute rows into their daily counts,
   * leaving a day whose counts haven't moved alone.
   */
  async function rollup(at: Date) {
    const from = new Date(Date.parse(dayOf(at)) - dayMs);
    await db.execute(sql`
      insert into ${statusDaily} (component, day, checks, failures)
      select component, (minute at time zone 'UTC')::date, count(*)::int,
        (count(*) filter (where not ok))::int
      from ${statusChecks}
      where minute >= ${from.toISOString()}
      group by 1, 2
      on conflict (component, day) do update
        set checks = excluded.checks, failures = excluded.failures
        where (${statusDaily}.checks, ${statusDaily}.failures)
          is distinct from (excluded.checks, excluded.failures)`);
  }

  /** Drops minute rows past their seven days and daily rows past a year. */
  async function prune(at = now()) {
    await db
      .delete(statusChecks)
      .where(
        lt(
          statusChecks.minute,
          new Date(at.getTime() - statusLimits.minuteRowDays * dayMs),
        ),
      );
    await db
      .delete(statusDaily)
      .where(
        lt(
          statusDaily.day,
          dayOf(new Date(at.getTime() - dailyRowDays * dayMs)),
        ),
      );
  }

  /** Runs every check at once; a check that throws counts as failed. */
  async function runChecks(checks: StatusChecks) {
    const entries = await Promise.all(
      statusComponentIds.map(async (component) => {
        try {
          return [component, await checks[component]()] as const;
        } catch (error) {
          return [
            component,
            { ok: false, detail: describeError(error) } satisfies CheckResult,
          ] as const;
        }
      }),
    );
    return Object.fromEntries(entries) as Record<
      StatusComponentId,
      CheckResult
    >;
  }

  async function incidentsWhere(
    where: SQL | undefined,
    limit: number,
  ): Promise<Incident[]> {
    const rows = await db
      .select()
      .from(statusIncidents)
      .where(where)
      .orderBy(desc(statusIncidents.createdAt))
      .limit(limit);
    if (!rows.length) return [];
    const updates = await db
      .select()
      .from(statusIncidentUpdates)
      .where(
        inArray(
          statusIncidentUpdates.incidentId,
          rows.map((row) => row.id),
        ),
      )
      .orderBy(
        desc(statusIncidentUpdates.createdAt),
        desc(statusIncidentUpdates.id),
      );
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      impact: row.impact as Incident["impact"],
      status: row.status as IncidentStatus,
      components: row.components.filter((id): id is StatusComponentId =>
        (statusComponentIds as readonly string[]).includes(id),
      ),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      resolvedAt: iso(row.resolvedAt),
      updates: updates
        .filter((update) => update.incidentId === row.id)
        .map((update) => ({
          id: update.id,
          status: update.status as IncidentStatus,
          message: update.message,
          createdAt: update.createdAt.toISOString(),
        })),
    }));
  }

  async function incident(id: string) {
    const [found] = await incidentsWhere(eq(statusIncidents.id, id), 1);
    if (!found) throw new HTTPException(404, { message: "No such incident" });
    return found;
  }

  /** The public view, read fresh, with the components' rows. */
  async function snapshot(at = now()) {
    const today = dayOf(at);
    const firstDay = dayOf(
      new Date(Date.parse(today) - (statusLimits.days - 1) * dayMs),
    );
    const [rows, daily, open, recent] = await Promise.all([
      db.select().from(statusComponents),
      db.select().from(statusDaily).where(gte(statusDaily.day, firstDay)),
      incidentsWhere(ne(statusIncidents.status, "resolved"), 50),
      incidentsWhere(
        and(
          isNotNull(statusIncidents.resolvedAt),
          gte(
            statusIncidents.resolvedAt,
            new Date(at.getTime() - statusLimits.days * dayMs),
          ),
        ),
        statusLimits.recentIncidents,
      ),
    ]);
    const byComponent = new Map(rows.map((row) => [row.component, row]));
    const counts = new Map(
      daily.map((entry) => [`${entry.component} ${entry.day}`, entry]),
    );
    const days = Array.from({ length: statusLimits.days }, (_, index) =>
      dayOf(new Date(Date.parse(firstDay) + index * dayMs)),
    );
    const components = statusComponentIds
      .filter((id) => byComponent.get(id)?.state !== "off")
      .map((id) => {
        const row = byComponent.get(id);
        let checks = 0;
        let passed = 0;
        const bars = days.map((date) => {
          const count = counts.get(`${id} ${date}`);
          if (!count?.checks) return { date, uptime: null };
          checks += count.checks;
          passed += count.checks - count.failures;
          return {
            date,
            uptime: (count.checks - count.failures) / count.checks,
          };
        });
        return {
          id,
          name: statusComponentInfo[id].name,
          description: statusComponentInfo[id].description,
          state:
            row?.state === "degraded" ? ("degraded" as const) : ("up" as const),
          since: iso(row?.since ?? null),
          uptime: checks ? passed / checks : null,
          days: bars,
        };
      });
    const checkedAt = rows.reduce<Date | null>(
      (latest, row) =>
        !latest || row.lastCheckedAt > latest ? row.lastCheckedAt : latest,
      null,
    );
    const status: Status = {
      overall: overallStatus(components, open),
      components,
      incidents: { open, recent },
      checkedAt: iso(checkedAt),
    };
    return { status, byComponent };
  }

  async function readNow(at = now()): Promise<Status> {
    return (await snapshot(at)).status;
  }

  /** The public view, read at most once per readTtl however many ask. */
  function read(): Promise<Status> {
    const at = now().getTime();
    if (cached && at - cached.at < readTtl) return cached.value;
    const value = readNow();
    cached = { at, value };
    // A failed read isn't kept: the next caller tries again.
    value.catch(() => {
      if (cached?.value === value) forget();
    });
    return value;
  }

  async function addUpdate(
    executor: Database | Transaction,
    incidentId: string,
    status: IncidentStatus,
    message: string,
    userId: string | null,
    at: Date,
  ) {
    await executor.insert(statusIncidentUpdates).values({
      id: randomUUID(),
      incidentId,
      status,
      message,
      createdAt: at,
      createdBy: userId,
    });
  }

  return {
    prune,
    read,
    readNow,
    onChange(listener: () => void) {
      listeners.push(listener);
    },

    /**
     * The minute's checks, once across replicas: claims the minute, runs
     * the checks, records them and rolls the day up; prunes on the hour.
     * Returns false when another run already has this minute.
     */
    async tick(checks: StatusChecks | undefined = options.checks) {
      if (!checks) return false;
      const at = now();
      const minute = minuteOf(at);
      const claimed = await db
        .insert(jobRuns)
        .values({ name: statusChecksJob, lastRunAt: at })
        .onConflictDoUpdate({
          target: jobRuns.name,
          set: { lastRunAt: at },
          setWhere: sql`${jobRuns.lastRunAt} < ${minute.toISOString()}`,
        })
        .returning({ name: jobRuns.name });
      if (!claimed.length) return false;
      const changed = await record(await runChecks(checks), at);
      for (const change of changed)
        options.logger?.info(change, "A status component changed state");
      await rollup(at);
      if (minute.getUTCMinutes() === 0) await prune(at);
      return true;
    },

    async summary(): Promise<StatusSummary> {
      return (await read()).overall;
    },

    /** Admin → Status: the public view, fresh, and why each check failed. */
    async admin(): Promise<AdminStatus> {
      const { status, byComponent } = await snapshot();
      return {
        ...status,
        checks: statusComponentIds.map((id) => {
          const row = byComponent.get(id);
          return {
            id,
            state: (row?.state ?? "up") as StatusCheckState,
            failures: row?.failures ?? 0,
            detail: row?.detail ?? null,
            lastCheckedAt: iso(row?.lastCheckedAt ?? null),
          };
        }),
      };
    },

    async open(input: IncidentInput, userId: string | null) {
      const parsed = incidentInputSchema.parse(input);
      const at = now();
      const id = randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(statusIncidents).values({
          id,
          title: parsed.title,
          impact: parsed.impact,
          status: parsed.status,
          components: [...new Set(parsed.components)],
          createdAt: at,
          updatedAt: at,
          createdBy: userId,
        });
        await addUpdate(tx, id, parsed.status, parsed.message, userId, at);
      });
      forget();
      return incident(id);
    },

    /** Adds an update to an open incident; "resolved" closes it. */
    async post(
      id: string,
      status: IncidentStatus,
      message: string,
      userId: string | null,
    ) {
      const [row] = await db
        .select({ status: statusIncidents.status })
        .from(statusIncidents)
        .where(eq(statusIncidents.id, id));
      if (!row) throw new HTTPException(404, { message: "No such incident" });
      if (row.status === "resolved")
        throw new HTTPException(409, {
          message: "That incident is resolved; open a new one",
        });
      const at = now();
      await addUpdate(db, id, status, message, userId, at);
      await db
        .update(statusIncidents)
        .set({
          status,
          updatedAt: at,
          resolvedAt: status === "resolved" ? at : null,
        })
        .where(
          and(eq(statusIncidents.id, id), isNull(statusIncidents.resolvedAt)),
        );
      forget();
      return incident(id);
    },

    /** The newest incident updates with their incident's title, for RSS. */
    async feed() {
      return db
        .select({
          id: statusIncidentUpdates.id,
          incidentId: statusIncidentUpdates.incidentId,
          status: statusIncidentUpdates.status,
          message: statusIncidentUpdates.message,
          createdAt: statusIncidentUpdates.createdAt,
          title: statusIncidents.title,
        })
        .from(statusIncidentUpdates)
        .innerJoin(
          statusIncidents,
          eq(statusIncidents.id, statusIncidentUpdates.incidentId),
        )
        .orderBy(desc(statusIncidentUpdates.createdAt))
        .limit(statusLimits.feedItems);
    },
  };
}
export type StatusService = ReturnType<typeof createStatus>;

/*
 * Link health (PRD 148): once a day each live link's destination is
 * checked. A page of the site must be published (or one of the app's own
 * screens, or covered by a redirect); an address elsewhere goes through the
 * site audit's probe (public addresses only, redirects never followed) and
 * is flagged when it answers 404, 410 or 5xx or doesn't answer at all. A
 * newly broken link raises an admin alert; the weekly report lists every
 * broken one. A link whose variant pin no longer opens its variant (the
 * test ended, or the variant is gone: PRD 149) raises the same alert, once
 * per pin.
 */
import {
  analyticsLimits,
  appAliases,
  appPaths,
  isOnSite,
  linkPinProblemText,
} from "@repo/contracts";
import { type Database, eq, schema, sql } from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import type { Alerts } from "../alerts/service.js";
import {
  type LinkCheck,
  type LinkProbe,
  probeAll,
} from "../automations/links.js";
import type { Links } from "./service.js";
import { dayMs } from "./stats.js";

/** How many addresses elsewhere are checked at once. */
const atOnce = 4;
/** The app's own screens, which no source lists. */
const appScreens = new Set<string>(appPaths);
/** Lists the app draws whatever is published, which sources may leave out. */
const hubs = new Set([
  "/community",
  "/members",
  "/shop",
  "/store",
  "/products",
  "/courses",
  "/newsletter",
  "/docs",
  "/answers",
  "/glossary",
  "/tools",
]);

type Verdict = {
  state: "ok" | "broken";
  status: number | null;
  reason: string | null;
};

/** What a probe's answer means for a link. */
export function verdictOf(check: LinkCheck): Verdict {
  if (check.status === "ok") return { state: "ok", status: null, reason: null };
  if (check.status === "broken")
    return {
      state: "broken",
      status: check.code,
      reason: `Answers ${check.code}`,
    };
  const answered = /answered (\d{3})/.exec(check.reason)?.[1];
  if (answered) {
    const code = Number(answered);
    // Other 4xx (403, 429) are usually bot protection: the page is there.
    return code >= 500
      ? { state: "broken", status: code, reason: `Answers ${code}` }
      : { state: "ok", status: code, reason: null };
  }
  return {
    state: "broken",
    status: null,
    reason: `Doesn't answer: ${check.reason}`,
  };
}

/** Whether a site destination opens: published, an app screen, or redirected. */
async function sitePathVerdict(
  destination: string,
  paths: Set<string>,
  redirected: (path: string) => Promise<boolean>,
): Promise<Verdict> {
  const path = new URL(destination, "https://site.invalid").pathname.replace(
    /(.)\/$/,
    "$1",
  );
  const first = path.split("/")[1] ?? "";
  if (
    path === "/" ||
    paths.has(path) ||
    appScreens.has(first) ||
    hubs.has(path) ||
    path in appAliases
  )
    return { state: "ok", status: null, reason: null };
  if (await redirected(path).catch(() => false))
    return { state: "ok", status: null, reason: null };
  return { state: "broken", status: null, reason: "Not published" };
}

export async function checkLinkHealth(
  links: Links,
  {
    probe,
    alerts,
    now = new Date(),
  }: {
    probe: LinkProbe;
    alerts?: Pick<Alerts, "enqueue">;
    now?: Date;
  },
) {
  const [all, paths] = await Promise.all([
    links.destinationsToCheck(),
    links.sitePaths(),
  ]);
  const elsewhere = [
    ...new Set(
      all.map((link) => link.destination).filter((value) => !isOnSite(value)),
    ),
  ];
  const results = await probeAll(elsewhere, probe, {
    atOnce,
    stop: () => false,
  });
  let broken = 0;
  for (const link of all) {
    let verdict: Verdict;
    if (isOnSite(link.destination))
      verdict = await sitePathVerdict(
        link.destination,
        paths,
        links.redirected,
      );
    else {
      const check = results.get(link.destination);
      if (!check) continue;
      verdict = verdictOf(check);
    }
    // Changed while it was checked: the next check sees the new one.
    if (!(await links.markHealth(link.id, link.destination, verdict, now)))
      continue;
    if (verdict.state !== "broken") continue;
    broken += 1;
    if (link.healthState !== "broken")
      await alerts
        ?.enqueue("link.broken", {
          key: `link.broken:${link.id}:${now.toISOString().slice(0, 10)}`,
          title: `A short link is broken: /go/${link.key}`,
          body: `${link.title || `/go/${link.key}`} goes to ${link.destination}, which ${verdict.reason === "Not published" ? "isn't published" : verdict.reason?.toLowerCase()}. Change where it goes; its printed codes follow.`,
          url: `/admin/links/${link.id}`,
        })
        .catch(() => undefined);
  }
  // Pins that open the page as published now: said once per pin.
  const stale = await links.stalePins();
  for (const link of stale)
    await alerts
      ?.enqueue("link.broken", {
        key: `link.pin:${link.id}:${link.pin.experimentId}:${link.pin.variantKey}`,
        title: `A short link no longer opens its variant: /go/${link.key}`,
        body: `${link.title || `/go/${link.key}`}: ${linkPinProblemText[link.problem]}. Pick another variant, or “Whatever the test shows”.`,
        url: `/admin/links/${link.id}`,
      })
      .catch(() => undefined);
  return { checked: all.length, broken, stalePins: stale.length };
}

const jobName = "links.daily";

/**
 * The server's minute tick: swaps that are due, rotations every ten
 * minutes, then once a day (claimed in job_runs, so one replica runs it)
 * the health check and pruning raw clicks past Analytics' retention.
 */
export function createLinkJobs(
  db: Database,
  links: Links,
  deps: {
    probe: LinkProbe;
    alerts?: Pick<Alerts, "enqueue">;
    logger?: Pick<Logger, "info" | "warn">;
  },
) {
  async function claim(now: Date) {
    const due = new Date(now.getTime() - dayMs + 60_000);
    const rows = await db
      .insert(schema.jobRuns)
      .values({ name: jobName, lastRunAt: now })
      .onConflictDoUpdate({
        target: schema.jobRuns.name,
        set: { lastRunAt: now },
        setWhere: sql`${schema.jobRuns.lastRunAt} < ${due.toISOString()}`,
      })
      .returning({ name: schema.jobRuns.name });
    return rows.length > 0;
  }
  async function release() {
    await db
      .update(schema.jobRuns)
      .set({ lastRunAt: new Date(0) })
      .where(eq(schema.jobRuns.name, jobName));
  }
  const failed = (error: unknown, what: string) =>
    deps.logger?.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      `${what} failed; the next run retries`,
    );
  return {
    async tick(now = new Date()) {
      try {
        const applied = await links.applySwaps(now);
        if (applied) deps.logger?.info({ applied }, "Short link swaps applied");
      } catch (error) {
        failed(error, "Applying short link swaps");
      }
      // Every ten minutes: bandits' shares, and winners taking everyone
      // where a link asks for that (part B); affiliates' links brought in
      // step with Admin → Affiliates (part C2).
      if (now.getUTCMinutes() % 10 === 0) {
        try {
          const { picked } = await links.updateRotations();
          if (picked) deps.logger?.info({ picked }, "Rotation winners picked");
        } catch (error) {
          failed(error, "Updating rotating short links");
        }
        try {
          await links.syncAffiliates(now);
        } catch (error) {
          failed(error, "Bringing affiliates' links in step");
        }
      }
      let claimed = false;
      try {
        claimed = await claim(now);
        if (!claimed) return;
        const result = await checkLinkHealth(links, { ...deps, now });
        await links.prune(now, analyticsLimits.retentionDays);
        deps.logger?.info(result, "Short links checked");
      } catch (error) {
        failed(error, "The short link health check");
        // Hand the day back, so the next tick tries again.
        if (claimed) await release().catch(() => undefined);
      }
    },
  };
}

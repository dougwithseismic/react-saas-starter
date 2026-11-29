/*
 * The checks that raise admin alerts from work that already runs (PRD 48).
 * Each alert's key makes it go out once, however often the check runs.
 */
import { formatVital, vitalThresholds } from "@repo/contracts";
import type { Session } from "../../lib/context.js";
import type { Speed } from "../analytics/speed.js";
import type { Experiments } from "../experiments/service.js";
import type { Alerts } from "./service.js";

/** Tests the dashboard flags as ready to call; checked every hour. */
export async function alertReadyTests(
  alerts: Alerts,
  experiments: Experiments,
) {
  const { experiments: tests } = await experiments.dashboard();
  for (const test of tests)
    if (test.flags.includes("winner"))
      await alerts.enqueue("experiment.ready", {
        key: `experiment.ready:${test.id}`,
        title: `“${test.name}” is ready to call`,
        body: test.leader
          ? `${test.leader.name} is ahead${
              test.leader.uplift === null
                ? ""
                : ` by ${Math.round(test.leader.uplift * 100)}%`
            }. Ship it or keep it running.`
          : "A variant is clearly ahead.",
        url: `/admin/experiments/${test.id}`,
      });
}

/** Tests the schedule just paused at their end. */
export async function alertStoppedTests(
  alerts: Alerts,
  stopped: { id: string; name: string }[],
  day: string,
) {
  for (const test of stopped)
    await alerts.enqueue("experiment.stopped", {
      key: `experiment.stopped:${test.id}:${day}`,
      title: `“${test.name}” reached its scheduled stop`,
      body: "It's paused. Look at the results and call it.",
      url: `/admin/experiments/${test.id}`,
    });
}

/** An agent proposed copy edits to a page (PRD 58). */
export async function alertPageEdit(
  alerts: Alerts,
  edit: {
    id: string;
    pageId: string;
    page: { title: string };
    fields: unknown[];
    user: { email: string } | null;
  },
) {
  const count = edit.fields.length;
  await alerts.enqueue("agent.proposed", {
    key: `agent.page_edit:${edit.id}`,
    title: `An agent suggested edits to “${edit.page.title}”`,
    body: `${edit.user?.email ?? "An agent"} suggested ${count} change${count === 1 ? "" : "s"}. Review them in the editor; nothing changes until you accept.`,
    url: `/admin/pages/${encodeURIComponent(edit.pageId)}/edit`,
  });
}

/** An agent's call waits for an admin's approval (PRD 51). */
export async function alertProposal(
  alerts: Alerts,
  proposal: {
    id: string;
    toolTitle: string;
    session: Session | null;
    source: "api" | "mcp";
  },
) {
  const who = proposal.session?.user.email ?? "A signed-out visitor";
  await alerts.enqueue("agent.proposed", {
    key: `agent.proposed:${proposal.id}`,
    title: `An agent wants to: ${proposal.toolTitle}`,
    body: `${who} asked through ${proposal.source === "mcp" ? "MCP" : "the browser"}. Nothing happens until you approve it.`,
    url: "/admin/agents",
  });
}

/**
 * Pages whose p75 LCP or CLS was Poor on these UTC days (PRD 69), once per
 * page and day; checked every hour, for yesterday and today so far.
 */
export async function alertSlowPages(
  alerts: Alerts,
  speed: Pick<Speed, "poorPages">,
  days: string[],
) {
  for (const day of days)
    for (const page of await speed.poorPages(day)) {
      const figures = page.metrics.map(
        (metric) =>
          `p75 ${metric.metric} ${formatVital(metric.metric, metric.p75)} (Poor is over ${formatVital(metric.metric, vitalThresholds[metric.metric].poor)}; ${metric.samples} visits)`,
      );
      await alerts.enqueue("speed.poor", {
        key: `speed.poor:${page.path}:${day}`,
        title: `${page.path} is slow for visitors`,
        body: `On ${day}: ${figures.join(", ")}. A deploy or a heavy variant may have caused it.`,
        url: "/admin/analytics?view=speed&range=7",
      });
    }
}

/*
 * The checks that raise admin alerts from work that already runs (PRD 48).
 * Each alert's key makes it go out once, however often the check runs.
 */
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

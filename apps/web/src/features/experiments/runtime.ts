/*
 * Experiments on the public site: the browser asks the server which variant
 * it sees before a page renders, and reports click and visit goals. The
 * server keeps the visitor's id in an HttpOnly cookie; the goals still to
 * report are kept here, in localStorage, and marked done once reported.
 */
import {
  type ExperimentAssignment,
  type ExperimentGoal,
  experimentAssignResponseSchema,
  isPreviewLinkPath,
  linkTokenParam,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { post } from "../../lib/api";
import { noteVariants } from "../../lib/visit";

/** `?experiment=<id>&variant=<key>` lets an admin preview a variant. */
export function previewFromSearch(search: string) {
  const params = new URLSearchParams(search);
  const id = params.get("experiment");
  const key = params.get("variant");
  return id && key && /^[a-h]$/.test(key) ? { [id]: key } : undefined;
}

/**
 * The experiments to ask about on a page: the running ones the page lists,
 * plus a previewed one, which may be a draft or paused test the list leaves
 * out. The server honours a preview only for admins.
 */
export function experimentIdsFor(listed: string[], search: string) {
  const previewed = Object.keys(previewFromSearch(search) ?? {});
  return [...new Set([...listed, ...previewed])];
}

/**
 * Where this visit came from, when it's another site: personalisation (PRD
 * 49) and tests that learn per source (PRD 53) use it on a first visit.
 */
export function referrerHost() {
  try {
    const host = document.referrer ? new URL(document.referrer).hostname : "";
    return host && host !== window.location.hostname ? host : null;
  } catch {
    return null;
  }
}

/*
 * A short link's token (`lt`, PRD 149): /go/ adds it when it sends someone
 * to a page of the site. It's taken out of the address before the router
 * reads it, so it isn't bookmarked, shared on or sent to analytics, and
 * goes with the next assign only: the server checks it.
 */
let linkToken: string | undefined;
export function captureLinkToken({
  location,
  history,
}: {
  location: Pick<Location, "href">;
  history: Pick<History, "replaceState" | "state">;
}) {
  const url = new URL(location.href);
  const token = url.searchParams.get(linkTokenParam);
  if (token === null) return null;
  url.searchParams.delete(linkTokenParam);
  history.replaceState(
    history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`,
  );
  linkToken = token && token.length <= 500 ? token : undefined;
  return linkToken ?? null;
}
/** The token, once: the next assign sends it, or a page without a test drops it. */
export const takeLinkToken = () => {
  const token = linkToken;
  linkToken = undefined;
  return token;
};

export const assignOptions = (
  experimentIds: string[],
  preview?: Record<string, string>,
) =>
  queryOptions({
    queryKey: [
      "experiments",
      "assign",
      [...experimentIds].sort(),
      preview ?? null,
    ],
    queryFn: async () => {
      const { assignments } = await post(
        "/api/experiments/assign",
        experimentAssignResponseSchema,
        {
          experimentIds,
          preview,
          referrer: referrerHost(),
          linkToken: takeLinkToken(),
        },
      );
      rememberGoals(assignments);
      // For overlay rules on a variant (PRD 88, part B); not a preview's.
      if (!preview) noteVariants(assignments);
      return assignments;
    },
    // Assignments are sticky; there's nothing to refresh.
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

const storageKey = "experiment-goals";
// null marks a goal already reported, so a later assignment doesn't re-arm it.
type Goals = Record<string, ExperimentGoal | null>;

function readGoals(): Goals {
  try {
    return JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Goals;
  } catch {
    return {};
  }
}

function writeGoals(goals: Goals) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(goals));
  } catch {
    /* Storage can be off; goals then go unreported. */
  }
}

function rememberGoals(assignments: ExperimentAssignment[]) {
  const goals = readGoals();
  let changed = false;
  for (const assignment of assignments)
    if (assignment.goal && !(assignment.experimentId in goals)) {
      goals[assignment.experimentId] = assignment.goal;
      changed = true;
    }
  if (changed) writeGoals(goals);
}

// A beacon survives the click leaving the page. The goal is marked done once
// the browser has queued it, so a second click or a reload doesn't send it
// again; the server counts one conversion per visitor either way.
function convert(experimentId: string) {
  const body = new Blob([JSON.stringify({ experimentId })], {
    type: "application/json",
  });
  if (navigator.sendBeacon?.("/api/experiments/convert", body))
    writeGoals({ ...readGoals(), [experimentId]: null });
}

function report(matches: (goal: ExperimentGoal) => boolean) {
  // Nothing on a preview link, a draft's (PRD 81, part B) or a shared
  // compare's (PRD 110, part B), counts towards a test.
  if (isPreviewLinkPath(window.location.pathname)) return;
  for (const [id, goal] of Object.entries(readGoals()))
    if (goal && matches(goal)) convert(id);
}

/** A page was shown: counts visit goals for that path. */
export function reportVisit(pathname: string) {
  report((goal) => goal.type === "visit" && goal.value === pathname);
}

/** A link was followed: counts click goals the address starts with. */
export function reportClick(href: string) {
  let path = href;
  try {
    const url = new URL(href, window.location.href);
    if (url.origin === window.location.origin)
      path = `${url.pathname}${url.search}`;
  } catch {
    /* Keep the raw address. */
  }
  report(
    (goal) =>
      goal.type === "click" &&
      (path.startsWith(goal.value) || href.startsWith(goal.value)),
  );
}

/** Listens for clicks on links anywhere in the page. */
export function watchGoalClicks() {
  document.addEventListener(
    "click",
    (event) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      const href = link?.getAttribute("href");
      if (href) reportClick(href);
    },
    { capture: true },
  );
}

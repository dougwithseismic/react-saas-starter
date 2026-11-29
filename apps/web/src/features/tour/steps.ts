/*
 * The demo tour (PRD 56): five stops on the real screens, with the current
 * one in the URL as `?tour=<step>`, so refresh, Back and a shared link all
 * resume it. `welcome` is the offer made when someone opens the demo; it
 * isn't counted as a step. Everything here is pure, so it's unit tested.
 */
import {
  type ExperimentSummary,
  homeSlug,
  isSampleData,
  type PageSummary,
  sampleTour,
  sitePartSlugs,
} from "@repo/contracts";
import { z } from "zod";

export const tourSteps = ["edit", "test", "results", "agents", "done"] as const;
export type TourStep = (typeof tourSteps)[number];
export const tourParams = ["welcome", ...tourSteps] as const;
export type TourParam = (typeof tourParams)[number];

/**
 * The root route's search: every screen accepts `tour`, so a screen that
 * updates its own search params keeps it. A bad value is dropped.
 */
export const tourSearch = z.object({
  tour: z.enum(tourParams).optional().catch(undefined),
});

export function parseTourParam(value: unknown): TourParam | undefined {
  return tourSearch.parse({ tour: value }).tour;
}

export const isTourStep = (param: TourParam | undefined): param is TourStep =>
  !!param && param !== "welcome";

/** One-based position for the counter, and the total. */
export function tourPosition(step: TourStep) {
  return { number: tourSteps.indexOf(step) + 1, total: tourSteps.length };
}

export function nextTourParam(param: TourParam): TourStep | null {
  if (param === "welcome") return tourSteps[0];
  return tourSteps[tourSteps.indexOf(param) + 1] ?? null;
}

export function previousTourParam(param: TourParam): TourStep | null {
  if (param === "welcome") return null;
  return tourSteps[tourSteps.indexOf(param) - 1] ?? null;
}

/** Ids the routed steps need, looked up from the admin lists. */
export type TourContext = {
  homePageId?: string;
  experimentId?: string;
};

/** The home page, or failing that the first published page that has an address. */
export function pickTourPage(pages: PageSummary[]): string | undefined {
  const addressed = pages.filter((page) => !sitePartSlugs.includes(page.slug));
  return (
    addressed.find((page) => page.slug === homeSlug) ??
    addressed.find((page) => page.status === "published")
  )?.id;
}

/**
 * The test whose results the tour shows: the demo's sample test, else the
 * latest finished test with visitors, else a running one.
 */
export function pickTourExperiment(
  experiments: ExperimentSummary[],
): string | undefined {
  const latest = [...experiments].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  return (
    latest.find((test) => test.id === sampleTour.experimentId) ??
    latest.find((test) => test.status === "completed" && test.visitors > 0) ??
    latest.find((test) => test.status === "running")
  )?.id;
}

export type TourTarget =
  | {
      to: "/admin/pages/$pageId/edit";
      params: { pageId: string };
      search: { tour: TourParam };
    }
  | { to: "/admin/pages"; search: { tour: TourParam } }
  | {
      to: "/admin/experiments/new";
      search: { tour: TourParam; template: "headline"; pageId?: string };
    }
  | {
      to: "/admin/experiments/$experimentId";
      params: { experimentId: string };
      search: { tour: TourParam };
    }
  | { to: "/admin/experiments"; search: { tour: TourParam } }
  | { to: "/admin/agents"; search: { tour: TourParam } };

/**
 * Where a step happens, or null for the offer and the finish, which show on
 * whatever screen is open. A missing id falls back to the list it'd be in.
 */
export function tourTarget(
  param: TourParam,
  context: TourContext,
): TourTarget | null {
  const search = { tour: param };
  switch (param) {
    case "edit":
      return context.homePageId
        ? {
            to: "/admin/pages/$pageId/edit",
            params: { pageId: context.homePageId },
            search,
          }
        : { to: "/admin/pages", search };
    case "test":
      return {
        to: "/admin/experiments/new",
        search: {
          ...search,
          template: "headline",
          ...(context.homePageId ? { pageId: context.homePageId } : {}),
        },
      };
    case "results":
      return context.experimentId
        ? {
            to: "/admin/experiments/$experimentId",
            params: { experimentId: context.experimentId },
            search,
          }
        : { to: "/admin/experiments", search };
    case "agents":
      return { to: "/admin/agents", search };
    default:
      return null;
  }
}

/** Whether the open screen is the one a step happens on. */
export function onTourRoute(param: TourParam, pathname: string) {
  const path = pathname.replace(/\/+$/, "") || "/";
  switch (param) {
    case "edit":
      return /^\/admin\/pages(\/[^/]+\/edit)?$/.test(path);
    case "test":
      return path === "/admin/experiments/new";
    case "results":
      return (
        path === "/admin/experiments" ||
        (/^\/admin\/experiments\/[^/]+$/.test(path) &&
          path !== "/admin/experiments/new")
      );
    case "agents":
      return path === "/admin/agents";
    default:
      return true;
  }
}

/** The element each step points at, marked with `data-tour` in the screen. */
export const tourAnchors: Record<TourStep, string | null> = {
  edit: '[data-tour="editor-publish"], [data-tour="pages-list"]',
  test: '[data-tour="experiment-template"]',
  results: '[data-tour="experiment-verdict"], [data-tour="experiments-list"]',
  agents: '[data-tour="agent-proposals"]',
  done: null,
};

export type TourCopy = { title: string; body: string };

/** What each stop says. The results step says when its numbers are made up. */
export function tourCopy(
  param: TourParam,
  context: { pathname: string },
): TourCopy {
  switch (param) {
    case "welcome":
      return {
        title: "See the starter in two minutes",
        body: "Five short stops on the real screens: edit the site, start a test, read its results and see an agent's change wait for your approval. Nothing you do in the demo is saved.",
      };
    case "edit":
      return {
        title: "Edit the live site in place",
        body: context.pathname.endsWith("/edit")
          ? "This is the home page in the page editor. Click any text on the canvas and type to change it, or pick a block in Layers to restyle it. Publish sends it to visitors as finished HTML. In the demo, edits stay in this tab."
          : "Every page of the site is listed here. Open one to edit it in place: click any text and type, or pick a block to restyle it. Publish sends it to visitors as finished HTML.",
      };
    case "test":
      return {
        title: "Start a test from a template",
        body: "A template builds Variant B from the published page for you: a new headline, a new button label or a highlighted plan. Then choose a fixed split for a clean answer, or a bandit that sends more visitors to whichever variant is winning.",
      };
    case "results": {
      const id = context.pathname.replace(/\/+$/, "").split("/").pop();
      if (id === "experiments")
        return {
          title: "Read a test's results",
          body: "Every test is listed here with its visitors and how each variant is doing. Open one to see its numbers day by day and the chance that each variant is best.",
        };
      return {
        title: "Read a test's results",
        body: isSampleData(id)
          ? "Each test counts visitors and sign-ups per variant, day by day, and works out the chance that each one is best. This finished headline test is sample data, made up for the demo."
          : "Each test counts visitors and conversions per variant, day by day, and works out the chance that each one is best.",
      };
    }
    case "agents":
      return {
        title: "Your agent proposes, you approve",
        body: "Connect your own agent, such as Claude Code, to the MCP endpoint on this page. When it writes a test variant or a translation, the change waits here until an admin approves it. The starter never calls an AI model itself.",
      };
    case "done":
      return {
        title: "That's the starter",
        body: "The editor, the tests and the agent tools all ship in the code you clone, with sign-in, organisations, billing and affiliates around them.",
      };
  }
}

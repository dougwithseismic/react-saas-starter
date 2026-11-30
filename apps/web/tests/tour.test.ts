/*
 * The demo tour's steps and their URLs (PRD 56): the step lives in
 * `?tour=`, so parsing, moving and routing have to agree.
 */
import {
  type ExperimentSummary,
  type PageSummary,
  sampleTour,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  isTourStep,
  nextTourParam,
  onTourRoute,
  parseTourParam,
  pickTourExperiment,
  pickTourPage,
  previousTourParam,
  tourAnchors,
  tourCopy,
  tourParams,
  tourPosition,
  tourSearch,
  tourSteps,
  tourTarget,
} from "../src/features/tour/steps";

const page = (slug: string, extra: Partial<PageSummary> = {}): PageSummary => ({
  id: `page-${slug}`,
  slug,
  title: slug,
  status: "published",
  hasUnpublishedChanges: false,
  publishedAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  updatedBy: null,
  draftedByAgent: false,
  passwordProtected: false,
  passwordFolder: null,
  importedFrom: null,
  ...extra,
});

const test = (
  id: string,
  extra: Partial<ExperimentSummary> = {},
): ExperimentSummary =>
  ({
    id,
    name: id,
    kind: "page",
    status: "completed",
    allocation: "split",
    reward: "conversions",
    context: null,
    pageId: "page-home",
    pageSlug: "home",
    pageTitle: "Home",
    variantCount: 2,
    visitors: 100,
    conversions: 5,
    winnerVariantId: null,
    startedAt: null,
    endedAt: null,
    startsAt: null,
    endsAt: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...extra,
  }) as ExperimentSummary;

describe("tour params", () => {
  it("has five steps after the offer", () => {
    expect(tourSteps).toHaveLength(5);
    expect(tourParams[0]).toBe("welcome");
  });

  it("reads a known step and drops anything else", () => {
    expect(parseTourParam("results")).toBe("results");
    expect(parseTourParam("welcome")).toBe("welcome");
    expect(parseTourParam("nope")).toBeUndefined();
    expect(parseTourParam(3)).toBeUndefined();
    expect(parseTourParam(undefined)).toBeUndefined();
    // As the root route's search, a bad value never breaks the screen.
    expect(tourSearch.parse({ tour: "<script>", q: "x" })).toEqual({
      tour: undefined,
    });
  });

  it("counts steps but not the offer", () => {
    expect(isTourStep("welcome")).toBe(false);
    expect(isTourStep(undefined)).toBe(false);
    expect(isTourStep("edit")).toBe(true);
    expect(tourPosition("edit")).toEqual({ number: 1, total: 5 });
    expect(tourPosition("done")).toEqual({ number: 5, total: 5 });
  });

  it("moves forward and back, and stops at the ends", () => {
    expect(nextTourParam("welcome")).toBe("edit");
    expect(nextTourParam("edit")).toBe("test");
    expect(nextTourParam("agents")).toBe("done");
    expect(nextTourParam("done")).toBeNull();
    expect(previousTourParam("welcome")).toBeNull();
    expect(previousTourParam("edit")).toBeNull();
    expect(previousTourParam("results")).toBe("test");
    expect(previousTourParam("done")).toBe("agents");
  });
});

describe("tour targets", () => {
  it("picks the home page, else the first published page with an address", () => {
    expect(pickTourPage([page("pricing"), page("home")])).toBe("page-home");
    expect(
      pickTourPage([
        page("site-header"),
        page("draft", { status: "draft" }),
        page("pricing"),
      ]),
    ).toBe("page-pricing");
    expect(pickTourPage([])).toBeUndefined();
  });

  it("picks the sample test, else the latest finished one with visitors", () => {
    expect(pickTourExperiment([test("a"), test(sampleTour.experimentId)])).toBe(
      sampleTour.experimentId,
    );
    expect(
      pickTourExperiment([
        test("old", { updatedAt: "2026-10-01T00:00:00.000Z" }),
        test("new", { updatedAt: "2026-11-20T00:00:00.000Z" }),
        test("empty", {
          visitors: 0,
          updatedAt: "2026-11-25T00:00:00.000Z",
        }),
      ]),
    ).toBe("new");
    expect(
      pickTourExperiment([
        test("draft", { status: "draft" }),
        test("live", { status: "running", visitors: 0 }),
      ]),
    ).toBe("live");
    expect(pickTourExperiment([])).toBeUndefined();
  });

  it("sends each step to its screen, keeping the step in the URL", () => {
    const context = { homePageId: "p1", experimentId: "e1" };
    expect(tourTarget("edit", context)).toEqual({
      to: "/admin/pages/$pageId/edit",
      params: { pageId: "p1" },
      search: { tour: "edit" },
    });
    expect(tourTarget("test", context)).toEqual({
      to: "/admin/experiments/new",
      search: { tour: "test", template: "headline", pageId: "p1" },
    });
    expect(tourTarget("results", context)).toEqual({
      to: "/admin/experiments/$experimentId",
      params: { experimentId: "e1" },
      search: { tour: "results" },
    });
    expect(tourTarget("agents", context)).toEqual({
      to: "/admin/agents",
      search: { tour: "agents" },
    });
    expect(tourTarget("welcome", context)).toBeNull();
    expect(tourTarget("done", context)).toBeNull();
  });

  it("falls back to the lists when there's nothing to open", () => {
    expect(tourTarget("edit", {})).toEqual({
      to: "/admin/pages",
      search: { tour: "edit" },
    });
    expect(tourTarget("test", {})).toEqual({
      to: "/admin/experiments/new",
      search: { tour: "test", template: "headline" },
    });
    expect(tourTarget("results", {})).toEqual({
      to: "/admin/experiments",
      search: { tour: "results" },
    });
  });

  it("knows when the open screen is the step's", () => {
    expect(onTourRoute("edit", "/admin/pages/p1/edit")).toBe(true);
    expect(onTourRoute("edit", "/admin/pages")).toBe(true);
    expect(onTourRoute("edit", "/admin")).toBe(false);
    expect(onTourRoute("test", "/admin/experiments/new")).toBe(true);
    expect(onTourRoute("results", "/admin/experiments/new")).toBe(false);
    expect(onTourRoute("results", "/admin/experiments/e1")).toBe(true);
    expect(onTourRoute("results", "/admin/experiments/")).toBe(true);
    expect(onTourRoute("agents", "/admin/agents")).toBe(true);
    expect(onTourRoute("agents", "/admin/agents/calls")).toBe(false);
    // The offer and the finish show wherever they're opened.
    expect(onTourRoute("welcome", "/admin")).toBe(true);
    expect(onTourRoute("done", "/dashboard")).toBe(true);
  });

  it("points each step but the finish at an element", () => {
    for (const step of tourSteps)
      expect(tourAnchors[step] === null).toBe(step === "done");
  });
});

describe("tour copy", () => {
  it("says when a test's numbers are sample data", () => {
    const sample = tourCopy("results", {
      pathname: `/admin/experiments/${sampleTour.experimentId}`,
    });
    expect(sample.body).toMatch(/sample data/);
    const real = tourCopy("results", { pathname: "/admin/experiments/e1" });
    expect(real.body).not.toMatch(/sample data/);
  });

  it("explains that your own agent connects over MCP", () => {
    expect(tourCopy("agents", { pathname: "/admin/agents" }).body).toMatch(
      /MCP/,
    );
  });

  it("describes the list when a step falls back to it", () => {
    expect(tourCopy("edit", { pathname: "/admin/pages" }).body).toMatch(
      /listed here/,
    );
    expect(tourCopy("edit", { pathname: "/admin/pages/p1/edit" }).body).toMatch(
      /page editor/,
    );
    expect(
      tourCopy("results", { pathname: "/admin/experiments" }).body,
    ).toMatch(/listed here/);
  });
});

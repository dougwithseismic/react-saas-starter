/*
 * The Get started page (PRD 106) and a new account's first screen. The
 * starter is free and its code is on GitHub (DECISIONS, 2026-12-07): the
 * answers end at the code, or the demo or an account first; the page has
 * its title; the spam trap is out of reach; and the dashboard is a
 * member's home that offers the code.
 */
import {
  type FormAnswers,
  formRouteFor,
  showcaseFormIds,
  showcaseForms,
  showcasePages,
  starterCode,
} from "@repo/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Honeypot } from "../src/features/audience/fields";
import { seesDeveloperNotes } from "../src/features/dashboard/developer";
import {
  planCardLine,
  planCardState,
} from "../src/features/dashboard/plan-card";
import { WhatYouCanDo } from "../src/features/dashboard/what-you-can-do";

const form = showcaseForms.find(
  (item) => item.id === showcaseFormIds.getStarted,
)?.definition;
if (!form) throw new Error("No Get started form in the template");
/** Where the answers send them: a route, or the form's own redirect. */
const to = (answers: FormAnswers) =>
  formRouteFor(form, answers) ?? form.settings.redirectUrl;
const answers = form.steps[0]?.fields[0];
const building =
  answers && "options" in answers
    ? (answers.options ?? []).map((option) => option.value)
    : [];

describe("Get started's answers", () => {
  it("are the five things people build", () => {
    expect(building).toEqual([
      "saas",
      "shop",
      "course",
      "newsletter",
      "clients",
    ]);
  });

  it("give the code to anyone building or selling", () => {
    expect(starterCode).toBe(
      "https://github.com/dougwithseismic/react-saas-starter",
    );
    for (const value of building)
      for (const stage of ["building", "selling"])
        expect(to({ building: value, stage })).toBe(starterCode);
  });

  it("open the read-only demo while it's still an idea", () => {
    for (const value of building.filter((item) => item !== "course"))
      expect(to({ building: value, stage: "idea" })).toBe("/sign-in?demo=1");
  });

  it("sign up an idea for a course or a membership, to try them as a member", () => {
    // Plain sign-up: a new account ends onboarding on its dashboard, not
    // "back to where you were".
    expect(to({ building: "course", stage: "idea" })).toBe("/sign-up");
  });

  it("has the page's title as its h1", () => {
    const page = showcasePages.find((item) => item.slug === "get-started");
    const block = page?.sections[0];
    expect(block && "props" in block && block.props).toMatchObject({
      heading: "h1",
      title: "What are you building?",
    });
  });
});

describe("the spam trap", () => {
  it("is hidden from screen readers and out of the tab order, and still sent", () => {
    const html = renderToStaticMarkup(<Honeypot />);
    expect(html).toMatch(/^<div class="aud-trap" aria-hidden="true">/);
    const input = html.match(/<input[^>]*>/)?.[0] ?? "";
    expect(input).toContain('tabindex="-1"');
    expect(input).toContain('name="nickname"');
  });
});

describe("a new account's first screen", () => {
  afterEach(cleanup);
  async function first(props: Parameters<typeof WhatYouCanDo>[0]) {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const router = createRouter({
      routeTree: createRootRoute({
        component: () => <WhatYouCanDo {...props} />,
      }),
      history: createMemoryHistory(),
    });
    render(<RouterProvider router={router} />);
    await router.load();
    return screen.getByRole("list");
  }

  it("is a member's home: the community, courses, purchases and account", async () => {
    const list = await first({});
    const opens: [string, string][] = [
      ["Community", "/community"],
      ["Courses", "/courses"],
      ["Purchases", "/account?tab=orders"],
      ["Account", "/account"],
    ];
    expect(within(list).getAllByRole("link")).toHaveLength(opens.length);
    for (const [title, href] of opens)
      expect(
        within(list)
          .getByRole("link", { name: new RegExp(`^${title}`) })
          .getAttribute("href"),
      ).toBe(href);
  });

  it("offers the code on the starter's demo", async () => {
    await first({ demo: true });
    expect(screen.getByText("Want this for your own product?")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Get the code" }).getAttribute("href"),
    ).toBe(starterCode);
  });

  it("keeps the developer's notes to dev builds and admins", () => {
    expect(seesDeveloperNotes("user", false)).toBe(false);
    expect(seesDeveloperNotes("viewer", false)).toBe(false);
    expect(seesDeveloperNotes(null, false)).toBe(false);
    expect(seesDeveloperNotes("admin", false)).toBe(true);
    expect(seesDeveloperNotes("user", true)).toBe(true);
  });

  it("leaves the code out of someone's own product", async () => {
    // Off by default: only the plans answer's `samples` (DEMO_EMAIL set on
    // the server) turns it on.
    await first({});
    expect(screen.queryByText("Want this for your own product?")).toBeNull();
    expect(screen.queryByRole("link", { name: "Get the code" })).toBeNull();
  });
});

describe("the dashboard's Plan card", () => {
  const off = { isError: false, data: { enabled: false } };
  const on = { isError: false, data: { enabled: true } };

  it("says payments aren't connected only when Billing says so", () => {
    expect(planCardState(true, off)).toBe("off");
    expect(planCardLine.off).toBe("Payments aren't connected yet");
    expect(planCardState(true, on)).toBe("on");
  });

  it("words loading, a failed load and no workspace as themselves", () => {
    expect(planCardState(true, { isError: false })).toBe("loading");
    expect(planCardState(true, { isError: true })).toBe("error");
    // No workspace: the billing query never runs, so it looks like loading.
    expect(planCardState(false, { isError: false })).toBe("no-workspace");
    expect(planCardState(false, off)).toBe("no-workspace");
    const lines = new Set(Object.values(planCardLine));
    expect(lines.size).toBe(Object.keys(planCardLine).length);
    for (const state of ["loading", "error", "no-workspace"] as const)
      expect(planCardLine[state]).not.toMatch(/connected/);
  });
});

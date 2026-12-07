/**
 * Finding anything in the admin with ⌘K (PRD 139): the index covers every
 * admin screen and setting, people's words find them, slips still match, and
 * a setting's address lands on its field.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as contracts from "@repo/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rank, score, searchable } from "../src/features/admin-search/fuzzy";
import {
  controlOf,
  findTarget,
  foundFor,
  land,
  landAgain,
  useLandOnSetting,
} from "../src/features/admin-search/land";
import { adminIndex } from "../src/features/admin-search/places";
import {
  recentLimit,
  recentsFor,
  useRecentStore,
} from "../src/features/admin-search/recent";
import {
  actions,
  recordRoutes,
  screens,
  settings,
  settingsHomes,
  tabs,
} from "../src/features/admin-search/registry";

const src = join(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every admin address the router knows, read from its source. */
function adminRoutes(): Set<string> {
  const source = readFileSync(join(src, "app/router.tsx"), "utf8");
  const routes = new Map<string, { parent: string; path: string }>();
  for (const match of source.matchAll(
    /const (\w+) = createRoute\(\{\s*getParentRoute: \(\) => (\w+),\s*(?:path: "([^"]*)"|id: "[^"]*")/g,
  ))
    routes.set(match[1] as string, {
      parent: match[2] as string,
      path: match[3] ?? "",
    });
  const full = (name: string): string => {
    const route = routes.get(name);
    return route ? `${full(route.parent)}/${route.path}` : "";
  };
  return new Set(
    [...routes.keys()]
      .map((name) =>
        full(name)
          .replace(/\/+/g, "/")
          .replace(/(.)\/$/, "$1"),
      )
      .filter((path) => path === "/admin" || path.startsWith("/admin/")),
  );
}

const pathOf = (href: string) => new URL(href, "http://admin").pathname;
const findOf = (href: string) =>
  new URL(href, "http://admin").searchParams.get("find");

/** Each `.tsx` under the app's features, but the bar's own. */
function featureSources(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "admin-search") walk(path);
      } else if (entry.name.endsWith(".tsx"))
        out.push(readFileSync(path, "utf8"));
    }
  };
  walk(join(src, "features"));
  return out;
}

describe("the admin's index", () => {
  const routes = adminRoutes();
  const settingKeys = new Set(settings.map((setting) => setting.key));

  it("reads the router's admin addresses", () => {
    expect(routes.size).toBeGreaterThan(60);
    expect(routes).toContain("/admin");
    expect(routes).toContain("/admin/site/cookies");
    expect(routes).toContain("/admin/pages/$pageId/edit");
  });

  it("has an entry for every admin address", () => {
    const known = new Set([
      ...Object.keys(screens),
      ...Object.keys(recordRoutes),
      ...settings.map((setting) => setting.page),
      ...actions.map((action) => pathOf(action.href)),
    ]);
    expect([...routes].filter((path) => !known.has(path))).toEqual([]);
  });

  it("names only addresses the router has", () => {
    const named = [
      ...Object.keys(screens),
      ...Object.keys(recordRoutes),
      ...settings.map((setting) => setting.page),
      ...tabs.map((tab) => tab.screen),
      ...actions.map((action) => pathOf(action.href)),
    ];
    expect(named.filter((path) => !routes.has(path))).toEqual([]);
  });

  it("finds a home for every settings schema", () => {
    const schemas = new Set<string>();
    for (const name of Object.keys(contracts)) {
      const base = /^([a-z][A-Za-z0-9]*)Settings(?:Input)?Schema$/.exec(
        name,
      )?.[1];
      if (base)
        schemas.add(base.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase());
    }
    expect(schemas.size).toBeGreaterThan(20);
    expect([...schemas].filter((key) => !(key in settingsHomes))).toEqual([]);
    expect(
      Object.keys(settingsHomes).filter((key) => !schemas.has(key)),
    ).toEqual([]);
    const homeless = Object.values(settingsHomes).flatMap((home) =>
      "keys" in home ? home.keys.filter((key) => !settingKeys.has(key)) : [],
    );
    expect(homeless).toEqual([]);
  });

  it("registers every field the code marks, and marks every one registered", () => {
    const marked = new Set<string>();
    const prefixes = new Set<string>();
    const sources = featureSources().join("\n");
    for (const match of sources.matchAll(/\b(?:data-)?find="([^"]+)"/g))
      marked.add(match[1] as string);
    for (const match of sources.matchAll(/\b(?:data-)?find=\{`([\w.]+)\$\{/g))
      prefixes.add(match[1] as string);
    // The ad platforms' cards carry their own name.
    if (sources.includes("find={platform}")) {
      marked.add("pinterest");
      marked.add("tiktok");
    }
    const registered = new Set([
      ...settingKeys,
      ...actions.flatMap((action) => findOf(action.href) ?? []),
    ]);
    expect(marked.size).toBeGreaterThan(80);
    expect([...marked].filter((key) => !registered.has(key))).toEqual([]);
    const unmarked = [...registered].filter(
      (key) =>
        !marked.has(key) &&
        ![...prefixes].some((prefix) => key.startsWith(prefix)),
    );
    expect(unmarked).toEqual([]);
  });

  it("gives every place a unique id", () => {
    const ids = adminIndex("admin").places.map((place) => place.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("shows a role only what it opens", () => {
    const admin = adminIndex("admin").places;
    const viewer = adminIndex("viewer").places;
    expect(admin.some((place) => place.kind === "action")).toBe(true);
    expect(viewer.some((place) => place.kind === "action")).toBe(false);
    expect(viewer.length).toBe(
      admin.filter((place) => place.kind !== "action").length,
    );
    expect(adminIndex("user").places).toEqual([]);
    expect(adminIndex(null).places).toEqual([]);
  });
});

describe("matching", () => {
  const index = adminIndex("admin");
  const top = (query: string, count = 1) =>
    rank(query, index.places, index.searchable)
      .slice(0, count)
      .map((place) => place.id);

  it.each([
    ["gdpr", "setting:consent", 1],
    ["stripe", "setting:setup.stripe", 1],
    ["webhook", "setting:setup.stripe-webhook", 3],
    ["favicon", "setting:site.favicon", 1],
    ["smtp", "setting:newsletter.provider", 3],
    ["domain", "setting:newsletter.domain", 3],
    ["redirect", "setting:redirects", 1],
    ["password", "screen:/admin/email/templates/resetPassword", 3],
    ["analytics", "screen:/admin/analytics", 1],
    ["tax", "setting:store.taxMode", 2],
  ])("finds %s by the words people use", (query, id, within) => {
    expect(top(query, within)).toContain(id);
  });

  it("puts the cookie banner first for cookie, and lands on it", () => {
    const [first] = rank("cookie", index.places, index.searchable);
    expect(first?.id).toBe("setting:consent");
    expect(first?.href).toBe("/admin/site/cookies?find=consent");
  });

  it.each([
    ["cokie", "setting:consent"],
    ["redirct", "setting:redirects"],
    ["favicn", "setting:site.favicon"],
    ["analtyics", "screen:/admin/analytics"],
  ])("forgives the slip in %s", (query, id) => {
    expect(top(query)).toEqual([id]);
  });

  it("needs every word typed, and no slip in a short one", () => {
    const row = searchable({ label: "Stripe Tax", trail: ["Store settings"] });
    expect(score("stripe tax", row)).toBeGreaterThan(score("tax", row) - 1);
    expect(score("stripe nothing", row)).toBe(0);
    expect(score("tx", row)).toBe(0);
    expect(score("", row)).toBe(0);
  });

  it("scores a name over a synonym over a place", () => {
    const leading = score("domain", searchable({ label: "Domain records" }));
    const name = score("domain", searchable({ label: "Sending domain" }));
    const synonym = score(
      "domain",
      searchable({ label: "Sender", words: ["domain"] }),
    );
    const place = score(
      "domain",
      searchable({ label: "Sender", trail: ["Domain"] }),
    );
    expect(leading).toBeGreaterThan(name);
    expect(name).toBeGreaterThan(synonym);
    expect(synonym).toBeGreaterThan(place);
  });

  it("matches the whole index quickly", () => {
    const started = performance.now();
    for (const query of ["c", "co", "coo", "cook", "cooki", "cookie"])
      rank(query, index.places, index.searchable);
    expect(performance.now() - started).toBeLessThan(250);
  });
});

describe("recent places", () => {
  beforeEach(() => useRecentStore.getState().forget());
  const recent = (
    id: string,
    kind: "setting" | "pages" | "people" = "setting",
  ) => ({
    id,
    kind,
    label: id,
    detail: "",
    href: `/admin/${id}`,
    section: "/admin/site",
  });

  it("keeps the last eight, newest first, once each", () => {
    const { remember } = useRecentStore.getState();
    for (let n = 0; n < 10; n++) remember("u1", recent(`r${n}`));
    remember("u1", recent("r5"));
    const kept = recentsFor(useRecentStore.getState(), "u1", () => true);
    expect(kept).toHaveLength(recentLimit);
    expect(kept.map((item) => item.id).slice(0, 3)).toEqual(["r5", "r9", "r8"]);
  });

  it("never keeps a record that names someone", () => {
    const { remember } = useRecentStore.getState();
    remember("u1", recent("record:people:1", "people"));
    remember("u1", recent("record:pages:1", "pages"));
    const kept = recentsFor(useRecentStore.getState(), "u1", () => true);
    expect(kept.map((item) => item.id)).toEqual(["record:pages:1"]);
  });

  it("belongs to whoever opened them, and hides what they can't open", () => {
    const { remember } = useRecentStore.getState();
    remember("u1", recent("a"));
    expect(recentsFor(useRecentStore.getState(), "u2", () => true)).toEqual([]);
    expect(recentsFor(useRecentStore.getState(), "u1", () => false)).toEqual(
      [],
    );
    remember("u2", recent("b"));
    expect(
      recentsFor(useRecentStore.getState(), "u2", () => true).map(
        (item) => item.id,
      ),
    ).toEqual(["b"]);
  });
});

describe("landing on a setting", () => {
  const scrolled = vi.fn();
  beforeEach(() => {
    Element.prototype.scrollIntoView = scrolled;
    scrolled.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  function page(html: string) {
    document.body.innerHTML = html;
    return document.body;
  }

  it("scrolls to the field, focuses it and lets the glow go", () => {
    vi.useFakeTimers();
    page(
      `<section data-find="consent"><h2>Cookie banner</h2>
        <div data-find="consent.text"><label>Text <input id="text"></label></div>
       </section>`,
    );
    land("consent.text");
    const field = document.querySelector('[data-find="consent.text"]');
    expect(field).toHaveAttribute("data-found");
    expect(document.activeElement?.id).toBe("text");
    expect(scrolled).toHaveBeenCalledWith(
      expect.objectContaining({ block: "center" }),
    );
    vi.advanceTimersByTime(foundFor);
    expect(field).not.toHaveAttribute("data-found");
  });

  it("waits for a page still drawing, then settles for the nearest", () => {
    vi.useFakeTimers();
    const body = page("<p>Loading…</p>");
    land("consent.policyUrl");
    vi.advanceTimersByTime(300);
    body.innerHTML = `<section data-find="consent"><input id="banner" role="switch"></section>`;
    vi.advanceTimersByTime(300);
    // Not yet: the field itself may still be on its way.
    expect(document.querySelector("[data-found]")).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(document.querySelector("[data-found]")).toHaveAttribute(
      "data-find",
      "consent",
    );
    expect(document.activeElement?.id).toBe("banner");
  });

  it("glows on a card still loading its fields, and focuses them when they come", () => {
    vi.useFakeTimers();
    const body = page(`<section data-find="consent"><p>Loading…</p></section>`);
    land("consent");
    const card = body.querySelector("section");
    expect(card).toHaveAttribute("data-found");
    expect(document.activeElement).toBe(document.body);
    card?.insertAdjacentHTML(
      "beforeend",
      `<button role="radio" aria-checked="true" id="ask">Ask first</button>
       <input type="radio" aria-hidden="true" checked>`,
    );
    vi.advanceTimersByTime(100);
    expect(document.activeElement?.id).toBe("ask");
  });

  it("gives up quietly on a key that isn't there or isn't a key", () => {
    vi.useFakeTimers();
    page(`<div data-find="site.name"><input></div>`);
    expect(() => land('x"] , body, [y')).not.toThrow();
    land("nowhere.at.all");
    vi.advanceTimersByTime(10_000);
    expect(document.querySelector("[data-found]")).toBeNull();
    expect(findTarget(document, "site.name.more", false)).toBeNull();
    expect(findTarget(document, "site.name.more")).toBe(
      document.querySelector('[data-find="site.name"]'),
    );
  });

  it("focuses a group's chosen option over its first", () => {
    page(
      `<fieldset data-find="membersHome.landing">
        <input type="radio" name="l" id="first"><input type="radio" name="l" id="chosen" checked>
       </fieldset>`,
    );
    const group = document.querySelector<HTMLElement>("fieldset");
    expect(group && controlOf(group)?.id).toBe("chosen");
  });

  it("presses a new-thing button instead of marking it", () => {
    const clicked = vi.fn();
    const pressed = vi.fn();
    page(`<button data-find="new.page">New page</button>`);
    document.querySelector("button")?.addEventListener("click", clicked);
    land("new.page", { onPress: pressed });
    expect(clicked).toHaveBeenCalledOnce();
    expect(pressed).toHaveBeenCalledOnce();
    expect(document.querySelector("[data-found]")).toBeNull();
  });
});

describe("the landing hook", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  async function draw(start: string, children: ReactNode) {
    function Shell() {
      useLandOnSetting();
      return <Outlet />;
    }
    const root = createRootRoute({ component: Shell });
    const page = createRoute({
      getParentRoute: () => root,
      path: "$",
      component: () => <>{children}</>,
    });
    const router = createRouter({
      routeTree: root.addChildren([page]),
      history: createMemoryHistory({ initialEntries: [start] }),
    });
    render(<RouterProvider router={router} />);
    await act(() => router.load());
    return router;
  }

  it("lands on the address's field, and again when asked", async () => {
    await draw(
      "/admin/site?find=site.name",
      <div data-find="site.name">
        <input aria-label="Site name" />
      </div>,
    );
    const field = document.querySelector('[data-find="site.name"]');
    await waitFor(() => expect(field).toHaveAttribute("data-found"));
    expect(document.activeElement).toHaveAttribute("aria-label", "Site name");
    field?.removeAttribute("data-found");
    (document.activeElement as HTMLElement).blur();
    act(() => landAgain("site.name"));
    expect(field).toHaveAttribute("data-found");
    expect(document.activeElement).toHaveAttribute("aria-label", "Site name");
  });

  it("presses New page once and takes the key out of the address", async () => {
    const pressed = vi.fn();
    const router = await draw(
      "/admin/pages?folder=a&find=new.page",
      <button type="button" data-find="new.page" onClick={pressed}>
        New page
      </button>,
    );
    await waitFor(() =>
      expect(router.state.location.searchStr).not.toContain("find"),
    );
    expect(pressed).toHaveBeenCalledOnce();
    expect(router.state.location.searchStr).toContain("folder=a");
  });
});

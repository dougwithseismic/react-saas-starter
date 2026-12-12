/**
 * Finding anything in the admin with ⌘K (PRD 139): the index covers every
 * admin screen and setting, people's words find them, slips still match, and
 * a setting's address lands on its field.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as contracts from "@repo/contracts";
import { Command, CommandList } from "@repo/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createAppRouter } from "../src/app/router";
import {
  adminSections,
  contentEditorSections,
} from "../src/features/admin/nav";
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
import Records from "../src/features/admin-search/records";
import {
  actions,
  recordRoutes,
  screens,
  settings,
  settingsHomes,
  tabs,
} from "../src/features/admin-search/registry";
import { opensBar } from "../src/features/shell/command-menu";

const src = join(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every admin address the app's router knows, from its built route tree. */
function adminRoutes(): Set<string> {
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return new Set(
    Object.values(router.routesById)
      .map((route) => route.fullPath.replace(/(.)\/$/, "$1"))
      .filter((path) => path === "/admin" || path.startsWith("/admin/")),
  );
}

/** A settings schema's field names, through any wrapper around its object. */
function fieldsOf(schema: unknown): string[] {
  let current = schema as {
    shape?: Record<string, unknown>;
    def?: { innerType?: unknown; in?: unknown; schema?: unknown };
  } | null;
  for (let depth = 0; current && depth < 6; depth += 1) {
    if (current.shape) return Object.keys(current.shape);
    current = (current.def?.innerType ??
      current.def?.in ??
      current.def?.schema ??
      null) as typeof current;
  }
  throw new Error("Not an object schema");
}

/**
 * Each settings schema by its Docs → Coverage key, with its fields: the
 * input's, when it has one, as that's what the admin changes.
 */
function settingsSchemas(): Map<string, string[]> {
  const exports = contracts as Record<string, unknown>;
  const found = new Map<string, string[]>();
  for (const name of Object.keys(exports)) {
    const base = /^([a-z][A-Za-z0-9]*)Settings(?:Input)?Schema$/.exec(
      name,
    )?.[1];
    if (!base) continue;
    const key = base.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
    const schema =
      exports[`${base}SettingsInputSchema`] ?? exports[`${base}SettingsSchema`];
    found.set(key, fieldsOf(schema));
  }
  return found;
}

/** The fields of a settings schema its home neither maps nor explains. */
function unaccounted(key: string, fields: readonly string[]): string[] {
  const home = settingsHomes[key];
  if (!home || "elsewhere" in home) return [];
  const named = { ...home.fields, ...home.reported };
  return fields.filter((field) => !(field in named));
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
    const schemas = settingsSchemas();
    expect(schemas.size).toBeGreaterThan(20);
    expect(
      [...schemas.keys()].filter((key) => !(key in settingsHomes)),
    ).toEqual([]);
    expect(
      Object.keys(settingsHomes).filter((key) => !schemas.has(key)),
    ).toEqual([]);
  });

  it("finds every settings field under a setting, or says why it has none", () => {
    const missing: string[] = [];
    const stale: string[] = [];
    const unregistered: string[] = [];
    for (const [key, fields] of settingsSchemas()) {
      for (const field of unaccounted(key, fields))
        missing.push(`${key}.${field}`);
      const home = settingsHomes[key];
      if (!home || "elsewhere" in home) continue;
      for (const field of Object.keys({ ...home.fields, ...home.reported }))
        if (!fields.includes(field)) stale.push(`${key}.${field}`);
      for (const setting of Object.values(home.fields).flat())
        if (!settingKeys.has(setting)) unregistered.push(setting);
    }
    expect(missing).toEqual([]);
    expect(stale).toEqual([]);
    expect(unregistered).toEqual([]);
  });

  it("notices a field added to a settings schema", () => {
    const grown = contracts.siteSettingsInputSchema.extend({
      footerNote: z.string(),
    });
    expect(unaccounted("site", fieldsOf(grown))).toEqual(["footerNote"]);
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
      for (const platform of contracts.eventPlatforms) marked.add(platform);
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

  it("offers the sidebar's screens, in its order, before anything is typed", () => {
    const sections = adminIndex("admin").sections;
    expect(sections.map((place) => place.href)).toEqual(
      adminSections.map((section) => section.to),
    );
    expect(sections.every((place) => place.kind === "screen")).toBe(true);
    expect(adminIndex("viewer").sections.length).toBe(sections.length);
    expect(adminIndex("user").sections).toEqual([]);
  });

  it("gives a content editor Pages and Media, and nothing to start", () => {
    const editor = adminIndex("content-editor");
    const open: string[] = contentEditorSections.map((section) => section.to);
    expect(open).toEqual(["/admin/pages", "/admin/media"]);
    expect(editor.sections.map((place) => place.href)).toEqual(open);
    expect(editor.places.every((place) => open.includes(place.section))).toBe(
      true,
    );
    // Everything an admin has under those two, but New page: an admin has
    // the action there, and the editor doesn't.
    expect(
      adminIndex("admin").places.some(
        (place) => place.kind === "action" && place.section === "/admin/pages",
      ),
    ).toBe(true);
    expect(editor.places.map((place) => place.id)).toEqual(
      adminIndex("admin")
        .places.filter(
          (place) => open.includes(place.section) && place.kind !== "action",
        )
        .map((place) => place.id),
    );
    expect(editor.starts).toBe(false);
    expect(editor.opens("/admin/pages")).toBe(true);
    expect(editor.opens("/admin/users")).toBe(false);
    expect(adminIndex("admin").starts).toBe(true);
    expect(adminIndex("viewer").starts).toBe(false);
  });
});

describe("the key that opens the bar", () => {
  const key = (init: Partial<KeyboardEvent>) => ({
    key: "k",
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...init,
  });

  it("is ⌘K on a Mac and Ctrl+K elsewhere, with nothing else held", () => {
    expect(opensBar(key({ metaKey: true }), true)).toBe(true);
    expect(opensBar(key({ key: "K", metaKey: true }), true)).toBe(true);
    expect(opensBar(key({ ctrlKey: true }), false)).toBe(true);
    // The system key, where it gets that far, counts as Ctrl.
    expect(opensBar(key({ metaKey: true }), false)).toBe(true);
  });

  it("leaves other chords to whoever uses them", () => {
    expect(opensBar(key({ metaKey: true, shiftKey: true }), true)).toBe(false);
    expect(opensBar(key({ ctrlKey: true, altKey: true }), false)).toBe(false);
    expect(opensBar(key({ ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(opensBar(key({ ctrlKey: true }), true)).toBe(false);
    expect(opensBar(key({ metaKey: true, ctrlKey: true }), true)).toBe(false);
    expect(opensBar(key({ metaKey: true, ctrlKey: true }), false)).toBe(false);
    expect(opensBar(key({ metaKey: true, key: "j" }), true)).toBe(false);
    expect(opensBar(key({}), true)).toBe(false);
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
    // The card comes into view, but isn't marked: the field may be on its way.
    expect(scrolled).toHaveBeenCalledOnce();
    expect(document.querySelector("[data-found]")).toBeNull();
    vi.advanceTimersByTime(3900);
    expect(document.querySelector("[data-found]")).toBeNull();
    expect(document.activeElement).toBe(document.body);
    vi.advanceTimersByTime(600);
    expect(document.querySelector("[data-found]")).toHaveAttribute(
      "data-find",
      "consent",
    );
    expect(document.activeElement?.id).toBe("banner");
  });

  it("lands on a field drawn late rather than the card it's on", () => {
    vi.useFakeTimers();
    const body = page(
      `<section data-find="consent"><input id="banner"></section>`,
    );
    land("consent.policyUrl");
    vi.advanceTimersByTime(3000);
    body
      .querySelector("section")
      ?.insertAdjacentHTML(
        "beforeend",
        `<div data-find="consent.policyUrl"><input id="policy"></div>`,
      );
    vi.advanceTimersByTime(100);
    expect(document.querySelector("[data-found]")).toHaveAttribute(
      "data-find",
      "consent.policyUrl",
    );
    expect(document.activeElement?.id).toBe("policy");
  });

  it("leaves the page to the person once they type or click", () => {
    vi.useFakeTimers();
    const body = page("<p>Loading…</p>");
    land("consent.text");
    vi.advanceTimersByTime(200);
    // Holding a modifier isn't typing; a key is.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    body.innerHTML = `<div data-find="consent.text"><input id="text"></div>`;
    vi.advanceTimersByTime(6000);
    expect(document.querySelector("[data-found]")).toBeNull();
    expect(document.activeElement).toBe(document.body);

    // A card already glowing keeps its glow, but its field, drawn after a
    // click, isn't focused.
    body.innerHTML = `<section data-find="consent"><p>Loading…</p></section>`;
    land("consent");
    expect(body.querySelector("section")).toHaveAttribute("data-found");
    window.dispatchEvent(new MouseEvent("pointerdown"));
    body
      .querySelector("section")
      ?.insertAdjacentHTML("beforeend", `<input id="late">`);
    vi.advanceTimersByTime(1000);
    expect(document.activeElement).toBe(document.body);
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

describe("records from the server", () => {
  afterEach(() => vi.unstubAllGlobals());

  const answer = (q: string, title: string) =>
    Response.json({
      q,
      groups: [
        {
          kind: "pages",
          hits: [
            {
              id: title,
              kind: "pages",
              title,
              detail: "/",
              href: `/admin/pages/${title}/edit`,
            },
          ],
          more: false,
          seeAll: `/admin/pages?q=${q}`,
        },
      ],
    });

  it("dims an older answer, and nothing in it can be chosen, until the new one comes", async () => {
    const waiting = new Map<string, (response: Response) => void>();
    // cmdk measures its list; jsdom draws nothing to measure.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    Element.prototype.scrollIntoView ??= () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (input: RequestInfo | URL) =>
          new Promise<Response>((resolve) => {
            const url = new URL(String(input), "http://admin");
            waiting.set(url.searchParams.get("q") ?? "", resolve);
          }),
      ),
    );
    const client = new QueryClient();
    const picked = vi.fn();
    const fresh = vi.fn();
    const bar = (query: string) => (
      <QueryClientProvider client={client}>
        <Command>
          <CommandList>
            <Records
              query={query}
              onPick={picked}
              onState={() => undefined}
              onFresh={fresh}
            />
          </CommandList>
        </Command>
      </QueryClientProvider>
    );
    const view = render(bar("cookie"));
    await waitFor(() => expect(waiting.has("cookie")).toBe(true));
    act(() => waiting.get("cookie")?.(answer("cookie", "Cookies")));
    const old = (await view.findByText("Cookies")).closest("[cmdk-item]");
    expect(old).toHaveAttribute("aria-disabled", "false");
    expect(fresh).toHaveBeenLastCalledWith("record:pages:Cookies");

    // The next key: the old answer stays in place but can't be opened.
    view.rerender(bar("cookie banner"));
    expect(old).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(old as Element);
    expect(picked).not.toHaveBeenCalled();
    await waitFor(() => expect(waiting.has("cookie banner")).toBe(true));
    expect(view.getByText("Cookies").closest("[cmdk-item]")).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    act(() =>
      waiting.get("cookie banner")?.(answer("cookie banner", "Cookie banner")),
    );
    const now = (await view.findByText("Cookie banner")).closest("[cmdk-item]");
    expect(now).toHaveAttribute("aria-disabled", "false");
    expect(view.queryByText("Cookies")).toBeNull();
    fireEvent.click(now as Element);
    expect(picked).toHaveBeenCalledWith(
      expect.objectContaining({ href: "/admin/pages/Cookie banner/edit" }),
    );
    expect(fresh).toHaveBeenLastCalledWith("record:pages:Cookie banner");
  });
});

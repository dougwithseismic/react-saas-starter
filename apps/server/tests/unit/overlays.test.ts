import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultOverlaySettings,
  describeGoal,
  goalStepSchema,
  isExitIntent,
  isOverlaySlug,
  notFoundSlug,
  overlayCreateSchema,
  overlayDue,
  overlayHasAutoTrigger,
  overlayHref,
  overlayIssue,
  overlayName,
  overlayNameFromHref,
  overlayNamesIn,
  overlaySettingsOf,
  overlaySettingsSchema,
  overlayShowsOn,
  overlaySlugFor,
  overlayStarterContent,
  overlayTargetCovers,
  overlayTargets,
  overlayTriggerSummary,
  pageContentSchema,
  pageHasAddress,
  reservedPaths,
  scrolledPercent,
  siteParts,
  stepMatches,
} from "@repo/contracts";
import { carriedOverlays } from "../../src/modules/overlays/site.js";

// Overlays (PRD 79, part C): the rules the editor, server and site share.

const day = 86_400_000;
const settings = (input: object = {}) => overlaySettingsSchema.parse(input);

test("an overlay is a page without an address, under a reserved folder", () => {
  assert.ok(isOverlaySlug("overlays/newsletter"));
  assert.ok(!isOverlaySlug("overlays"));
  assert.ok(!isOverlaySlug("blog/overlays"));
  assert.equal(overlayName("overlays/spring-sale"), "spring-sale");
  assert.ok(!pageHasAddress("overlays/newsletter"));
  assert.ok(pageHasAddress("pricing"));
  assert.ok((reservedPaths as readonly string[]).includes("overlays"));

  const taken = new Set(["overlays/newsletter-signup"]);
  assert.equal(
    overlaySlugFor("Newsletter signup", taken),
    "overlays/newsletter-signup-2",
  );
  assert.equal(overlaySlugFor("Été promo!", new Set()), "overlays/ete-promo");
  assert.equal(overlaySlugFor("!!!", new Set()), "overlays/overlay");
});

test("links open an overlay by name, and #close closes it", () => {
  assert.equal(overlayHref("newsletter"), "#overlay-newsletter");
  assert.equal(overlayNameFromHref("#overlay-newsletter"), "newsletter");
  assert.equal(overlayNameFromHref("#overlay-"), null);
  assert.equal(overlayNameFromHref("#overlay-Bad Name"), null);
  assert.equal(overlayNameFromHref("/pricing"), null);
  assert.equal(overlayNameFromHref(undefined), null);

  const content = {
    ROOT: { props: {}, nodes: ["cta"] },
    cta: { props: { href: "#overlay-newsletter", label: "Join" } },
    grid: { props: { items: [{ link: { href: "#overlay-sale" } }] } },
    other: { props: { href: "/pricing" } },
  };
  assert.deepEqual([...overlayNamesIn([content, null, undefined])].sort(), [
    "newsletter",
    "sale",
  ]);
});

test("settings default to a link-only modal and refuse what can't work", () => {
  const modal = defaultOverlaySettings("modal");
  assert.equal(modal.position, "center");
  assert.equal(modal.frequency.cap, "session");
  assert.ok(!overlayHasAutoTrigger(modal));
  assert.equal(overlayTriggerSummary(modal), "Link only");
  assert.equal(defaultOverlaySettings("drawer").position, "right");
  assert.equal(defaultOverlaySettings("drawer").width, 400);
  const banner = defaultOverlaySettings("banner");
  assert.equal(banner.position, "bottom");
  assert.equal(banner.closeOnBackdrop, false);

  const problem = (input: object) =>
    overlaySettingsSchema.safeParse(input).error?.issues[0]?.message;
  assert.match(
    problem({ kind: "banner", position: "center" }) ?? "",
    /can't sit/,
  );
  assert.match(
    problem({ closeButton: false, closeOnEscape: false }) ?? "",
    /always close it/,
  );
  // Escape alone leaves pointer and touch visitors stuck; a banner has no
  // outside to click.
  assert.match(
    problem({ closeButton: false, closeOnBackdrop: false }) ?? "",
    /Escape and a click outside/,
  );
  assert.equal(problem({ closeButton: false }), undefined);
  assert.match(
    problem({
      kind: "banner",
      position: "bottom",
      closeButton: false,
      closeOnBackdrop: true,
    }) ?? "",
    /Keep the close button, so/,
  );
  assert.match(
    problem({ pages: { show: "only", include: [] } }) ?? "",
    /at least one page/,
  );
  assert.ok(problem({ triggers: { delay: 0 } }));
  assert.ok(problem({ triggers: { delay: 601 } }));
  assert.ok(problem({ triggers: { scroll: 101 } }));
  assert.ok(problem({ triggers: { countries: ["XX"] } }));
  assert.ok(problem({ frequency: { cap: "days", days: 0 } }));
  assert.ok(problem({ width: 100 }));
  assert.ok(problem({ pages: { exclude: ["pricing"] } }));
  assert.ok(
    problem({
      pages: { exclude: Array.from({ length: 51 }, (_, i) => `/p${i}`) },
    }),
  );
  assert.equal(problem({ pages: { exclude: ["/", "/blog/*"] } }), undefined);

  const full = settings({
    triggers: { exitIntent: true, delay: 5, scroll: 50, countries: ["DE"] },
  });
  assert.ok(overlayHasAutoTrigger(full));
  assert.equal(
    overlayTriggerSummary(full),
    "On exit · After 5s · At 50% scroll · In Germany",
  );
});

test("an overlay's settings on its root are checked with the page", () => {
  const content = (overlay: unknown) => ({
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: { overlay },
      nodes: [],
    },
  });
  assert.ok(pageContentSchema.safeParse(content(settings())).success);
  const refused = pageContentSchema.safeParse(
    content({ kind: "banner", position: "left" }),
  );
  assert.ok(!refused.success);
  assert.match(refused.error.issues[0]?.message ?? "", /can't sit/);
  assert.equal(overlayIssue({}), null);
  assert.equal(overlaySettingsOf({ ROOT: { props: {} } }), null);
  assert.equal(overlaySettingsOf(content({ width: 5 })), null);
  assert.equal(overlaySettingsOf(content({}))?.kind, "modal");
});

test("automatic triggers run on chosen pages and folders, never on parts", () => {
  const everywhere = settings({ pages: { exclude: ["/pricing", "/blog/*"] } });
  assert.ok(overlayShowsOn(everywhere, "home"));
  assert.ok(overlayShowsOn(everywhere, "about"));
  assert.ok(!overlayShowsOn(everywhere, "pricing"));
  assert.ok(!overlayShowsOn(everywhere, "blog"));
  assert.ok(!overlayShowsOn(everywhere, "blog/launch"));
  assert.ok(overlayShowsOn(everywhere, "blogroll"));
  for (const part of [
    siteParts.header,
    siteParts.footer,
    notFoundSlug,
    "overlays/other",
  ])
    assert.ok(!overlayShowsOn(everywhere, part), part);

  const chosen = settings({
    pages: { show: "only", include: ["/", "/docs/*"], exclude: ["/docs/old"] },
  });
  assert.ok(overlayShowsOn(chosen, "home"));
  assert.ok(overlayShowsOn(chosen, "docs/start"));
  assert.ok(!overlayShowsOn(chosen, "docs/old"));
  assert.ok(!overlayShowsOn(chosen, "pricing"));
  assert.deepEqual(overlayTargets(chosen), ["/", "/docs/*", "/docs/old"]);
  // "All pages" doesn't name its include list.
  assert.deepEqual(
    overlayTargets(
      settings({ pages: { show: "all", include: ["/x"], exclude: [] } }),
    ),
    [],
  );
  assert.ok(overlayTargetCovers("/", "home"));
  assert.ok(overlayTargetCovers("/blog/*", "blog"));
});

test("frequency caps: every time, once a visit, every N days, once ever", () => {
  const now = Date.UTC(2026, 10, 30);
  const never = { at: null, thisVisit: false };
  const today = { at: now - 60_000, thisVisit: true };
  const lastVisit = { at: now - 3 * day, thisVisit: false };
  const cap = (value: string, days = 7) =>
    settings({ frequency: { cap: value, days } }).frequency;

  assert.ok(overlayDue(cap("always"), today, now));
  assert.ok(overlayDue(cap("session"), lastVisit, now));
  assert.ok(!overlayDue(cap("session"), today, now));
  assert.ok(overlayDue(cap("once"), never, now));
  assert.ok(!overlayDue(cap("once"), lastVisit, now));
  assert.ok(overlayDue(cap("days", 7), never, now));
  assert.ok(!overlayDue(cap("days", 7), lastVisit, now));
  assert.ok(overlayDue(cap("days", 3), lastVisit, now));
});

test("exit intent is the pointer leaving through the top; scroll is a percent", () => {
  assert.ok(isExitIntent({ clientY: 0, relatedTarget: null }));
  assert.ok(isExitIntent({ clientY: -4, relatedTarget: null }));
  assert.ok(!isExitIntent({ clientY: 300, relatedTarget: null }));
  assert.ok(!isExitIntent({ clientY: 0, relatedTarget: {} }));

  assert.equal(scrolledPercent(0, 800, 800), 100);
  assert.equal(scrolledPercent(0, 800, 1800), 0);
  assert.equal(scrolledPercent(500, 800, 1800), 50);
  assert.equal(scrolledPercent(5000, 800, 1800), 100);
});

test("starters: a newsletter around a form, a cookie-free promo banner", () => {
  const newsletter = overlayStarterContent("newsletter", {
    kind: "modal",
    title: "Join",
    formId: "form-1",
  });
  assert.ok(pageContentSchema.safeParse(newsletter).success);
  const signup = overlaySettingsOf(newsletter);
  assert.equal(signup?.kind, "modal");
  assert.ok(signup?.triggers.exitIntent);
  assert.equal(signup?.frequency.cap, "days");
  assert.ok(
    Object.values(newsletter).some(
      (node) =>
        (node as { props?: { formId?: string } }).props?.formId === "form-1",
    ),
  );

  const promo = overlayStarterContent("promo", {
    kind: "banner",
    title: "Sale",
  });
  assert.ok(pageContentSchema.safeParse(promo).success);
  const banner = overlaySettingsOf(promo);
  assert.equal(banner?.kind, "banner");
  assert.equal(banner?.triggers.delay, 3);
  assert.equal(banner?.frequency.cap, "session");

  const blank = overlayStarterContent("blank", {
    kind: "drawer",
    title: "Menu",
  });
  assert.equal(overlaySettingsOf(blank)?.position, "right");
  assert.ok(!overlayHasAutoTrigger(overlaySettingsOf(blank) ?? settings()));

  assert.ok(
    !overlayCreateSchema.safeParse({ title: " ", kind: "modal" }).success,
  );
  assert.equal(
    overlayCreateSchema.parse({ title: "Hi", kind: "modal" }).starter,
    "blank",
  );
});

test("an overlay goal counts one overlay, by id", () => {
  const step = goalStepSchema.parse({
    name: "overlay_converted",
    filter: { op: "equals", value: "page-1" },
  });
  assert.ok(
    stepMatches(step, {
      name: "overlay_converted",
      properties: { overlay: "page-1", action: "form" },
    }),
  );
  assert.ok(
    !stepMatches(step, {
      name: "overlay_converted",
      properties: { overlay: "page-2" },
    }),
  );
  assert.ok(
    !goalStepSchema.safeParse({
      name: "overlay_shown",
      filter: { op: "starts_with", value: "page" },
    }).success,
  );
  assert.ok(
    !goalStepSchema.safeParse({
      name: "overlay_closed",
      filter: { op: "equals", value: "page-1" },
    }).success,
    "closing isn't a goal",
  );
  assert.equal(
    describeGoal({ match: "any", events: [step] }, { "page-1": "Newsletter" }),
    "Acted on an overlay “Newsletter”",
  );
});

test("a page carries what it targets and links, and what those link", () => {
  const row = (name: string, input: object, links: string[] = []) => ({
    id: `id-${name}`,
    slug: `overlays/${name}`,
    published: {
      title: name,
      description: "",
      content: {
        ROOT: {
          type: { resolvedName: "Page" },
          props: { overlay: settings(input) },
          nodes: [],
          linkedNodes: {},
        },
        ...Object.fromEntries(
          links.map((link, index) => [
            `link-${index}`,
            { props: { href: overlayHref(link) } },
          ]),
        ),
      },
    },
  });
  const rows = [
    row("a-terms", {}),
    row("b-offer", { triggers: { delay: 3 } }, ["c-signup"]),
    row("c-signup", {}, ["a-terms"]),
    row("d-unused", {}),
    row("e-linked", {}),
  ];
  const names = (contents: unknown[], slug = "pricing") =>
    carriedOverlays(rows, slug, contents).map((overlay) => overlay.name);
  // The offer shows itself everywhere; its link brings the signup, and the
  // signup's (sorted before it) brings the terms.
  assert.deepEqual(names([]).sort(), ["a-terms", "b-offer", "c-signup"]);
  assert.deepEqual(
    carriedOverlays(rows, "pricing", [])
      .filter((overlay) => overlay.targeted)
      .map((overlay) => overlay.name),
    ["b-offer"],
  );
  // A link anywhere it's given (a test's variant, say) brings one too.
  assert.ok(
    names([{ node: { props: { href: overlayHref("e-linked") } } }]).includes(
      "e-linked",
    ),
  );
  assert.deepEqual(carriedOverlays([], "pricing", []), []);
});

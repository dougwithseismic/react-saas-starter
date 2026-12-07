import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultOverlaySettings,
  describeGoal,
  formDefinitionSchema,
  goalStepSchema,
  isExitIntent,
  isOverlaySlug,
  isTabReturnExitIntent,
  notFoundSlug,
  overlayAfterSummary,
  overlayBehaviour,
  overlayCreateSchema,
  overlayDesignSummary,
  overlayDue,
  overlayGoals,
  overlayHasAutoTrigger,
  overlayHasOutside,
  overlayHref,
  overlayIssue,
  overlayName,
  overlayNameFromHref,
  overlayNamesAddress,
  overlayNamesIn,
  overlayOftenSummary,
  overlayOpensOnlyOnLoad,
  overlayOpensSummary,
  overlayPhoneOptions,
  overlayPublishProblems,
  overlaySettingsForKind,
  overlaySettingsOf,
  overlaySettingsSchema,
  overlayShowsOn,
  overlaySlugFor,
  overlayStarterContent,
  overlayStarterForm,
  overlayStarterList,
  overlayStarters,
  overlayTargetCovers,
  overlayTargets,
  overlayTitleFor,
  overlayTriggerSummary,
  overlayWhoSummary,
  pageContentSchema,
  pageHasAddress,
  reservedPaths,
  scrolledPercent,
  siteParts,
  stepMatches,
} from "@repo/contracts";
import { missingTargets } from "../../src/modules/overlays/service.js";
import {
  carriedOverlays,
  inPlaceOverlays,
} from "../../src/modules/overlays/site.js";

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
    /A banner can't sit at the centre/,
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

  // The pricing page is where buyers decide: a popup that interrupts
  // doesn't open there by itself, unless its page list names it. A banner
  // still may.
  const corner = { kind: "corner", position: "bottom-right" };
  for (const kind of ["modal", "fullscreen"])
    assert.ok(!overlayShowsOn(settings({ kind }), "pricing"), kind);
  assert.ok(!overlayShowsOn(settings(corner), "pricing"));
  assert.ok(
    !overlayShowsOn(settings({ kind: "drawer", position: "right" }), "pricing"),
  );
  assert.ok(overlayShowsOn(settings(corner), "about"));
  assert.ok(
    overlayShowsOn(settings({ kind: "banner", position: "top" }), "pricing"),
  );
  assert.ok(
    overlayShowsOn(
      settings({ ...corner, pages: { show: "only", include: ["/pricing"] } }),
      "pricing",
    ),
  );
  // Or its rule names it, as the Pricing nudge starter's does; "is not"
  // doesn't count.
  const onPage = (not: boolean) =>
    settings({
      ...corner,
      audience: {
        match: "all",
        conditions: [{ type: "page", op: "is", not, values: ["/pricing"] }],
      },
    });
  assert.ok(overlayShowsOn(onPage(false), "pricing"));
  assert.ok(!overlayShowsOn(onPage(true), "pricing"));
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

test("a doc or an answer draws only the in-place overlays that name it", () => {
  // PRD 106: docs and answers aren't the site's pages, so an overlay set
  // for every page (and any form in it) stays on the site's pages until
  // someone sends it to them, as the template's Was this helpful? does.
  const only = (include: string[]) => ({
    pages: { show: "only", include, exclude: [] },
  });
  const page = (op: string, values: string[], not = false) => ({
    audience: { conditions: [{ type: "page", op, values, not }] },
  });
  const row = (name: string, input: object) => ({
    id: `id-${name}`,
    slug: `overlays/${name}`,
    published: {
      title: name,
      description: "",
      content: {
        ROOT: {
          type: { resolvedName: "Page" },
          props: { overlay: settings({ kind: "inline", ...input }) },
          nodes: [],
          linkedNodes: {},
        },
      },
    },
  });
  const rows = [
    row("everywhere", {}),
    row("listed", only(["/docs/*", "/answers/*"])),
    row("anywhere", page("starts", ["/"])),
    row("ruled", page("folder", ["/answers"])),
    row("not-old", page("is", ["/docs/old"], true)),
    row("site-only", only(["/pricing"])),
  ];
  const at = (slug: string, named: boolean) =>
    inPlaceOverlays(rows, slug, [], { named })
      .map((overlay) => overlay.name)
      .sort();
  // On the site's pages, as before.
  assert.deepEqual(at("about", false), ["anywhere", "everywhere", "not-old"]);
  // A doc or an answer: only what names its folder.
  assert.deepEqual(at("docs/forms", true), ["listed"]);
  assert.deepEqual(at("answers/what-is-mrr", true), ["listed", "ruled"]);
  // "Is not /docs/old" mentions it, but doesn't send anything there.
  assert.deepEqual(at("docs/old", true), ["listed"]);
  assert.deepEqual(at("pricing", true), ["site-only"]);
  assert.deepEqual(inPlaceOverlays([], "docs/forms", [], { named: true }), []);

  const names = (input: object, slug: string) =>
    overlayNamesAddress(settings({ kind: "inline", ...input }), slug);
  assert.ok(!names({}, "docs/forms"));
  assert.ok(names(only(["/docs/forms"]), "docs/forms"));
  assert.ok(!names(only(["/docs/other"]), "docs/forms"));
  // A page list "all pages" ignores doesn't name anything.
  assert.ok(
    !names(
      { pages: { show: "all", include: ["/docs/*"], exclude: [] } },
      "docs/forms",
    ),
  );
  assert.ok(names(page("starts", ["/docs/"]), "docs/forms"));
  assert.ok(!names(page("is", ["/docs/*"], true), "answers/x"));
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

test("the gallery's starters: every one valid, with copy and its own look", () => {
  assert.ok(overlayStarterList.length >= 12);
  assert.deepEqual(
    overlayStarterList.map((item) => item.id),
    [...overlayStarters],
  );
  for (const goal of overlayGoals)
    assert.ok(
      overlayStarterList.some((item) => item.goal === goal),
      `a starter to ${goal}`,
    );
  // A blank in each kind.
  for (const kind of ["modal", "drawer", "banner", "fullscreen", "corner"])
    assert.ok(
      overlayStarterList.some(
        (item) => item.goal === null && item.kind === kind,
      ),
      `a blank ${kind}`,
    );
  for (const item of overlayStarterList) {
    const content = overlayStarterContent(item.id, { formId: "form-1" });
    const parsed = pageContentSchema.safeParse(content);
    assert.ok(
      parsed.success,
      `${item.id}: ${parsed.error?.issues[0]?.message}`,
    );
    const starter = overlaySettingsOf(content);
    assert.equal(starter?.kind, item.kind, item.id);
    assert.ok(item.description.length > 20, item.id);
    // Those that ask for something carry a valid form, shown by a Form block.
    const form = overlayStarterForm(item.id);
    assert.equal(Boolean(form), item.form, item.id);
    if (form) {
      assert.ok(formDefinitionSchema.safeParse(form).success, item.id);
      assert.ok(
        Object.values(content).some(
          (node) =>
            (node as { props?: { formId?: string } }).props?.formId ===
            "form-1",
        ),
        item.id,
      );
    }
  }
  const signup = overlaySettingsOf(overlayStarterContent("newsletter"));
  assert.ok(signup?.triggers.exitIntent);
  assert.equal(signup?.frequency.cap, "days");
  assert.equal(signup?.phone, "sheet");
  const top = overlaySettingsOf(overlayStarterContent("top-bar"));
  assert.equal(top?.position, "top");
  // Over the page: one that makes room opens with the page, not on a timer.
  assert.equal(top?.banner.push, false);
  // The blank takes the overlay's name as its heading.
  const blank = overlayStarterContent("blank-modal", { title: "Spring sale" });
  assert.ok(
    Object.values(blank).some(
      (node) =>
        (node as { props?: { text?: string } }).props?.text === "Spring sale",
    ),
  );

  // Nothing is asked first: the starter names it.
  assert.deepEqual(overlayCreateSchema.parse({ starter: "launch" }), {
    starter: "launch",
  });
  assert.ok(!overlayCreateSchema.safeParse({ title: " " }).success);
  assert.ok(!overlayCreateSchema.safeParse({ starter: "promo" }).success);
  assert.equal(overlayTitleFor("Newsletter signup", []), "Newsletter signup");
  assert.equal(
    overlayTitleFor("Newsletter signup", [
      "newsletter signup",
      "Newsletter signup 2",
    ]),
    "Newsletter signup 3",
  );
  assert.deepEqual(
    missingTargets(["/pricing", "/blog/*", "/gone"], ["pricing", "blog/hello"]),
    ["/gone"],
  );
});

test("the new kinds: full screen and corner, phones, backdrop and entrance", () => {
  // Existing overlays parse unchanged: every new field has a default.
  const old = settings({ kind: "drawer", position: "left", width: 400 });
  assert.equal(old.phone, "same");
  assert.deepEqual(old.backdrop, { color: "#111111", opacity: 50, blur: 0 });
  assert.deepEqual(old.entrance, {
    type: "slide",
    duration: 0.3,
    easing: "ease-out",
  });
  assert.deepEqual(old.closeLook, {
    style: "icon",
    placement: "inside",
    color: null,
  });
  assert.deepEqual(old.banner, { scroll: "stays", push: false });
  assert.equal(old.afterSubmit, "success");

  const problem = (input: object) =>
    overlaySettingsSchema.safeParse(input).error?.issues[0]?.message;
  assert.equal(problem({ kind: "fullscreen", position: "center" }), undefined);
  assert.match(problem({ kind: "corner", position: "center" }) ?? "", /sit/);
  assert.equal(
    problem({ kind: "corner", position: "top-left", closeOnBackdrop: false }),
    undefined,
  );
  // What each kind can be on phones.
  assert.match(
    problem({ kind: "banner", position: "top", phone: "sheet" }) ?? "",
    /on phones/,
  );
  assert.deepEqual(overlayPhoneOptions.corner, ["same", "sheet", "hidden"]);
  // Nothing around a corner, a takeover or a full-screen phone to click.
  for (const input of [
    { kind: "corner", position: "bottom-right" },
    { kind: "fullscreen", position: "center" },
    { phone: "fullscreen" },
  ])
    assert.match(
      problem({ ...input, closeButton: false }) ?? "",
      /Keep the close button, so/,
    );
  assert.ok(overlayHasOutside({ kind: "modal", phone: "sheet" }));
  assert.ok(!overlayHasOutside({ kind: "modal", phone: "fullscreen" }));
  assert.ok(problem({ backdrop: { opacity: 101 } }));
  assert.ok(problem({ backdrop: { blur: 30 } }));
  assert.ok(problem({ backdrop: { color: "red; x" } }));
  assert.equal(problem({ backdrop: { color: "var(--primary)" } }), undefined);
  assert.ok(problem({ entrance: { duration: 3 } }));
  assert.ok(problem({ entrance: { easing: "wobble" } }));
  assert.ok(problem({ closeLook: { color: "url(x)" } }));
  assert.match(problem({ afterSubmit: "redirect" }) ?? "", /page to go to/);
  assert.equal(
    problem({ afterSubmit: "redirect", redirectTo: "/thanks" }),
    undefined,
  );
  assert.ok(problem({ afterSubmit: "redirect", redirectTo: "https://x.y" }));
  assert.ok(problem({ closeAfter: 0 }));

  // A corner is a region that leaves the page alone; a takeover a dialog.
  const corner = defaultOverlaySettings("corner");
  assert.equal(corner.position, "bottom-right");
  assert.equal(corner.width, 360);
  assert.deepEqual(overlayBehaviour(corner, false), {
    layout: "card",
    dialog: false,
    backdrop: false,
    hidden: false,
    outside: false,
  });
  const full = defaultOverlaySettings("fullscreen");
  assert.deepEqual(overlayBehaviour(full, false), {
    layout: "full",
    dialog: true,
    backdrop: true,
    hidden: false,
    outside: false,
  });
  // A slide-in that's a bottom sheet on phones.
  const sheet = settings({ kind: "drawer", position: "right", phone: "sheet" });
  assert.equal(overlayBehaviour(sheet, false).layout, "edge");
  assert.equal(overlayBehaviour(sheet, true).layout, "sheet");
  assert.ok(overlayBehaviour(sheet, true).outside);
  // A corner that's a phone's bottom sheet covers the page: a dialog then.
  const cornerSheet = settings({
    kind: "corner",
    position: "bottom-right",
    phone: "sheet",
  });
  assert.equal(overlayBehaviour(cornerSheet, false).dialog, false);
  assert.deepEqual(overlayBehaviour(cornerSheet, true), {
    layout: "sheet",
    dialog: true,
    backdrop: true,
    hidden: false,
    outside: true,
  });
  assert.ok(
    overlayBehaviour(settings({ phone: "hidden" }), true).hidden &&
      !overlayBehaviour(settings({ phone: "hidden" }), false).hidden,
  );
  assert.equal(
    overlayBehaviour(settings({ kind: "banner", position: "top" }), true)
      .layout,
    "bar",
  );

  // Changing kind keeps what fits and resets what doesn't.
  const moved = overlaySettingsForKind(
    settings({
      kind: "modal",
      phone: "sheet",
      closeButton: false,
      closeLook: { placement: "outside" },
    }),
    "banner",
  );
  assert.equal(moved.position, "bottom");
  assert.equal(moved.phone, "same");
  assert.equal(moved.closeButton, true);
  assert.equal(moved.closeLook.placement, "inside");
  assert.equal(moved.closeOnBackdrop, false);
  assert.ok(overlaySettingsSchema.safeParse(moved).success);
  const back = overlaySettingsForKind(moved, "modal");
  assert.equal(back.position, "bottom");
  assert.equal(
    overlaySettingsForKind(defaultOverlaySettings("corner"), "modal").position,
    "center",
  );
  assert.equal(back.closeOnBackdrop, true);
  assert.equal(back.width, 480);
  for (const kind of [
    "modal",
    "drawer",
    "banner",
    "fullscreen",
    "corner",
  ] as const)
    assert.ok(
      overlaySettingsSchema.safeParse(
        overlaySettingsForKind(defaultOverlaySettings("corner"), kind),
      ).success,
      kind,
    );
});

test("plain-words summaries for the Overlay tab", () => {
  const signup = overlaySettingsOf(overlayStarterContent("newsletter"));
  assert.ok(signup);
  assert.equal(
    overlayDesignSummary(signup),
    "A modal in the centre, a bottom sheet on phones",
  );
  assert.equal(
    overlayOpensSummary(signup),
    "Opens when someone heads to leave",
  );
  assert.equal(overlayOftenSummary(signup), "At most once every 7 days");
  assert.equal(
    overlayAfterSummary(signup),
    "Shows the form's thank-you inside it",
  );
  assert.equal(
    overlayOpensSummary(
      settings({ triggers: { exitIntent: true, delay: 8, scroll: 40 } }),
    ),
    "Opens when someone heads to leave, after 8 seconds or at 40% down the page",
  );
  assert.equal(overlayOpensSummary(settings()), "Opens only from its link");
  assert.equal(
    overlayDesignSummary(defaultOverlaySettings("drawer")),
    "A slide-in at the right",
  );
  assert.equal(
    overlayDesignSummary(settings({ kind: "fullscreen", phone: "hidden" })),
    "A full screen over the whole screen, not on phones",
  );
  assert.equal(overlayWhoSummary(settings()), "Everyone, on every page");
  assert.equal(
    overlayWhoSummary(
      settings({
        pages: {
          show: "only",
          include: ["/a", "/b", "/c", "/d"],
          exclude: ["/blog/*"],
        },
        triggers: { countries: ["DE"] },
      }),
    ),
    // Pages and countries from before PRD 88, part B read as its rule.
    "The page is /a, /b, /c or /d, the page isn't anywhere in /blog and they're in Germany",
  );
  assert.equal(
    overlayAfterSummary(settings({ afterSubmit: "close", closeAfter: 3 })),
    "Shows the thank-you, then closes after 3 seconds",
  );
  assert.equal(
    overlayAfterSummary(
      settings({ afterSubmit: "redirect", redirectTo: "/thanks" }),
    ),
    "Goes to /thanks",
  );
});

test("publish checks warn about what would stop it working", () => {
  const none = { linked: false, missingTargets: [], forms: [] };
  const codes = (
    input: object,
    checks: Parameters<typeof overlayPublishProblems>[1] = none,
    height?: number,
  ) =>
    overlayPublishProblems(settings(input), checks, height).map(
      (problem) => problem.code,
    );
  // Nothing opens it: no trigger and no link.
  assert.deepEqual(codes({}), ["unreachable"]);
  assert.deepEqual(codes({}, { ...none, linked: true }), []);
  assert.deepEqual(codes({ triggers: { delay: 5 } }), []);
  assert.deepEqual(
    codes(
      { triggers: { delay: 5 } },
      {
        linked: false,
        missingTargets: ["/gone", "/old/*"],
        forms: [
          { id: "a", name: "Signup", status: "draft" },
          { id: "b", name: "Old", status: "closed" },
          { id: "c", name: "", status: "missing" },
          { id: "d", name: "Live", status: "live" },
        ],
      },
    ),
    [
      "target-missing",
      "target-missing",
      "form-draft",
      "form-closed",
      "form-missing",
    ],
  );
  const [unreachable] = overlayPublishProblems(settings(), none);
  assert.equal(unreachable?.section, "opens");
  // A draft form names itself, so the dialog can offer to publish it too.
  const [draft] = overlayPublishProblems(settings({ triggers: { delay: 5 } }), {
    ...none,
    forms: [{ id: "a", name: "Signup", status: "draft" }],
  });
  assert.equal(draft?.formId, "a");
  assert.equal(draft?.section, null);
  assert.match(draft?.message ?? "", /The form “Signup” is a draft/);
  // A banner taller than a third of a phone screen (844px).
  const banner = { kind: "banner", position: "bottom", triggers: { delay: 1 } };
  assert.deepEqual(codes(banner, none, 300), ["banner-tall"]);
  assert.deepEqual(codes(banner, none, 200), []);
  assert.deepEqual(codes({ ...banner, phone: "hidden" }, none, 300), []);
  assert.deepEqual(codes({ triggers: { delay: 1 } }, none, 900), []);
  // A country in its rule, on a site that reads no country header: it never
  // matches, so publishing says so (and where to set one). Not when the
  // site reads one, or when the checks don't say.
  const country = {
    triggers: { delay: 1 },
    audience: {
      match: "any",
      conditions: [
        { type: "device", values: ["phone"] },
        {
          type: "group",
          match: "all",
          conditions: [{ type: "country", values: ["DE"], not: true }],
        },
      ],
    },
  };
  assert.deepEqual(codes(country, { ...none, countryHeader: false }), [
    "country-unknown",
  ]);
  const [unknown] = overlayPublishProblems(settings(country), {
    ...none,
    countryHeader: false,
  });
  assert.equal(unknown?.section, "who");
  assert.match(unknown?.message ?? "", /Site settings → Countries/);
  assert.deepEqual(codes(country, { ...none, countryHeader: true }), []);
  assert.deepEqual(codes(country), []);
  assert.deepEqual(
    codes({ triggers: { delay: 1 } }, { ...none, countryHeader: false }),
    [],
  );
  // Part A's countries, read as a rule, warn too.
  assert.deepEqual(
    codes(
      { triggers: { countries: ["DE"] } },
      { ...none, countryHeader: false },
    ),
    ["country-unknown"],
  );
});

test("only a banner set to open as the page opens, and nothing else, keeps its room", () => {
  const top = { kind: "banner", position: "top", banner: { push: true } };
  assert.ok(
    overlayOpensOnlyOnLoad(settings({ ...top, triggers: { load: true } })),
  );
  // A link or an anchor click doesn't open it by itself: still only the page.
  assert.ok(
    overlayOpensOnlyOnLoad(
      settings({ ...top, triggers: { load: true, click: "deal" } }),
    ),
  );
  for (const more of [
    { exitIntent: true },
    { delay: 3 },
    { scroll: 50 },
    { view: "pricing" },
    { idle: 20 },
    { visitPages: 2 },
    { siteTime: 60 },
    { afterForm: "form-1" },
    { countries: ["DE"] },
  ])
    assert.ok(
      !overlayOpensOnlyOnLoad(
        settings({ ...top, triggers: { load: true, ...more } }),
      ),
      JSON.stringify(more),
    );
  assert.ok(
    !overlayOpensOnlyOnLoad(settings({ ...top, triggers: { delay: 1 } })),
  );
});

test("on a phone, coming back to the tab after a quick look elsewhere isn't heading to leave", () => {
  assert.ok(!isTabReturnExitIntent(0));
  // Copying a one-time code from another app.
  assert.ok(!isTabReturnExitIntent(6_000));
  assert.ok(isTabReturnExitIntent(10_000));
  assert.ok(isTabReturnExitIntent(120_000));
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
  const names = (contents: unknown[], slug = "about") =>
    carriedOverlays(rows, slug, contents).map((overlay) => overlay.name);
  // The offer shows itself everywhere (but pricing); its link brings the
  // signup, and the signup's (sorted before it) brings the terms.
  assert.deepEqual(names([]).sort(), ["a-terms", "b-offer", "c-signup"]);
  assert.deepEqual(names([], "pricing"), []);
  assert.deepEqual(
    carriedOverlays(rows, "about", [])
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

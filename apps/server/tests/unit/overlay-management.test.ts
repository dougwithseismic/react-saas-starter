import assert from "node:assert/strict";
import test from "node:test";
import {
  filterOverlays,
  type OverlayResults,
  type OverlaySummary,
  overlayGoalOf,
  overlayHref,
  overlayNamesIn,
  overlayRelinked,
  overlayResultsCsv,
  overlaySettingsSchema,
  overlayStatusOf,
  overlayTeaserContent,
  overlayTeaserText,
  overlayWithPause,
  type SerializedTree,
  wrapChildrenInSplitTest,
} from "@repo/contracts";
import type { AuditAlso } from "../../src/lib/context.js";
import { overlayTools } from "../../src/modules/agent-tools/overlay-tools.js";
import { auditAgentToolWrites } from "../../src/modules/audit/agent-tools.js";
import type { Audit } from "../../src/modules/audit/service.js";
import type { Overlays } from "../../src/modules/overlays/service.js";
import {
  carriedOverlays,
  keepOverlayPause,
  overlayByName,
} from "../../src/modules/overlays/site.js";
import type { Pages } from "../../src/modules/pages/service.js";

// Managing overlays (PRD 88, part C): statuses, filters, goals, pause,
// renaming links, Test it, results as CSV, teasers and the agent tools.

const settings = (input: object = {}) => overlaySettingsSchema.parse(input);

function overlay(input: Partial<OverlaySummary> = {}): OverlaySummary {
  return {
    id: "o1",
    name: "spring-sale",
    title: "Spring sale",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null,
    updatedAt: "2026-11-01T00:00:00.000Z",
    settings: settings(),
    scheduledAt: null,
    goal: "announce",
    week: { shows: 0, conversions: 0 },
    ...input,
  };
}

test("an overlay is Live, Paused, Scheduled or a Draft", () => {
  assert.equal(overlayStatusOf(overlay()), "draft");
  assert.equal(
    overlayStatusOf(overlay({ scheduledAt: "2026-12-01T09:00:00.000Z" })),
    "scheduled",
  );
  assert.equal(overlayStatusOf(overlay({ status: "published" })), "live");
  assert.equal(
    overlayStatusOf(
      overlay({ status: "published", settings: settings({ paused: true }) }),
    ),
    "paused",
  );
  // Pausing defaults: off, and links still open it.
  assert.equal(settings().paused, false);
  assert.equal(settings().pausedLinks, "open");
  assert.deepEqual(settings().teaser, { on: false, position: "bottom-left" });
});

test("the list filters by status, kind, goal and words, and sorts", () => {
  const list = [
    overlay({
      id: "a",
      title: "Banner",
      settings: settings({ kind: "banner", position: "top" }),
    }),
    overlay({
      id: "b",
      title: "Newsletter",
      name: "join",
      status: "published",
      goal: "list",
      updatedAt: "2026-11-03T00:00:00.000Z",
      week: { shows: 100, conversions: 5 },
    }),
    overlay({
      id: "c",
      title: "Exit offer",
      status: "published",
      settings: settings({ paused: true }),
      goal: "convert",
      updatedAt: "2026-11-02T00:00:00.000Z",
      week: { shows: 10, conversions: 2 },
    }),
  ];
  const ids = (filter: Parameters<typeof filterOverlays>[1]) =>
    filterOverlays(list, filter).map((item) => item.id);
  assert.deepEqual(ids({}), ["a", "b", "c"]);
  assert.deepEqual(ids({ status: "live" }), ["b"]);
  assert.deepEqual(ids({ status: "paused" }), ["c"]);
  assert.deepEqual(ids({ kind: "banner" }), ["a"]);
  assert.deepEqual(ids({ goal: "list" }), ["b"]);
  assert.deepEqual(ids({ q: "JOIN" }), ["b"]);
  assert.deepEqual(ids({ q: "offer" }), ["c"]);
  assert.deepEqual(ids({ sort: "shows" }), ["b", "c", "a"]);
  assert.deepEqual(ids({ sort: "rate" }), ["c", "b", "a"]);
  assert.deepEqual(ids({ sort: "edited" }), ["b", "c", "a"]);
  assert.deepEqual(ids({ sort: "name" }), ["a", "c", "b"]);
});

test("an overlay's goal comes from what's in it", () => {
  const node = (resolvedName: string, props: object) => ({
    type: { resolvedName },
    props,
  });
  const email = new Set(["f-email"]);
  assert.equal(
    overlayGoalOf({ a: node("Text", { text: "Hi" }) }, email),
    "announce",
  );
  assert.equal(
    overlayGoalOf({ a: node("Button", { href: "/pricing" }) }, email),
    "convert",
  );
  // A close link or a link to another overlay isn't a conversion.
  assert.equal(
    overlayGoalOf(
      {
        a: node("Button", { href: "#close" }),
        b: node("Button", { href: overlayHref("other") }),
      },
      email,
    ),
    "announce",
  );
  assert.equal(
    overlayGoalOf({ a: node("Form", { formId: "f-email" }) }, email),
    "list",
  );
  assert.equal(
    overlayGoalOf({ a: node("Form", { formId: "f-survey" }) }, email),
    "ask",
  );
});

test("pause is kept when an older editor saves, and only for overlays", () => {
  const content = {
    ROOT: { props: { overlay: settings({ paused: false }) }, nodes: [] },
  };
  const stored = settings({ paused: true, pausedLinks: "off" });
  const kept = keepOverlayPause("overlays/sale", stored, content) as {
    ROOT: { props: { overlay: { paused: boolean; pausedLinks: string } } };
  };
  assert.equal(kept.ROOT.props.overlay.paused, true);
  assert.equal(kept.ROOT.props.overlay.pausedLinks, "off");
  assert.equal(keepOverlayPause("pricing", stored, content), content);
  // Without settings there's nothing to pause.
  const bare = { ROOT: { props: {}, nodes: [] } };
  assert.equal(
    overlayWithPause(bare, { paused: true, pausedLinks: "open" }),
    bare,
  );
});

test("paused overlays stop opening by themselves; links follow the choice", () => {
  const row = (
    name: string,
    overlaySettings: object,
  ): Parameters<typeof carriedOverlays>[0][number] => ({
    id: name,
    slug: `overlays/${name}`,
    published: {
      title: name,
      description: "",
      content: {
        ROOT: {
          type: { resolvedName: "Page" },
          isCanvas: true,
          props: {
            overlay: settings({ triggers: { delay: 5 }, ...overlaySettings }),
          },
          nodes: [],
        },
      },
    },
  });
  const link = { cta: { props: { href: overlayHref("open") } } };
  const linkOff = { cta: { props: { href: overlayHref("off") } } };
  const rows = [
    row("live", {}),
    row("open", { paused: true, pausedLinks: "open" }),
    row("off", { paused: true, pausedLinks: "off" }),
  ];
  const carried = (contents: unknown[]) =>
    carriedOverlays(rows, "pricing", contents).map((item) => [
      item.name,
      item.targeted,
    ]);
  assert.deepEqual(carried([]), [["live", true]]);
  assert.deepEqual(carried([link, linkOff]), [
    ["live", true],
    ["open", false],
  ]);
  assert.equal(overlayByName(rows, "open", [])?.name, "open");
  assert.equal(overlayByName(rows, "off", []), null);
});

test("renaming rewrites every link to the old name, and only those", () => {
  const content = {
    ROOT: { nodes: ["a", "b", "c"] },
    a: { props: { href: overlayHref("sale") } },
    b: { props: { href: overlayHref("other") } },
    c: { props: { items: [{ href: overlayHref("sale") }] } },
  };
  const result = overlayRelinked(content, "sale", "spring-sale");
  assert.equal(result.changed, true);
  assert.deepEqual([...overlayNamesIn([result.content])].sort(), [
    "other",
    "spring-sale",
  ]);
  const same = overlayRelinked(content, "nothing", "x");
  assert.equal(same.changed, false);
  assert.equal(same.content, content);
});

test("Test it wraps an overlay's layers in a two-arm split test", () => {
  const tree = {
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      nodes: ["title", "box"],
      linkedNodes: { teaser: "tab" },
    },
    title: {
      type: { resolvedName: "Text" },
      props: { text: "Hi" },
      nodes: [],
      parent: "ROOT",
    },
    box: {
      type: { resolvedName: "Stack" },
      isCanvas: true,
      props: {},
      nodes: ["cta"],
      parent: "ROOT",
    },
    cta: {
      type: { resolvedName: "Button" },
      props: { label: "Go" },
      nodes: [],
      parent: "box",
    },
    tab: {
      type: { resolvedName: "Stack" },
      isCanvas: true,
      props: {},
      nodes: [],
      parent: "ROOT",
    },
  } as unknown as SerializedTree;
  let n = 0;
  const { tree: next, splitId } = wrapChildrenInSplitTest(
    tree,
    "ROOT",
    {
      id: "exp1",
      arms: [
        { key: "a", name: "Control" },
        { key: "b", name: "Variant B" },
      ],
    },
    () => `id${++n}`,
  );
  const root = next.ROOT as unknown as {
    nodes: string[];
    linkedNodes: Record<string, string>;
  };
  assert.deepEqual(root.nodes, [splitId]);
  // The teaser isn't part of the test.
  assert.deepEqual(root.linkedNodes, { teaser: "tab" });
  const split = next[splitId] as unknown as {
    linkedNodes: Record<string, string>;
    props: { experimentId: string };
  };
  assert.equal(split.props.experimentId, "exp1");
  const armA = next[split.linkedNodes["arm-a"] ?? ""] as unknown as {
    nodes: string[];
  };
  const armB = next[split.linkedNodes["arm-b"] ?? ""] as unknown as {
    nodes: string[];
  };
  assert.deepEqual(armA.nodes, ["title", "box"]);
  assert.equal(armB.nodes.length, 2);
  assert.ok(!armB.nodes.includes("title"));
  const boxCopy = next[armB.nodes[1] ?? ""] as unknown as { nodes: string[] };
  assert.notDeepEqual(boxCopy.nodes, ["cta"]);
  assert.throws(
    () =>
      wrapChildrenInSplitTest(next, "ROOT", {
        id: "exp2",
        arms: [
          { key: "a", name: "Control" },
          { key: "b", name: "B" },
        ],
      }),
    /split test already/,
  );
  assert.throws(
    () =>
      wrapChildrenInSplitTest(
        { ROOT: { ...tree.ROOT, nodes: [] } } as unknown as SerializedTree,
        "ROOT",
        { id: "x", arms: [] },
      ),
    /Add something/,
  );
});

test("results export as CSV, safe to open in a spreadsheet", () => {
  const results: OverlayResults = {
    id: "o1",
    title: "Sale",
    name: "sale",
    days: 7,
    totals: { shows: 4, closes: 1, conversions: 1, rate: 0.25 },
    daily: [{ day: "2026-11-30", shows: 4, closes: 1, conversions: 1 }],
    triggers: [{ key: "delay", shows: 4, conversions: 1 }],
    pages: [{ key: "=HYPERLINK(1)", shows: 4, conversions: 1 }],
    devices: [{ key: null, shows: 4, conversions: 1 }],
    // Visitors post these to /api/events: a carriage return or a tab
    // before a formula must not run either.
    sources: [
      { key: "ok\r=1+2", shows: 2, conversions: 0 },
      { key: '\t=HYPERLINK("https://example.test")', shows: 1, conversions: 0 },
    ],
    closes: [
      { how: "button", closes: 1 },
      { how: "\r@SUM(1)", closes: 1 },
    ],
    forms: [],
  };
  const csv = overlayResultsCsv(results);
  // A value with a carriage return is quoted, so it stays one cell.
  assert.ok(csv.includes('Source,"ok\r=1+2",2,,0,0.0\r\n'));
  assert.ok(
    csv.includes(
      'Source,"\'\t=HYPERLINK(""https://example.test"")",1,,0,0.0\r\n',
    ),
  );
  assert.ok(csv.includes('Closed by,"\'\r@SUM(1)",,1,,\r\n'));
  const lines = csv.split("\r\n");
  assert.equal(
    lines[0],
    "Split,Value,Shows,Closes,Conversions,Conversion rate %",
  );
  assert.equal(lines[1], "Day,2026-11-30,4,1,1,25.0");
  assert.equal(lines[2], "Total,Last 7 days,4,1,1,25.0");
  assert.ok(lines.includes("Page,'=HYPERLINK(1),4,,1,25.0"));
  assert.ok(lines.includes("Device,(unknown),4,,1,25.0"));
  assert.ok(lines.includes("Closed by,button,,1,,"));
});

test("a teaser is its own canvas, drawn on its own and named by its words", () => {
  const content = {
    ROOT: {
      type: { resolvedName: "Page" },
      props: { background: "#fff", style: { padding: 4 }, overlay: {} },
      nodes: ["title"],
      linkedNodes: { teaser: "tab" },
    },
    title: { props: { text: "Big offer" }, nodes: [], parent: "ROOT" },
    tab: { props: {}, nodes: ["label"], parent: "ROOT" },
    label: { props: { text: "**10%** off" }, nodes: [], parent: "tab" },
  };
  const teaser = overlayTeaserContent(content) as unknown as Record<
    string,
    { nodes?: string[]; props?: Record<string, unknown> }
  >;
  assert.deepEqual(teaser.ROOT?.nodes, ["tab"]);
  assert.equal(teaser.ROOT?.props?.background, "transparent");
  assert.equal(teaser.title, undefined);
  assert.ok(teaser.label);
  assert.equal(overlayTeaserText(content), "10% off");
  assert.equal(overlayTeaserContent({ ROOT: { nodes: [] } }), null);
  assert.equal(overlayTeaserText({ ROOT: { nodes: [] } }), "");
});

test("agents change a draft's settings, never its pause", async () => {
  const content = {
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: { overlay: settings({ paused: true, triggers: { delay: 5 } }) },
      nodes: [],
      linkedNodes: {},
      parent: null,
      hidden: false,
      displayName: "Page",
      custom: {},
    },
  };
  let saved: Record<string, unknown> | null = null;
  const pages = {
    get: async (id: string) => {
      if (id !== "o1") throw new Error("missing");
      return { id, slug: "overlays/sale", content } as never;
    },
    update: async (
      _actor: string,
      id: string,
      input: { content?: unknown },
    ) => {
      saved = input.content as Record<string, unknown>;
      return { id } as never;
    },
  } as unknown as Pick<Pages, "get" | "update">;
  const overlays = {
    summary: async () => overlay({ id: "o1" }),
  } as unknown as Overlays;
  const tool = overlayTools({ overlays, pages }).find(
    (item) => item.name === "update_overlay_settings",
  );
  assert.ok(tool);
  const context = { session: { user: { id: "u1" } }, headers: new Headers() };
  const call = (input: unknown) =>
    tool.handler(tool.input.parse(input), context as never);
  await assert.rejects(
    call({ pageId: "o1", settings: { paused: false } }),
    /a person pauses/,
  );
  await assert.rejects(
    call({ pageId: "o1", settings: { colour: "red" } }),
    /no setting "colour"/,
  );
  await assert.rejects(
    call({ pageId: "o1", settings: { width: 10 } }),
    /width: Make it at least/,
  );
  await assert.rejects(
    call({ pageId: "missing", settings: { width: 500 } }),
    /no overlay with that id/,
  );
  await call({
    pageId: "o1",
    settings: { triggers: { scroll: 50 }, width: 520 },
  });
  const next = (
    saved as unknown as {
      ROOT: { props: { overlay: ReturnType<typeof settings> } };
    }
  ).ROOT.props.overlay;
  assert.equal(next.width, 520);
  // Only the keys sent change inside an object.
  assert.equal(next.triggers.scroll, 50);
  assert.equal(next.triggers.delay, 5);
  assert.equal(next.paused, true);
});

test("an agent's new overlay is marked and its draft form audited, as the route's is", async () => {
  let options: Parameters<Overlays["create"]>[2];
  const overlays = {
    create: async (
      _actor: string,
      _input: unknown,
      given: Parameters<Overlays["create"]>[2],
    ) => {
      options = given;
      given?.madeForm?.({ id: "f1", name: "Newsletter" });
      return overlay({ id: "o2", title: "Newsletter" });
    },
  } as unknown as Overlays;
  const tool = overlayTools({
    overlays,
    pages: {} as Pick<Pages, "get" | "update">,
  }).find((item) => item.name === "create_overlay");
  assert.ok(tool);
  const also: AuditAlso[] = [];
  await tool.handler(tool.input.parse({ starter: "newsletter" }), {
    session: { user: { id: "u1" } },
    headers: new Headers(),
    auditAlso: (entry: AuditAlso) => also.push(entry),
  } as never);
  assert.equal(options?.byAgent, true);
  assert.deepEqual(also, [
    {
      action: "form.created",
      targetType: "form",
      targetId: "f1",
      targetLabel: "Newsletter",
      details: { name: "Newsletter", for: "overlay" },
    },
  ]);

  // The audit log records the call and its other entries, by the same actor.
  const recorded: Array<Record<string, unknown>> = [];
  await auditAgentToolWrites({
    record: async (entry: Record<string, unknown>) => {
      recorded.push(entry);
    },
  } as unknown as Audit)({
    tool: "create_overlay",
    session: { user: { id: "u1", email: "agent@example.test" } } as never,
    input: { starter: "newsletter" },
    source: "mcp",
    headers: new Headers(),
    also,
  });
  assert.deepEqual(
    recorded.map((entry) => [entry.action, entry.targetId, entry.actorId]),
    [
      ["agent_tool.called", "create_overlay", "u1"],
      ["form.created", "f1", "u1"],
    ],
  );
  assert.deepEqual(recorded[1]?.details, {
    name: "Newsletter",
    for: "overlay",
    source: "mcp",
  });
});

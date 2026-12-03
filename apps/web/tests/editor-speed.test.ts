// The page editor's layer work (PRD 77, part A): copied layers in and out
// of the clipboard (from this site and others), where a paste lands, locks,
// names, what a drag in Layers carries, grouping, moving, the marquee, the
// zoom steps and the shortcut table. All plain data: no editor needed.
import {
  type ComponentData,
  pageLimits,
  starterPageContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  absoluteMedia,
  clipLimit,
  type Layers,
  layersForSite,
  layersFromHtml,
  layersHtml,
  layersText,
  layersType,
  parseLayers,
  pasteIssue,
  pickLayers,
  readClip,
  readLayers,
  remapLayers,
  type SavedLayer,
  textLayers,
  withPlain,
  writeLayers,
} from "../src/features/editor/clipboard";
import { givenName } from "../src/features/editor/icons";
import {
  type Box,
  childrenOf,
  dragSet,
  dropsInto,
  edgeScroll,
  groupInto,
  layerName,
  lockedAt,
  marqueePick,
  moveAmongSiblings,
  pasteTargets,
  stepZoom,
  type Tree,
  type TreeNode,
  tidySelection,
  treeOf,
  ungroupFrom,
  wheelZoom,
} from "../src/features/editor/layer-ops";
import {
  keyLabels,
  shortcutFor,
  shortcutText,
} from "../src/features/editor/shortcuts";

const content = () =>
  structuredClone(starterPageContent("Hello")) as unknown as Record<
    string,
    SavedLayer
  >;

// A page with two sections; the second holds a stack of two texts.
function tree(): Record<string, TreeNode> {
  return {
    ROOT: { parent: null, nodes: ["one", "two"] },
    one: { parent: "ROOT", nodes: ["a", "b", "c"] },
    a: { parent: "one", nodes: [] },
    b: { parent: "one", nodes: [] },
    c: { parent: "one", nodes: [] },
    two: { parent: "ROOT", nodes: ["stack"] },
    stack: { parent: "two", nodes: ["x", "y"] },
    x: { parent: "stack", nodes: [] },
    y: { parent: "stack", nodes: [] },
  };
}
const canvases = new Set(["ROOT", "one", "two", "stack"]);
const isCanvas = (id: string) => canvases.has(id);

const context = {
  overlay: false,
  samePage: false,
  experiments: new Set<string>(),
  count: 10,
  verb: "pasted",
};

/** A clipboard event's data, as a browser hands it over. */
function transfer(): DataTransfer {
  const data = new Map<string, string>();
  return {
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? "",
    get types() {
      return [...data.keys()];
    },
  } as unknown as DataTransfer;
}

describe("copied layers", () => {
  it("carry a component's instances as plain layers too, for a site without it", () => {
    const layer = (
      resolvedName: string,
      props: Record<string, unknown>,
      parent: string | null,
      nodes: string[] = [],
    ): SavedLayer => ({
      type: { resolvedName },
      isCanvas: nodes.length > 0 || resolvedName === "Page",
      props,
      displayName: resolvedName,
      custom: {},
      hidden: false,
      nodes,
      linkedNodes: {},
      parent,
    });
    const stat = {
      tree: {
        ROOT: layer("Page", {}, null, ["card"]),
        card: layer("Stack", {}, "ROOT", ["value"]),
        value: layer("Text", { text: "20%", tag: "p" }, "card"),
      },
      props: [
        {
          key: "value",
          label: "Value",
          kind: "text",
          layer: "value",
          prop: "text",
        },
      ],
      variants: [],
    } as unknown as ComponentData;
    const page = content();
    page.stat = layer(
      "ComponentInstance",
      { component: "cmp_stat", values: { value: "35%" }, overrides: [] },
      "hero",
    );
    page.hero?.nodes.push("stat");
    const copied = withPlain(
      pickLayers(page, ["heading", "stat"], "page-1"),
      new Map([["cmp_stat", stat]]),
    );
    // Read back from the clipboard, the plain copy comes along, checked.
    const read = parseLayers(JSON.parse(JSON.stringify(copied)));
    expect(read?.plain?.roots).toEqual(["heading", "stat"]);
    expect(read?.plain?.nodes.stat?.type.resolvedName).toBe("Stack");
    const text = Object.values(read?.plain?.nodes ?? {}).find(
      (each) => each.props.text === "35%",
    );
    expect(text?.parent).toBe("stat");
    // A site with the component keeps the instance; one without gets the
    // layers it looked like.
    const kept = layersForSite(read as Layers, (id) => id === "cmp_stat");
    expect(kept?.nodes.stat?.type.resolvedName).toBe("ComponentInstance");
    const plain = layersForSite(read as Layers, () => false);
    expect(plain?.nodes.stat?.type.resolvedName).toBe("Stack");
    expect(plain?.plain).toBeUndefined();
    expect(plain?.source.pageId).toBe("page-1");
    // Without a plain copy there's nothing to paste there.
    expect(
      layersForSite({ ...copied, plain: undefined }, () => false),
    ).toBeNull();
    // Layers without instances carry no second copy.
    expect(
      withPlain(pickLayers(content(), ["hero"], "page-1"), new Map()).plain,
    ).toBeUndefined();
  });

  it("pick the layers with everything inside them, cut loose from the page", () => {
    const layers = pickLayers(content(), ["hero"], "page-1");
    expect(layers.roots).toEqual(["hero"]);
    expect(Object.keys(layers.nodes).sort()).toEqual(
      ["cta", "heading", "hero", "intro"].sort(),
    );
    expect(layers.nodes.hero?.parent).toBeNull();
    expect(layers.nodes.heading?.parent).toBe("hero");
    expect(layers.source.pageId).toBe("page-1");
  });

  it("read back only when they pass the page's own checks", () => {
    const layers = pickLayers(content(), ["heading", "cta"], "page-1");
    expect(parseLayers(JSON.parse(JSON.stringify(layers)))).toEqual(layers);
    // Not ours, or not whole.
    expect(parseLayers("hello")).toBeNull();
    expect(parseLayers({ ...layers, v: 2 })).toBeNull();
    expect(parseLayers({ ...layers, roots: [] })).toBeNull();
    const orphan = structuredClone(layers);
    orphan.roots = ["heading"];
    expect(parseLayers(orphan)).toBeNull();
    const missing = pickLayers(content(), ["hero"], "page-1");
    delete missing.nodes.cta;
    expect(parseLayers(missing)).toBeNull();
    // A block the editor doesn't know.
    const unknown = structuredClone(layers);
    (unknown.nodes.heading as SavedLayer).type.resolvedName = "Script";
    expect(parseLayers(unknown)).toBeNull();
    // An unsafe link fails as it would in a saved page.
    const unsafe = structuredClone(layers);
    (unsafe.nodes.cta as SavedLayer).props.href = "javascript:alert(1)";
    expect(parseLayers(unsafe)).toBeNull();
    // A page's root never comes along.
    expect(
      parseLayers({ ...layers, nodes: { ...layers.nodes, ROOT: {} } }),
    ).toBeNull();
  });

  it("get fresh ids on paste, children, parents and linked canvases too", () => {
    const layers = pickLayers(content(), ["hero"], "page-1");
    (layers.nodes.heading as SavedLayer).custom = {
      locked: true,
      displayName: "Title",
    };
    (layers.nodes.hero as SavedLayer).linkedNodes = { slot: "intro" };
    (layers.nodes.hero as SavedLayer).nodes = ["heading", "cta"];
    let next = 0;
    const fresh = remapLayers(layers, () => `n${++next}`);
    const ids = Object.keys(fresh.nodes);
    expect(ids).toHaveLength(4);
    expect(ids.some((id) => id in layers.nodes)).toBe(false);
    const [root] = fresh.roots;
    const hero = fresh.nodes[root as string] as SavedLayer;
    expect(hero.parent).toBeNull();
    for (const child of [
      ...hero.nodes,
      ...Object.values(hero.linkedNodes ?? {}),
    ])
      expect(fresh.nodes[child]?.parent).toBe(root);
    const heading = Object.values(fresh.nodes).find(
      (node) => node.props.text === "Hello",
    );
    // A pasted copy is never locked; its name stays.
    expect(heading?.custom).toEqual({ displayName: "Title" });
    // The original is untouched.
    expect(layers.nodes.heading?.custom?.locked).toBe(true);
  });

  it("travel as HTML and plain text, across tabs and into other apps", () => {
    const layers = pickLayers(content(), ["hero"], "page-1");
    const html = layersHtml(layers);
    expect(layersFromHtml(html)).toEqual(layers);
    expect(layersFromHtml("<p>Just words</p>")).toBeNull();
    expect(layersText(layers)).toBe(
      "Hello\nSay who this page is for and what they can do here.\nGet started",
    );
    const data = transfer();
    writeLayers(data, layers);
    expect(data.types).toEqual([layersType, "text/html", "text/plain"]);
    expect(readLayers(data)).toEqual(layers);
    // HTML alone (Safari's clipboard API) still carries them.
    const htmlOnly = transfer();
    htmlOnly.setData("text/html", html);
    expect(readLayers(htmlOnly)).toEqual(layers);
    const words = transfer();
    words.setData("text/plain", "Hello");
    expect(readLayers(words)).toBeNull();
    expect(readLayers(transfer())).toBe("empty");
  });

  it("read back as layers first, then plain text, then nothing", () => {
    const layers = pickLayers(content(), ["hero"], "page-1");
    const data = transfer();
    writeLayers(data, layers);
    expect(readClip(data)).toEqual({ layers });
    const words = transfer();
    words.setData("text/html", "<p>From <b>a site</b></p>");
    words.setData("text/plain", "From a site");
    expect(readClip(words)).toEqual({ text: "From a site" });
    const blank = transfer();
    blank.setData("text/plain", " \n ");
    expect(readClip(blank)).toBe("empty");
    expect(readClip(transfer())).toBe("empty");
    const image = transfer();
    image.setData("Files", "");
    expect(readClip(image)).toBe("other");
  });

  it("are refused, with the reason, where the page can't take them", () => {
    const layers = pickLayers(content(), ["hero"], "page-1");
    expect(pasteIssue(layers, context)).toBeNull();
    const nav = structuredClone(layers);
    (nav.nodes.heading as SavedLayer).type.resolvedName = "SiteNav";
    expect(pasteIssue(nav, context)).toMatch(/header/);
    const arm = structuredClone(layers);
    (arm.nodes.hero as SavedLayer).type.resolvedName = "SplitArm";
    expect(pasteIssue(arm, context)).toMatch(/variant stays/);
    const test = structuredClone(layers);
    (test.nodes.hero as SavedLayer).type.resolvedName = "SplitTest";
    (test.nodes.hero as SavedLayer).props.experimentId = "exp-1";
    expect(pasteIssue(test, context)).toMatch(/experiment/);
    // Back on its own page, once it's gone from there (a cut), it may go.
    expect(pasteIssue(test, { ...context, samePage: true })).toBeNull();
    expect(
      pasteIssue(test, {
        ...context,
        samePage: true,
        experiments: new Set(["exp-1"]),
      }),
    ).toMatch(/experiment/);
    const close = structuredClone(layers);
    (close.nodes.cta as SavedLayer).props.href = "#close";
    expect(pasteIssue(close, context)).toMatch(/overlay/);
    expect(pasteIssue(close, { ...context, overlay: true })).toBeNull();
    expect(
      pasteIssue(layers, { ...context, count: pageLimits.nodes - 2 }),
    ).toMatch(String(pageLimits.nodes));
  });
});

describe("a clipboard from anywhere", () => {
  it("keeps a layer's given name and nothing else of its marks, and only a short string", () => {
    const raw = JSON.parse(
      JSON.stringify(pickLayers(content(), ["hero"], "page-1")),
    );
    // Another site could write anything into `custom`.
    raw.nodes.heading.custom = { displayName: {}, locked: true, script: "x" };
    raw.nodes.intro.custom = { displayName: "a".repeat(101) };
    raw.nodes.cta.custom = { displayName: "Sign up", section: "pricing" };
    raw.nodes.hero.extra = "not a layer's";
    raw.source.pageId = "p".repeat(500);
    const read = parseLayers(raw);
    expect(read?.nodes.heading?.custom).toEqual({});
    expect(read?.nodes.intro?.custom).toEqual({});
    expect(read?.nodes.cta?.custom).toEqual({ displayName: "Sign up" });
    expect(read?.nodes.hero).not.toHaveProperty("extra");
    expect(read?.source.pageId).toHaveLength(100);
    // A name that isn't a string never reaches a label.
    expect(
      givenName({ custom: { displayName: {} }, displayName: "Heading" }),
    ).toBe("Heading");
    expect(
      givenName({ custom: { displayName: "Title" }, displayName: "H" }),
    ).toBe("Title");
  });

  it("is never parsed past about 2 MB, as layers, HTML or text", () => {
    const layers = pickLayers(content(), ["hero"], "page-1");
    const json = transfer();
    json.setData(layersType, " ".repeat(clipLimit + 1));
    expect(readLayers(json)).toBe("large");
    expect(readClip(json)).toBe("large");
    const padded = layersHtml(layers) + " ".repeat(clipLimit);
    const html = transfer();
    html.setData("text/html", padded);
    expect(readLayers(html)).toBe("large");
    expect(layersFromHtml(padded)).toBeNull();
    // Big HTML that isn't layers is just text to paste.
    const page = transfer();
    page.setData("text/html", `<p>${"a".repeat(clipLimit)}</p>`);
    page.setData("text/plain", "Some words");
    expect(readClip(page)).toEqual({ text: "Some words" });
    expect(textLayers("a".repeat(clipLimit + 1))).toBe("long");
  });

  it("says which site it was copied on, and takes only a plain web origin", () => {
    const layers = pickLayers(
      content(),
      ["hero"],
      "page-1",
      "https://one.test",
    );
    expect(layers.source.origin).toBe("https://one.test");
    const read = (origin: unknown) =>
      parseLayers({ ...layers, source: { pageId: "page-1", origin } })?.source
        .origin;
    expect(read("https://one.test")).toBe("https://one.test");
    expect(read("javascript:alert(1)")).toBe("");
    expect(read("https://one.test/a/page")).toBe("");
    expect(read({})).toBe("");
    // Copies made before origins were noted still read.
    expect(read(undefined)).toBe("");
  });

  it("makes media paths full addresses on the site it came from", () => {
    const layers = pickLayers(
      content(),
      ["hero"],
      "page-1",
      "https://one.test",
    );
    (layers.nodes.cta as SavedLayer).props.href = "/media/m1/guide.pdf";
    (layers.nodes.intro as SavedLayer).props.text =
      "See ![chart](/media/m2/chart.png) or /pricing";
    const moved = absoluteMedia(layers, "https://two.test");
    expect(moved.nodes.cta?.props.href).toBe(
      "https://one.test/media/m1/guide.pdf",
    );
    expect(moved.nodes.intro?.props.text).toBe(
      "See ![chart](https://one.test/media/m2/chart.png) or /pricing",
    );
    // Still a page's layers, so the paste can take them.
    expect(parseLayers(moved)).not.toBeNull();
    // From this site, or from a copy that doesn't say, nothing changes.
    expect(absoluteMedia(layers, "https://one.test")).toBe(layers);
    const unsaid = { ...layers, source: { pageId: "page-1", origin: "" } };
    expect(absoluteMedia(unsaid, "https://two.test")).toBe(unsaid);
  });
});

describe("where a paste lands", () => {
  it("goes inside a selected container, then after it and its parents", () => {
    expect(
      pasteTargets(tree(), { anchor: "stack", pageLevel: false, isCanvas }),
    ).toEqual([
      { parent: "stack" },
      { parent: "two", index: 1 },
      { parent: "two" },
    ]);
  });

  it("goes next to a layer that isn't a container", () => {
    expect(
      pasteTargets(tree(), { anchor: "b", pageLevel: false, isCanvas })[0],
    ).toEqual({ parent: "one", index: 2 });
  });

  it("puts a copy next to the layer it came from, not inside it", () => {
    const targets = pasteTargets(tree(), {
      anchor: "stack",
      pageLevel: false,
      originals: new Set(["stack"]),
      isCanvas,
    });
    expect(targets[0]).toEqual({ parent: "two", index: 1 });
  });

  it("treats the last paste's copy as an original, so a second paste goes beside it", () => {
    // ⌘V over the stack made "copy" beside it; ⌘V again, with it selected.
    const pasted: Record<string, TreeNode> = {
      ...tree(),
      two: { parent: "ROOT", nodes: ["stack", "copy"] },
      copy: { parent: "two", nodes: [] },
    };
    const targets = pasteTargets(pasted, {
      anchor: "copy",
      pageLevel: false,
      originals: new Set(["stack", "copy"]),
      isCanvas: (id) => id === "copy" || isCanvas(id),
    });
    expect(targets[0]).toEqual({ parent: "two", index: 2 });
  });

  it("puts sections on the page, after the selection's section", () => {
    expect(
      pasteTargets(tree(), { anchor: "a", pageLevel: true, isCanvas }),
    ).toEqual([{ parent: "ROOT", index: 1 }]);
    expect(
      pasteTargets(tree(), { anchor: null, pageLevel: true, isCanvas }),
    ).toEqual([{ parent: "ROOT" }]);
  });

  it("with nothing selected, goes in the last section; loose only in an overlay", () => {
    expect(
      pasteTargets(tree(), { anchor: null, pageLevel: false, isCanvas }),
    ).toEqual([{ parent: "two" }]);
    expect(
      pasteTargets(tree(), {
        anchor: null,
        pageLevel: false,
        isCanvas,
        looseOnPage: true,
      }),
    ).toEqual([{ parent: "two" }, { parent: "ROOT" }]);
    const empty: Tree = { ROOT: { parent: null, nodes: [] } };
    expect(
      pasteTargets(empty, { anchor: null, pageLevel: false, isCanvas }),
    ).toEqual([{ parent: "ROOT" }]);
  });
});

describe("the selection", () => {
  it("is tidied to its outermost layers, in the order Layers shows", () => {
    expect(tidySelection(tree(), ["y", "a", "stack", "gone"])).toEqual([
      "a",
      "stack",
    ]);
  });

  it("moves among its siblings as a block, and stops at the ends", () => {
    expect(moveAmongSiblings(["a", "b", "c"], ["b", "c"], -1)).toEqual([
      "b",
      "c",
      "a",
    ]);
    expect(moveAmongSiblings(["a", "b", "c"], ["a"], 1)).toEqual([
      "b",
      "a",
      "c",
    ]);
    expect(moveAmongSiblings(["a", "b", "c"], ["a"], -1)).toBeNull();
    expect(moveAmongSiblings(["a", "b", "c"], ["c"], 1)).toBeNull();
    expect(moveAmongSiblings(["a", "b"], ["z"], 1)).toBeNull();
  });
});

describe("locks and names", () => {
  const locked = () => {
    const layers = tree();
    layers.stack = { ...layers.stack, custom: { locked: true } } as TreeNode;
    layers.two = { ...layers.two, custom: { locked: true } } as TreeNode;
    return layers;
  };

  it("find the outermost lock over a layer, walking up from it", () => {
    const layers = locked();
    const get = (id: string) => layers[id];
    expect(lockedAt(get, "x")).toBe("two");
    expect(lockedAt(get, "stack")).toBe("two");
    expect(lockedAt(get, "a")).toBeNull();
    expect(lockedAt(get, "missing")).toBeNull();
    // A loop in a bad tree ends.
    const looped: Tree = {
      ...layers,
      a: { parent: "b", nodes: [] },
      b: { parent: "a", nodes: [] },
    };
    expect(lockedAt((id) => looped[id], "a")).toBeNull();
  });

  it("are read from the editor's nodes as one plain tree", () => {
    const query = {
      getNodes: () => ({
        ROOT: { data: { parent: null, nodes: ["one"] } },
        one: { data: { parent: "ROOT", nodes: [], custom: { locked: true } } },
      }),
    };
    expect(treeOf(query)).toEqual({
      ROOT: { parent: null, nodes: ["one"] },
      one: { parent: "ROOT", nodes: [], custom: { locked: true } },
    });
  });

  it("keep a rename trimmed and to 100 characters; empty gives the block's name back", () => {
    expect(layerName("  Pricing  ")).toBe("Pricing");
    expect(layerName("a".repeat(150))).toHaveLength(100);
    expect(layerName("   ")).toBeNull();
    expect(layerName("")).toBeNull();
  });
});

describe("a drag in Layers", () => {
  it("carries the selection when a selected row is grabbed, in Layers' order", () => {
    expect(dragSet(tree(), "c", ["c", "a"], () => false)).toEqual(["a", "c"]);
    // A layer and one inside it: the outer one carries both.
    expect(dragSet(tree(), "x", ["stack", "x"], () => false)).toEqual([
      "stack",
    ]);
  });

  it("carries only the grabbed row when it isn't selected", () => {
    expect(dragSet(tree(), "b", ["a", "c"], () => false)).toEqual(["b"]);
  });

  it("leaves locked layers where they are", () => {
    expect(dragSet(tree(), "a", ["a", "b", "x"], (id) => id === "b")).toEqual([
      "a",
      "x",
    ]);
  });

  it("never drops layers into one of themselves", () => {
    expect(dropsInto(tree(), ["one", "stack"], "two")).toBe(true);
    expect(dropsInto(tree(), ["one", "stack"], "stack")).toBe(false);
    expect(dropsInto(tree(), ["two"], "stack")).toBe(false);
    expect(dropsInto(tree(), ["a"], "ROOT")).toBe(true);
  });
});

describe("group and ungroup", () => {
  it("wrap layers in a stack where the first was, and put them back", () => {
    const nodes = tree();
    // The editor adds the new stack where the first layer was.
    nodes.one?.nodes.splice(1, 0, "group");
    nodes.group = { parent: "one", nodes: [] };
    const get = (id: string) => nodes[id];
    expect(groupInto(get, ["c", "b"], "group")).toEqual(["b", "c"]);
    expect(nodes.one?.nodes).toEqual(["a", "group"]);
    expect(nodes.group).toEqual({ parent: "one", nodes: ["b", "c"] });
    expect(nodes.b?.parent).toBe("group");
    expect(ungroupFrom(get, "group")).toEqual(["b", "c"]);
    expect(nodes.one?.nodes).toEqual(["a", "b", "c"]);
    expect(nodes.c?.parent).toBe("one");
    expect(nodes.group?.nodes).toEqual([]);
  });

  it("keep gaps between the grouped layers' siblings", () => {
    const nodes = tree();
    nodes.one?.nodes.splice(0, 0, "group");
    nodes.group = { parent: "one", nodes: [] };
    groupInto((id) => nodes[id], ["a", "c"], "group");
    expect(nodes.one?.nodes).toEqual(["group", "b"]);
    expect(nodes.group?.nodes).toEqual(["a", "c"]);
  });

  it("refuse layers that don't share a parent", () => {
    const nodes = tree();
    nodes.group = { parent: "one", nodes: [] };
    expect(() => groupInto((id) => nodes[id], ["a", "x"], "group")).toThrow();
  });
});

describe("the marquee", () => {
  const boxes: Record<string, Box> = {
    one: { left: 0, top: 0, right: 100, bottom: 100 },
    a: { left: 10, top: 10, right: 90, bottom: 30 },
    b: { left: 10, top: 40, right: 90, bottom: 60 },
    c: { left: 10, top: 70, right: 90, bottom: 90 },
    two: { left: 0, top: 100, right: 100, bottom: 200 },
    stack: { left: 10, top: 110, right: 90, bottom: 190 },
    x: { left: 20, top: 120, right: 80, bottom: 140 },
    y: { left: 20, top: 160, right: 80, bottom: 180 },
  };
  const pick = (rect: Box) =>
    marqueePick(
      "ROOT",
      (id) => childrenOf(tree(), id),
      (id) => boxes[id] ?? null,
      rect,
    );

  it("picks layers inside one section, the deepest parent it fits in", () => {
    expect(pick({ left: 0, top: 35, right: 50, bottom: 95 })).toEqual([
      "b",
      "c",
    ]);
    expect(pick({ left: 25, top: 125, right: 30, bottom: 170 })).toEqual([
      "x",
      "y",
    ]);
  });

  it("picks whole sections when it crosses them", () => {
    expect(pick({ left: 5, top: 50, right: 50, bottom: 150 })).toEqual([
      "one",
      "two",
    ]);
  });

  it("leaves out what it can't pick", () => {
    expect(
      marqueePick(
        "ROOT",
        (id) => childrenOf(tree(), id),
        (id) => (id === "c" ? null : (boxes[id] ?? null)),
        { left: 0, top: 35, right: 50, bottom: 95 },
      ),
    ).toEqual(["b"]);
  });

  it("scrolls the canvas near its sides, faster nearer and past them", () => {
    // A canvas from 100 to 900 across.
    expect(edgeScroll(500, 100, 900)).toBe(0);
    expect(edgeScroll(132, 100, 900)).toBe(0);
    expect(edgeScroll(131, 100, 900)).toBe(-1);
    expect(edgeScroll(100, 100, 900)).toBe(-11);
    expect(edgeScroll(880, 100, 900)).toBe(4);
    expect(edgeScroll(2000, 100, 900)).toBe(24);
    expect(edgeScroll(-500, 100, 900)).toBe(-24);
  });
});

describe("zoom", () => {
  it("steps through the levels from any zoom, fit's included", () => {
    expect(stepZoom(100, 1)).toBe(150);
    expect(stepZoom(100, -1)).toBe(75);
    expect(stepZoom(37.4, 1)).toBe(50);
    expect(stepZoom(37.4, -1)).toBe(25);
    expect(stepZoom(400, 1)).toBe(400);
    expect(stepZoom(10, -1)).toBe(10);
  });

  it("zooms smoothly with the wheel, in at a scroll up, within its range", () => {
    expect(wheelZoom(100, -10)).toBeGreaterThan(100);
    expect(wheelZoom(100, 10)).toBeLessThan(100);
    expect(wheelZoom(100, -1000)).toBeCloseTo(100 * Math.exp(0.4));
    expect(wheelZoom(10, 500)).toBe(10);
    expect(wheelZoom(400, -500)).toBe(400);
    // Small pinch steps still add up at low zoom.
    let zoom = 10;
    for (let step = 0; step < 20; step++) zoom = wheelZoom(zoom, -2);
    expect(zoom).toBeGreaterThan(14);
  });
});

describe("shortcuts", () => {
  const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);
  it("read the keys the same with ⌘ or Ctrl", () => {
    expect(shortcutFor(key({ key: "c", metaKey: true }))).toBe("copy");
    expect(shortcutFor(key({ key: "v", ctrlKey: true }))).toBe("paste");
    expect(shortcutFor(key({ key: "d", metaKey: true }))).toBe("duplicate");
    expect(shortcutFor(key({ key: "z", metaKey: true, shiftKey: true }))).toBe(
      "redo",
    );
    expect(shortcutFor(key({ key: "k", ctrlKey: true }))).toBe("palette");
    expect(shortcutFor(key({ key: "L", metaKey: true, shiftKey: true }))).toBe(
      "lock",
    );
  });

  it("go by the letter typed, not where the key sits", () => {
    // German: Y sits where an English keyboard has Z, so Ctrl+Y isn't undo.
    expect(shortcutFor(key({ key: "y", code: "KeyZ", ctrlKey: true }))).toBe(
      null,
    );
    expect(shortcutFor(key({ key: "z", code: "KeyY", ctrlKey: true }))).toBe(
      "undo",
    );
    // Dvorak: C is where an English keyboard has I.
    expect(shortcutFor(key({ key: "c", code: "KeyI", metaKey: true }))).toBe(
      "copy",
    );
    expect(shortcutFor(key({ key: "j", code: "KeyC", metaKey: true }))).toBe(
      null,
    );
    // A layout without Latin letters goes by place: Cyrillic я is on Z.
    expect(shortcutFor(key({ key: "я", code: "KeyZ", ctrlKey: true }))).toBe(
      "undo",
    );
    expect(shortcutFor(key({ key: "м", code: "KeyV", metaKey: true }))).toBe(
      "paste",
    );
  });

  it("match ⌥ keys by position, as ⌥ changes the letter on a Mac", () => {
    expect(
      shortcutFor(key({ key: "©", code: "KeyG", metaKey: true, altKey: true })),
    ).toBe("group");
    expect(
      shortcutFor(
        key({
          key: "˝",
          code: "KeyG",
          metaKey: true,
          altKey: true,
          shiftKey: true,
        }),
      ),
    ).toBe("ungroup");
    expect(shortcutFor(key({ key: "ArrowUp", altKey: true }))).toBe("moveUp");
  });

  it("zoom with the keys the browser zooms with", () => {
    expect(shortcutFor(key({ key: "=", code: "Equal", metaKey: true }))).toBe(
      "zoomIn",
    );
    expect(
      shortcutFor(
        key({ key: "+", code: "Equal", metaKey: true, shiftKey: true }),
      ),
    ).toBe("zoomIn");
    expect(shortcutFor(key({ key: "-", metaKey: true }))).toBe("zoomOut");
    expect(shortcutFor(key({ key: "0", ctrlKey: true }))).toBe("zoomFit");
    expect(shortcutFor(key({ key: "1", metaKey: true }))).toBe("zoom100");
  });

  it("move the selection with plain keys, and leave typing keys alone", () => {
    expect(shortcutFor(key({ key: "ArrowDown" }))).toBe("selectNext");
    expect(shortcutFor(key({ key: "Enter" }))).toBe("selectChild");
    expect(shortcutFor(key({ key: "Escape" }))).toBe("selectParent");
    expect(shortcutFor(key({ key: "Backspace" }))).toBe("delete");
    expect(shortcutFor(key({ key: "?", shiftKey: true }))).toBe("sheet");
    expect(shortcutFor(key({ key: "a" }))).toBeNull();
    expect(shortcutFor(key({ key: "ArrowDown", shiftKey: true }))).toBeNull();
  });

  it("show ⌘ on a Mac and Ctrl elsewhere", () => {
    expect(keyLabels(["alt", "shift", "mod", "G"], true)).toEqual(["⌥⇧⌘G"]);
    expect(keyLabels(["alt", "shift", "mod", "G"], false)).toEqual([
      "Ctrl",
      "Alt",
      "Shift",
      "G",
    ]);
    expect(shortcutText("lock", false)).toBe("Ctrl+Shift+L");
    expect(shortcutText("copy", true)).toBe("⌘C");
    expect(shortcutText("copy", false)).toBe("Ctrl+C");
    expect(shortcutText("delete", false)).toBe("Delete");
  });

  it("keep a symbol apart from Ctrl, so zoom never reads Ctrl++", () => {
    expect(shortcutText("zoomIn", false)).toBe("Ctrl +");
    expect(shortcutText("zoomOut", false)).toBe("Ctrl −");
    expect(shortcutText("zoomFit", false)).toBe("Ctrl 0");
    expect(shortcutText("zoom100", false)).toBe("Ctrl 1");
    expect(shortcutText("moveUp", false)).toBe("Alt ↑");
    expect(shortcutText("zoomIn", true)).toBe("⌘+");
    expect(shortcutText("zoomOut", true)).toBe("⌘−");
    expect(keyLabels(["mod", "-"], false)).toEqual(["Ctrl", "−"]);
  });
});

describe("pasted text", () => {
  it("becomes one Text layer, its lines and paragraphs kept", () => {
    const layers = textLayers(
      "First line  \r\nsecond line\r\n\r\n\r\n\r\nA new paragraph\u0007\n",
    );
    if (typeof layers === "string") throw new Error(layers);
    expect(layers.roots).toHaveLength(1);
    const [node] = Object.values(layers.nodes);
    expect(node?.type.resolvedName).toBe("Text");
    expect(node?.props).toEqual({
      text: "First line\nsecond line\n\nA new paragraph",
      preset: "body",
      tag: "p",
    });
    // From no page, so nothing on this one is taken for it.
    expect(layers.source.pageId).toBe("");
    expect(pasteIssue(layers, context)).toBeNull();
  });

  it("is refused when blank or longer than a Text layer holds", () => {
    expect(textLayers(" \n\t ")).toBe("blank");
    expect(textLayers("a".repeat(pageLimits.string + 1))).toBe("long");
    expect(typeof textLayers("a".repeat(pageLimits.string))).toBe("object");
  });
});

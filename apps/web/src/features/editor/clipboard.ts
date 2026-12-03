/*
 * Copied layers (PRD 77, part A). A copy is the layers' saved form with
 * their descendants, written to the system clipboard three ways: as JSON
 * under our own type, inside HTML (which every browser carries across tabs,
 * including Safari's clipboard API), and as plain text for other apps. A
 * paste reads it back, checks it the way the server checks a page, and
 * gives every layer a fresh id. Plain text from anywhere else pastes as a
 * new Text layer. Nothing over `clipLimit` is parsed, and a copy from
 * another site keeps its media loading from there. A copy holding component
 * instances (PRD 78) carries them as plain layers too, for a site that
 * doesn't have the components.
 */
import {
  type ComponentData,
  componentInstanceBlock,
  expandInstances,
  overlayCloseHref,
  type PageContent,
  pageContentSchema,
  pageLimits,
  sitePartBlockNames,
} from "@repo/contracts";
import { childrenOf, layerNameLimit, treeOrder } from "./layer-ops";

/** The clipboard type the layers' JSON goes under. */
export const layersType = "application/x-site-layers+json";
const htmlAttribute = "data-site-layers";

/**
 * The most of a clipboard a paste reads (characters, about 2 MB): more than
 * a page can save (the server takes 1 MB), and never parsed.
 */
export const clipLimit = 2 * 1024 * 1024;

/** A layer as the page saves it (Craft's serialized node). */
export type SavedLayer = {
  type: { resolvedName: string };
  isCanvas?: boolean;
  props: Record<string, unknown>;
  displayName?: string;
  custom?: Record<string, unknown>;
  hidden?: boolean;
  nodes: string[];
  linkedNodes?: Record<string, string>;
  parent?: string | null;
};

/** Copied layers: the outermost ones, then every layer by id. */
export type Layers = {
  v: 1;
  roots: string[];
  nodes: Record<string, SavedLayer>;
  /**
   * The page they came from (pasting there can keep a split test) and the
   * site's origin ("" when unknown): media paths are relative to it.
   */
  source: { pageId: string; origin: string };
  /**
   * The same layers with their component instances as plain layers, as the
   * editor drew them, when they hold any: what a paste uses where a
   * component isn't on the site.
   */
  plain?: Pick<Layers, "roots" | "nodes">;
};

/** This tab's origin, which copied layers carry. */
const here = () =>
  typeof location === "undefined" ? "" : (location.origin ?? "");

/** The copied layers and everything inside them, from a saved page tree. */
export function pickLayers(
  content: Record<string, SavedLayer>,
  roots: readonly string[],
  pageId: string,
  origin = here(),
): Layers {
  const nodes: Record<string, SavedLayer> = {};
  for (const root of roots)
    for (const id of treeOrder(content, root)) {
      const node = content[id];
      if (node) nodes[id] = structuredClone(node);
    }
  for (const root of roots) {
    const node = nodes[root];
    if (node) node.parent = null;
  }
  return { v: 1, roots: [...roots], nodes, source: { pageId, origin } };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const instancesIn = (nodes: Record<string, SavedLayer>) =>
  Object.values(nodes).filter(
    (node) => node.type.resolvedName === componentInstanceBlock,
  );

/**
 * The layers with a plain copy of them when they hold component instances:
 * each instance drawn from `components` (the drafts the editor shows).
 */
export function withPlain(
  layers: Layers,
  components: ReadonlyMap<string, ComponentData>,
): Layers {
  if (instancesIn(layers.nodes).length === 0) return layers;
  const nodes = expandInstances(
    layers.nodes as unknown as PageContent,
    components,
    { drafts: true },
  ) as unknown as Record<string, SavedLayer>;
  const roots = layers.roots.filter((root) => Object.hasOwn(nodes, root));
  return roots.length > 0 ? { ...layers, plain: { roots, nodes } } : layers;
}

/**
 * The layers to paste on a site with the components `known` says it has:
 * as copied when it has every one they use, else their plain copy (null
 * when they came without one).
 */
export function layersForSite(
  layers: Layers,
  known: (componentId: unknown) => boolean,
): Layers | null {
  const missing = instancesIn(layers.nodes).some(
    (node) => !known(node.props.component),
  );
  if (!missing) return layers;
  return layers.plain ? { v: 1, ...layers.plain, source: layers.source } : null;
}

/** An http(s) origin as `location.origin` writes it, or "". */
function originOf(value: unknown): string {
  if (typeof value !== "string" || value.length > 200) return "";
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && url.origin === value ? value : "";
  } catch {
    return "";
  }
}

/**
 * A pasted layer with only the fields a layer has. Its `custom` keeps the
 * Layers name alone, and only as a short string: another site could put
 * anything there, and the editor reads the name as text.
 */
function cleanLayer(node: SavedLayer): SavedLayer {
  const name = node.custom?.displayName;
  return {
    type: { resolvedName: node.type.resolvedName },
    isCanvas: node.isCanvas === true,
    props: node.props,
    ...(typeof node.displayName === "string"
      ? { displayName: node.displayName }
      : {}),
    custom:
      typeof name === "string" && name && name.length <= layerNameLimit
        ? { displayName: name }
        : {},
    hidden: node.hidden === true,
    nodes: node.nodes,
    linkedNodes: node.linkedNodes ?? {},
    parent: node.parent ?? null,
  };
}

/**
 * Copied layers read back from the clipboard, or null when it holds
 * something else. They pass the checks a saved page does (known blocks, safe
 * links and styles, nesting), each layer listed once under one parent.
 */
export function parseLayers(raw: unknown): Layers | null {
  if (!isRecord(raw) || raw.v !== 1 || !isRecord(raw.nodes)) return null;
  const roots = raw.roots;
  if (
    !Array.isArray(roots) ||
    roots.length === 0 ||
    !roots.every((id) => typeof id === "string")
  )
    return null;
  const nodes = raw.nodes as Record<string, unknown>;
  const ids = Object.keys(nodes);
  if (ids.includes("ROOT") || ids.length > pageLimits.nodes) return null;
  if (!ids.every((id) => isRecord(nodes[id]))) return null;
  // Every layer under exactly one parent, and nothing left over.
  const tree = nodes as Record<string, SavedLayer>;
  const seen = new Set<string>();
  const stack = [...(roots as string[])];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    const node = tree[id];
    if (!node || seen.has(id)) return null;
    seen.add(id);
    if (!Array.isArray(node.nodes)) return null;
    stack.push(...childrenOf(tree, id));
  }
  if (seen.size !== ids.length) return null;
  const check = pageContentSchema.safeParse({
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      nodes: roots,
      linkedNodes: {},
      parent: null,
    },
    ...tree,
  });
  if (!check.success) return null;
  const source = isRecord(raw.source) ? raw.source : {};
  // A plain copy is checked the same way, and holds no instances.
  const plain =
    isRecord(raw.plain) && instancesIn(tree).length > 0
      ? parseLayers({ v: 1, roots: raw.plain.roots, nodes: raw.plain.nodes })
      : null;
  return {
    v: 1,
    roots: roots as string[],
    nodes: Object.fromEntries(
      Object.entries(tree).map(([id, node]) => [id, cleanLayer(node)]),
    ),
    source: {
      pageId:
        typeof source.pageId === "string" ? source.pageId.slice(0, 100) : "",
      origin: originOf(source.origin),
    },
    ...(plain && instancesIn(plain.nodes).length === 0
      ? { plain: { roots: plain.roots, nodes: plain.nodes } }
      : {}),
  };
}

// A media library path where an address starts: a whole value, a Markdown
// link or image, an HTML attribute or a srcset entry.
const mediaPath = /(^|[\s("'=])\/media\//g;

/**
 * Layers copied on another site, with its media library paths made full
 * addresses there, so their images and files keep loading (the library
 * serves public files to any site). From this site, or from a copy that
 * doesn't say, they're as they were.
 */
export function absoluteMedia<T extends Pick<Layers, "nodes" | "source">>(
  layers: T,
  origin = here(),
): T {
  const from = layers.source.origin;
  if (!from || from === origin) return layers;
  const rewrite = (value: unknown, depth: number): unknown => {
    if (typeof value === "string")
      return value.replace(mediaPath, `$1${from}/media/`);
    if (depth > 8) return value;
    if (Array.isArray(value))
      return value.map((item) => rewrite(item, depth + 1));
    if (isRecord(value))
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          rewrite(item, depth + 1),
        ]),
      );
    return value;
  };
  return {
    ...layers,
    nodes: Object.fromEntries(
      Object.entries(layers.nodes).map(([id, node]) => [
        id,
        { ...node, props: rewrite(node.props, 0) as SavedLayer["props"] },
      ]),
    ),
  };
}

/**
 * The layers again with the ids `makeId` gives for theirs (fresh ones, or
 * the same; children, linked canvases and parents follow), unlocked, the
 * outermost ones with no parent yet.
 */
export function remapLayers(
  layers: Pick<Layers, "roots" | "nodes">,
  makeId: (id: string) => string,
): { roots: string[]; nodes: Record<string, SavedLayer> } {
  const ids = new Map<string, string>();
  for (const id of Object.keys(layers.nodes)) ids.set(id, makeId(id));
  const map = (id: string) => ids.get(id) ?? id;
  const nodes: Record<string, SavedLayer> = {};
  for (const [id, node] of Object.entries(layers.nodes)) {
    const { locked: _, ...custom } = node.custom ?? {};
    nodes[map(id)] = {
      ...structuredClone(node),
      custom,
      nodes: node.nodes.map(map),
      linkedNodes: Object.fromEntries(
        Object.entries(node.linkedNodes ?? {}).map(([key, value]) => [
          key,
          map(value),
        ]),
      ),
      parent: node.parent && ids.has(node.parent) ? map(node.parent) : null,
    };
  }
  return { roots: layers.roots.map(map), nodes };
}

const idAlphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** A new layer id, like Craft's own: ten letters and digits. */
export function freshId(taken: (id: string) => boolean = () => false) {
  for (;;) {
    let id = "";
    for (const byte of crypto.getRandomValues(new Uint8Array(10)))
      id += idAlphabet[byte % idAlphabet.length];
    if (!taken(id)) return id;
  }
}

/** Makes new layer ids, none `taken` and none it made before. */
export function freshIds(taken: (id: string) => boolean) {
  const used = new Set<string>();
  return () => {
    const id = freshId((each) => taken(each) || used.has(each));
    used.add(id);
    return id;
  };
}

const wordKeys = new Set([
  "text",
  "label",
  "title",
  "subtitle",
  "eyebrow",
  "heading",
  "body",
  "description",
  "quote",
  "caption",
  "question",
  "answer",
  "alt",
]);

/** The words in the layers, in order, for apps that take plain text. */
export function layersText(layers: Pick<Layers, "roots" | "nodes">): string {
  const words: string[] = [];
  const collect = (value: unknown, key: string, depth: number) => {
    if (depth > 6) return;
    if (typeof value === "string") {
      if (!wordKeys.has(key)) return;
      const text = value
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (text && words.at(-1) !== text) words.push(text);
    } else if (Array.isArray(value)) {
      for (const item of value) collect(item, key, depth + 1);
    } else if (isRecord(value)) {
      for (const [k, v] of Object.entries(value)) collect(v, k, depth + 1);
    }
  };
  const names: string[] = [];
  for (const root of layers.roots)
    for (const id of treeOrder(layers.nodes, root)) {
      const node = layers.nodes[id];
      if (!node) continue;
      const given = node.custom?.displayName;
      names.push(
        (typeof given === "string" && given) ||
          node.displayName ||
          node.type.resolvedName,
      );
      collect(node.props, "", 0);
    }
  return words.length > 0 ? words.join("\n") : names.join("\n");
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** HTML carrying the layers in an attribute, with their words to show. */
export function layersHtml(layers: Layers): string {
  const text = escapeHtml(layersText(layers)).replace(/\n/g, "<br>");
  return `<meta charset="utf-8"><div ${htmlAttribute}="${escapeHtml(JSON.stringify(layers))}">${text}</div>`;
}

/** Layers carried in HTML, or null. */
export function layersFromHtml(html: string): Layers | null {
  if (
    html.length > clipLimit ||
    !html.includes(htmlAttribute) ||
    typeof DOMParser === "undefined"
  )
    return null;
  const element = new DOMParser()
    .parseFromString(html, "text/html")
    .querySelector(`[${htmlAttribute}]`);
  const raw = element?.getAttribute(htmlAttribute);
  if (!raw) return null;
  try {
    return parseLayers(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Puts the layers on a copy or cut event's clipboard. */
export function writeLayers(data: DataTransfer, layers: Layers) {
  data.setData(layersType, JSON.stringify(layers));
  data.setData("text/html", layersHtml(layers));
  data.setData("text/plain", layersText(layers));
}

/**
 * Layers on a paste event's clipboard: null when it holds something else,
 * "empty" when it holds nothing at all, "large" when its layers are more
 * than a paste reads.
 */
export function readLayers(
  data: DataTransfer,
): Layers | null | "empty" | "large" {
  const json = data.getData(layersType);
  const html = data.getData("text/html");
  if (
    json.length > clipLimit ||
    (html.length > clipLimit && html.includes(htmlAttribute))
  )
    return "large";
  if (json) {
    try {
      const parsed = parseLayers(JSON.parse(json));
      if (parsed) return parsed;
    } catch {
      // Not ours after all: try the HTML.
    }
  }
  const fromHtml = html ? layersFromHtml(html) : null;
  if (fromHtml) return fromHtml;
  return data.types.length === 0 ? "empty" : null;
}

/** One Text layer holding pasted text, or why it can't be made. */
export type TextPaste = Layers | "blank" | "long";

/**
 * Plain text as a new Text layer, the way Framer pastes it: line breaks
 * stay (a blank line keeps the paragraphs apart), stray spaces at line ends
 * and control characters go.
 */
export function textLayers(raw: string): TextPaste {
  if (raw.length > clipLimit) return "long";
  const text = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[^\P{Cc}\n\t]/gu, "")
    .replace(/[^\S\n]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) return "blank";
  if (text.length > pageLimits.string) return "long";
  return (
    parseLayers({
      v: 1,
      roots: ["text"],
      nodes: {
        text: {
          type: { resolvedName: "Text" },
          isCanvas: false,
          props: { text, preset: "body", tag: "p" },
          displayName: "Text",
          custom: {},
          hidden: false,
          nodes: [],
          linkedNodes: {},
          parent: null,
        },
      },
      source: { pageId: "", origin: "" },
    }) ?? "blank"
  );
}

/**
 * What a paste can take from the clipboard: layers, else plain text, else
 * nothing ("empty"), something it can't paste such as an image ("other"),
 * layers too large to read ("large"), or nothing it may read
 * ("unreadable").
 */
export type Clip =
  | { layers: Layers }
  | { text: string }
  | "empty"
  | "other"
  | "large"
  | "unreadable";

/** What a paste event's clipboard holds. */
export function readClip(data: DataTransfer): Clip {
  const layers = readLayers(data);
  if (layers === "large") return "large";
  if (layers && layers !== "empty") return { layers };
  const text = data.getData("text/plain");
  if (text.trim()) return { text };
  return data.types.includes("Files") ? "other" : "empty";
}

/**
 * Writes the layers with the clipboard API, where a copy event doesn't
 * come (Safari with nothing selected). False when the browser refuses.
 */
export async function writeLayersAsync(layers: Layers): Promise<boolean> {
  try {
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write)
      return false;
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([layersHtml(layers)], { type: "text/html" }),
        "text/plain": new Blob([layersText(layers)], { type: "text/plain" }),
      }),
    ]);
    return true;
  } catch {
    return false;
  }
}

/** Reads the clipboard with its API (the menus' Paste). */
export async function readClipAsync(): Promise<Clip> {
  try {
    if (!navigator.clipboard?.read) return "unreadable";
    const items = await navigator.clipboard.read();
    let text = "";
    let other = false;
    for (const item of items) {
      // Each is sized before it's read: a huge copy is never parsed.
      if (item.types.includes("text/html")) {
        const blob = await item.getType("text/html");
        if (blob.size > clipLimit) return "large";
        const layers = layersFromHtml(await blob.text());
        if (layers) return { layers };
      }
      if (!text && item.types.includes("text/plain")) {
        const blob = await item.getType("text/plain");
        if (blob.size > clipLimit) return "large";
        text = await blob.text();
      }
      if (item.types.some((type) => type.startsWith("image/"))) other = true;
    }
    if (text.trim()) return { text };
    return other ? "other" : "empty";
  } catch {
    return "unreadable";
  }
}

// The last copy in this tab, for when the system clipboard can't be read.
let held: Layers | null = null;
export const holdLayers = (layers: Layers) => {
  held = layers;
};
export const heldLayers = () => held;

/** What a paste lands in, for the rules below. */
export type PasteContext = {
  /** The page being edited is an overlay. */
  overlay: boolean;
  /** The layers came from this page (a split test may come back). */
  samePage: boolean;
  /** Experiments the page's split tests already run. */
  experiments: ReadonlySet<string>;
  /** Layers on the page now. */
  count: number;
  /** "pasted" or "duplicated", for the message. */
  verb: string;
};

const hasCloseLink = (value: unknown, depth = 0): boolean => {
  if (depth > 8) return false;
  if (Array.isArray(value))
    return value.some((item) => hasCloseLink(item, depth + 1));
  if (!isRecord(value)) return false;
  return Object.entries(value).some(([key, item]) =>
    key === "href" && item === overlayCloseHref
      ? true
      : hasCloseLink(item, depth + 1),
  );
};

/**
 * Why these layers can't go on this page, or null when they can. Where in
 * the page they may go (a tab only in tabs, say) is the editor's check.
 */
export function pasteIssue(
  layers: Pick<Layers, "nodes">,
  context: PasteContext,
): string | null {
  const nodes = Object.values(layers.nodes);
  const names = new Set(nodes.map((node) => node.type.resolvedName));
  const part = sitePartBlockNames.find((name) => names.has(name));
  if (part)
    return `The ${part === "SiteNav" ? "header" : "footer"} block lives once, in the site's shared ${part === "SiteNav" ? "header" : "footer"}, so it can't be ${context.verb}.`;
  if (names.has("SplitArm") && !names.has("SplitTest"))
    return `A variant stays in its split test. Select the layers inside it to copy them.`;
  for (const node of nodes) {
    if (node.type.resolvedName !== "SplitTest") continue;
    const experiment = node.props.experimentId;
    if (
      typeof experiment === "string" &&
      experiment &&
      (!context.samePage || context.experiments.has(experiment))
    )
      return `A split test belongs to its experiment, so it can't be ${context.verb}. Copy the layers inside one of its variants instead.`;
  }
  // Layers that already sit on this page may stay as they are.
  if (
    !context.overlay &&
    !context.samePage &&
    nodes.some((node) => hasCloseLink(node.props))
  )
    return "A Close link only works in an overlay. Change its link first, or paste it into an overlay.";
  const total = context.count + nodes.length;
  if (total > pageLimits.nodes)
    return `A page can hold up to ${pageLimits.nodes} layers, and this would make ${total}.`;
  return null;
}

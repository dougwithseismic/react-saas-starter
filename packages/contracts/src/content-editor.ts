/*
 * The content-editor role (PRD 83, part B): someone who changes the words
 * and pictures on the site's pages and nothing else. The role lives on the
 * user (`role: "content-editor"`, see admin.ts), with `canPublish` beside it
 * for an editor the owner trusts to publish.
 *
 * What they may change in a page is an allow-list of prop paths per block:
 * the primitives' below, the site blocks' derived from each block's fields
 * (content-fields.generated.ts, checked against the block registry by the
 * web's tests) and a code block's from its props' fields. `contentChanges`
 * compares two page trees and either lists the changes, all on those paths,
 * or names the first thing outside them. The server runs it on every page
 * save a content editor makes; the editor runs it before saving, to say so
 * sooner and to save only those changes onto the stored draft.
 */

import type { AppBlockField } from "./app-block-define.js";
import { appBlockName } from "./app-block-define.js";
import { appBlockFields, appBlockOf } from "./app-blocks.js";
import { siteBlockContent } from "./content-fields.generated.js";
import { sameTree } from "./tree-diff.js";

/** Said for a page or a part of Admin a content editor can't open. */
export const contentEditorMessage =
  "Content editors can change the words and pictures on pages, not this";
/** Said when a content editor without the publish switch publishes. */
export const contentEditorPublishMessage =
  "Ask an admin to publish this page, or to let you publish";
/** The error code of every refusal a content editor gets. */
export const contentEditorCode = "CONTENT_EDITOR";

/**
 * The prop paths a content editor may change in each primitive: its words,
 * an image's address and alt text, and a container's background picture.
 * `format` is a text's inline Markdown switch (bold, italic, links in the
 * words). A path's `*` stands for a list item's place.
 */
export const primitiveContent: Readonly<Record<string, readonly string[]>> = {
  Heading: ["text", "format"],
  Text: ["text", "format"],
  Button: ["label"],
  Image: ["src", "alt"],
  Section: ["image.src", "image.alt"],
  Stack: ["image.src", "image.alt"],
  Grid: ["image.src", "image.alt"],
  // A tab's, question's or slide's name, and the tab list's.
  Item: ["label"],
  Tabs: ["label"],
};

/** The parts of a field a content editor may change, as prop paths. */
export type ContentFieldLike =
  | { type: "text"; key: string; parse?: unknown }
  | { type: "markdown"; key: string }
  | { type: "link"; key: string }
  | { type: "image"; key: string; srcOnly?: boolean }
  | { type: "list"; key: string; fields: readonly ContentFieldLike[] }
  | { type: string; key: string };

const joined = (base: string, key: string) =>
  [base, key].filter(Boolean).join(".");

/**
 * Text fields that hold an address, an id or a setting typed as text, not
 * words: a section's anchor and a feature's anchor id, a glossary or
 * answers topic's address, the cost chart's currency code, an agent's
 * connect command, how many rows show before the button and a tile's
 * shape. A block's own `source` is the tag new subscribers get; inside a
 * list's item it's who said a quote, so only the first is left out.
 */
const notWords = new Set([
  "anchor",
  "key",
  "topic",
  "currency",
  "command",
  "shown",
  "aspect",
  "phoneAspect",
  "newsletterSource",
]);
const isTag = (base: string, key: string) => !base && key === "source";

/**
 * A site block's content paths from its fields: words (text, Markdown, a
 * link's label), an image's address and alt text, and the same inside a
 * list's items. A text field that parses what's typed is an address (an
 * embed's link), so it isn't words, and nor are the ones in `notWords`.
 * Everything else (links' targets, choices, numbers, toggles, icons,
 * forms) stays the owner's.
 */
export function contentPathsOf(
  fields: readonly ContentFieldLike[],
  base = "",
): string[] {
  const paths: string[] = [];
  for (const field of fields) {
    const at = joined(base, field.key);
    const last = field.key.split(".").pop() ?? "";
    switch (field.type) {
      case "text":
        if (
          !("parse" in field && field.parse) &&
          !notWords.has(last) &&
          !isTag(base, field.key)
        )
          paths.push(at);
        break;
      case "markdown":
        paths.push(at);
        break;
      case "link":
        paths.push(joined(at, "label"));
        break;
      case "image":
        if ("srcOnly" in field && field.srcOnly) paths.push(at);
        else paths.push(joined(at, "src"), joined(at, "alt"));
        break;
      case "list":
        if ("fields" in field)
          paths.push(...contentPathsOf(field.fields, joined(at, "*")));
        break;
    }
  }
  return paths;
}

const appTextKinds = new Set(["text", "multiline", "markdown", "image"]);

function appBlockPaths(fields: AppBlockField[], base: string): string[] {
  return fields.flatMap((field) => {
    const at = joined(base, field.key);
    if (field.kind === "list") return appBlockPaths(field.fields, `${at}.*`);
    return appTextKinds.has(field.kind) ? [at] : [];
  });
}

type NodeLike = {
  type: { resolvedName: string };
  props: Record<string, unknown>;
  isCanvas?: boolean;
  displayName?: string;
  custom?: Record<string, unknown>;
  hidden?: boolean;
  nodes: string[];
  linkedNodes?: Record<string, string>;
  parent?: string | null;
};
export type ContentTree = Record<string, NodeLike>;

/** The prop paths a content editor may change in this layer. */
export function contentPaths(node: Pick<NodeLike, "type" | "props">) {
  const name = node.type.resolvedName;
  if (name === appBlockName) {
    const block = appBlockOf(node.props.block);
    return block ? appBlockPaths(appBlockFields(block), "props") : [];
  }
  return primitiveContent[name] ?? siteBlockContent[name] ?? [];
}

type Path = (string | number)[];

function matches(pattern: string, path: Path, within: boolean) {
  const parts = pattern.split(".");
  if (within ? parts.length <= path.length : parts.length !== path.length)
    return false;
  return path.every((part, index) => {
    const at = String(part);
    return parts[index] === "*" ? /^\d+$/.test(at) : parts[index] === at;
  });
}

/** Whether a prop path is one of a layer's content paths. */
export function isContentPath(paths: readonly string[], path: Path) {
  return paths.some((pattern) => matches(pattern, path, false));
}

/** Whether a prop path holds content paths further in (a list's items). */
export function holdsContent(paths: readonly string[], path: Path) {
  return paths.some((pattern) => matches(pattern, path, true));
}

/** What a content editor tried to change that isn't theirs. */
export type ContentIssueKind =
  | "add"
  | "remove"
  | "replace"
  | "move"
  | "rename"
  | "hide"
  | "items"
  | "layout"
  | "styles"
  | "links"
  | "code"
  | "settings"
  | "page";

const issueWords: Record<ContentIssueKind, string> = {
  add: "add layers",
  remove: "remove layers",
  replace: "swap a layer for another kind",
  move: "move or reorder layers",
  rename: "rename layers",
  hide: "show or hide layers",
  items: "add or remove a list's items",
  layout: "change a layer's layout",
  styles: "change a layer's styles",
  links: "change where links go",
  code: "change code",
  settings: "change a layer's settings",
  page: "change the page's settings",
};

export type ContentIssue = {
  kind: ContentIssueKind;
  /** The layer, by the name Layers shows, when it's about one. */
  layer?: string;
  message: string;
};

function issue(kind: ContentIssueKind, layer?: string): ContentIssue {
  return {
    kind,
    layer,
    message: `Content editors can change words and pictures only, so you can't ${
      issueWords[kind]
    }${layer ? ` (${layer})` : ""}.`,
  };
}

/** A layer's name as Layers shows it. */
function layerName(node: NodeLike) {
  const custom = node.custom?.displayName;
  return typeof custom === "string" && custom
    ? custom
    : node.displayName || node.type.resolvedName;
}

// Box-model and placement properties: a change to one moves things around.
const layoutKeys = new Set([
  "top",
  "right",
  "bottom",
  "left",
  "inset",
  "width",
  "minWidth",
  "maxWidth",
  "height",
  "minHeight",
  "maxHeight",
  "flexBasis",
  "gap",
  "rowGap",
  "columnGap",
  "padding",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "paddingInline",
  "paddingBlock",
  "margin",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
  "marginInline",
  "marginBlock",
  "display",
  "position",
  "zIndex",
  "aspectRatio",
  "flex",
  "flexGrow",
  "flexShrink",
  "alignSelf",
  "justifySelf",
  "order",
  "flexDirection",
  "flexWrap",
  "alignItems",
  "justifyContent",
  "gridTemplateColumns",
  "gridTemplateRows",
  "gridColumn",
  "gridRow",
  "gridAutoFlow",
  "overflow",
  "translate",
]);
const styleProps = new Set([
  "style",
  "linkStyle",
  "motion",
  "effect",
  "fill",
  "preset",
  "variant",
  "look",
  "arrow",
  "fit",
  "hoverZoom",
  "imageMotion",
  "background",
  "color",
  "nav",
  "tone",
  "theme",
]);
const linkProps = new Set(["href", "anchor", "target", "url"]);
const codeProps = new Set(["html", "code", "css", "script"]);

/** What kind of thing a prop path outside the content paths is. */
function propKind(path: Path): ContentIssueKind {
  const [first] = path;
  const top = String(first);
  // A block from code keeps its own props under `props` (PRD 105).
  if (top === "props" && path.length > 1) return propKind(path.slice(1));
  if (top === "style" || top === "linkStyle")
    return path.some((part) => layoutKeys.has(String(part)))
      ? "layout"
      : "styles";
  if (styleProps.has(top)) return "styles";
  const last = String(path[path.length - 1]);
  if (linkProps.has(top) || linkProps.has(last)) return "links";
  if (codeProps.has(top)) return "code";
  return "settings";
}

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isWords = (value: unknown) =>
  value === undefined || typeof value === "string";

/** One change a content editor made: a string set, or cleared, at a path. */
export type ContentChange = {
  node: string;
  path: Path;
  value: string | undefined;
};

/**
 * The changes between two props, all on the layer's content paths, or the
 * first that isn't. A list keeps its length; an object that's missing on
 * one side reads as empty, so a picture added where none was is a change of
 * its address.
 */
function propChanges(
  node: string,
  paths: readonly string[],
  before: unknown,
  after: unknown,
  path: Path,
  changes: ContentChange[],
): ContentIssueKind | null {
  if (sameTree(before, after)) return null;
  if (isPlain(before) || isPlain(after)) {
    if (
      (before !== undefined && !isPlain(before)) ||
      (after !== undefined && !isPlain(after))
    )
      return propKind(path);
    const left = (before ?? {}) as Record<string, unknown>;
    const right = (after ?? {}) as Record<string, unknown>;
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
      const found = propChanges(
        node,
        paths,
        left[key],
        right[key],
        [...path, key],
        changes,
      );
      if (found) return found;
    }
    return null;
  }
  if (Array.isArray(before) || Array.isArray(after)) {
    const left = before ?? [];
    const right = after ?? [];
    if (!Array.isArray(left) || !Array.isArray(right)) return propKind(path);
    if (left.length !== right.length)
      return holdsContent(paths, path) ? "items" : propKind(path);
    for (const [index, item] of right.entries()) {
      const found = propChanges(
        node,
        paths,
        left[index],
        item,
        [...path, index],
        changes,
      );
      if (found) return found;
    }
    return null;
  }
  if (isContentPath(paths, path) && isWords(before) && isWords(after)) {
    changes.push({ node, path, value: after as string | undefined });
    return null;
  }
  return propKind(path);
}

/**
 * Every change from one page tree to the next, when each is a content
 * editor's to make, or the first that isn't: a layer added, removed, moved,
 * renamed, shown or hidden, or a prop outside its content paths.
 */
export function contentChanges(
  before: ContentTree,
  after: ContentTree,
): { changes: ContentChange[]; issue: ContentIssue | null } {
  const changes: ContentChange[] = [];
  const refuse = (kind: ContentIssueKind, node?: NodeLike) => ({
    changes: [],
    issue: issue(kind, node ? layerName(node) : undefined),
  });
  for (const [id, node] of Object.entries(after))
    if (!Object.hasOwn(before, id)) return refuse("add", node);
  for (const [id, node] of Object.entries(before))
    if (!Object.hasOwn(after, id)) return refuse("remove", node);
  for (const [id, was] of Object.entries(before)) {
    const now = after[id] as NodeLike;
    if (was.type.resolvedName !== now.type.resolvedName)
      return refuse("replace", now);
    if (
      !sameTree(was.nodes, now.nodes) ||
      (was.parent ?? null) !== (now.parent ?? null) ||
      !sameTree(was.linkedNodes ?? {}, now.linkedNodes ?? {}) ||
      Boolean(was.isCanvas) !== Boolean(now.isCanvas)
    )
      return refuse("move", now);
    if (Boolean(was.hidden) !== Boolean(now.hidden)) return refuse("hide", now);
    if (
      (was.displayName ?? "") !== (now.displayName ?? "") ||
      (was.custom?.displayName ?? "") !== (now.custom?.displayName ?? "")
    )
      return refuse("rename", now);
    const { displayName: _was, ...wasCustom } = was.custom ?? {};
    const { displayName: _now, ...nowCustom } = now.custom ?? {};
    if (!sameTree(wasCustom, nowCustom)) return refuse("settings", now);
    const kind = propChanges(
      id,
      contentPaths(was),
      was.props,
      now.props,
      [],
      changes,
    );
    if (kind) return refuse(kind, now);
  }
  return { changes, issue: null };
}

/** The page's own fields a content editor may not change (PRD 80's). */
export const pageSettingKeys = [
  "title",
  "slug",
  "description",
  "shareImage",
  "noindex",
  "inSiteSearch",
] as const;

/**
 * What's wrong with a content editor's page save, given the draft it
 * replaces, or null: its page settings and code must be left as they are,
 * and its content changed only where `contentChanges` allows.
 */
export function contentEditorSaveIssue(
  current: Record<string, unknown> & { content: unknown },
  input: Record<string, unknown>,
): ContentIssue | null {
  for (const key of pageSettingKeys)
    if (input[key] !== undefined && !sameTree(input[key], current[key]))
      return issue("page");
  if (
    input.headCode !== undefined &&
    !sameTree(input.headCode, current.headCode)
  )
    return issue("code");
  if (input.content === undefined) return null;
  return contentChanges(
    current.content as ContentTree,
    input.content as ContentTree,
  ).issue;
}

/**
 * The tree with each change made in it: a content editor's changes, found
 * in the editor's own copy, made on the stored draft so nothing else the
 * editor would have tidied on load goes with them. `missed` counts the
 * changes whose layer isn't in the tree.
 */
export function applyContentChanges<T extends ContentTree>(
  tree: T,
  changes: readonly ContentChange[],
): { tree: T; missed: number } {
  const next = structuredClone(tree);
  let missed = 0;
  for (const change of changes) {
    const node = next[change.node];
    if (!node) {
      missed++;
      continue;
    }
    let at: Record<string | number, unknown> = node.props;
    change.path.forEach((part, index) => {
      if (index === change.path.length - 1) {
        if (change.value === undefined) delete at[part];
        else at[part] = change.value;
        return;
      }
      const child = at[part];
      if (typeof child !== "object" || child === null)
        at[part] = typeof change.path[index + 1] === "number" ? [] : {};
      at = at[part] as Record<string | number, unknown>;
    });
  }
  return { tree: next, missed };
}

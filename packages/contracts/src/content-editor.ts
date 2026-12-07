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
 * save a content editor makes, and on the draft against the live page when
 * one publishes; the editor runs it before saving, to say so sooner and to
 * save only those changes onto the stored draft.
 *
 * On those paths, words stay words: a string changes to a string where
 * there was one, and nothing is added or taken away. The places links go in
 * the words stay as they were (some may go, none are added or changed), and
 * a picture's address is one of the media library's.
 */

import type { Nodes, Root } from "mdast";
import type { AppBlockField } from "./app-block-define.js";
import { appBlockName } from "./app-block-define.js";
import { appBlockFields, appBlockOf } from "./app-blocks.js";
import {
  siteBlockContent,
  siteBlockPictures,
} from "./content-fields.generated.js";
import { inlineMarkdownTree } from "./inline-markdown.js";
import { markdownTree } from "./markdown.js";
import { libraryPictureId } from "./media.js";
import { shownWords } from "./plan-facts.js";
import { sameTree } from "./tree-diff.js";

/** Said for a page or a part of Admin a content editor can't open. */
export const contentEditorMessage =
  "Content editors can change the words and pictures on pages, not this";
/** Said when a content editor without the publish switch publishes. */
export const contentEditorPublishMessage =
  "Ask an admin to publish this page, or to let you publish";
/**
 * Said when a content editor publishes a page whose draft differs from the
 * live page in more than words and pictures, or that was never published,
 * or that an agent drafted.
 */
export const contentEditorAdminPublishMessage =
  "This page has changes only an admin can publish";
/** The error code of every refusal a content editor gets. */
export const contentEditorCode = "CONTENT_EDITOR";

/**
 * The prop paths a content editor may change in each primitive: its words,
 * an image's address and alt text, and a container's background picture.
 * A text's `format` (whether it's inline Markdown) stays as it is: they
 * change formatted words, never whether they're formatted. A path's `*`
 * stands for a list item's place.
 */
export const primitiveContent: Readonly<Record<string, readonly string[]>> = {
  Heading: ["text"],
  Text: ["text"],
  Button: ["label"],
  Image: ["src", "alt"],
  Section: ["image.src", "image.alt"],
  Stack: ["image.src", "image.alt"],
  Grid: ["image.src", "image.alt"],
  // A tab's, question's or slide's name, and the tab list's.
  Item: ["label"],
  Tabs: ["label"],
};

/** Which of the primitives' content paths are a picture's address. */
export const primitivePictures: Readonly<Record<string, readonly string[]>> = {
  Image: ["src"],
  Section: ["image.src"],
  Stack: ["image.src"],
  Grid: ["image.src"],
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
 * shape, and any slug, id, link, address or download (a gated download's
 * file, by its slug), whatever the block calls it. A block's own `source`
 * is the tag new subscribers get; inside a list's item it's who said a
 * quote, so only the first is left out.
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
  "slug",
  "id",
  "href",
  "url",
  "download",
]);
// A camel-cased name for one of those: `formId`, `videoUrl`, `pdfDownload`.
const addressName = /(Id|Slug|Href|Url|Download)$/;
const isTag = (base: string, key: string) => !base && key === "source";
const isWordsKey = (base: string, key: string, last: string) =>
  !notWords.has(last) && !addressName.test(last) && !isTag(base, key);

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
          isWordsKey(base, field.key, last)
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

/**
 * Which of a site block's content paths are a picture's address: an image
 * field's, and the same inside a list's items.
 */
export function picturePathsOf(
  fields: readonly ContentFieldLike[],
  base = "",
): string[] {
  const paths: string[] = [];
  for (const field of fields) {
    const at = joined(base, field.key);
    if (field.type === "image")
      paths.push("srcOnly" in field && field.srcOnly ? at : joined(at, "src"));
    else if (field.type === "list" && "fields" in field)
      paths.push(...picturePathsOf(field.fields, joined(at, "*")));
  }
  return paths;
}

const appTextKinds = new Set(["text", "multiline", "markdown", "image"]);

/**
 * A block from code's content paths (or, with `kinds`, its pictures'): its
 * words and images, in its lists' items too. A text prop named like an
 * address, an id or a setting (`videoUrl`, `slug`, `formId`, as
 * `notWords` and `addressName` say) isn't words, whatever its field.
 */
function appBlockPaths(
  fields: AppBlockField[],
  base: string,
  kinds: ReadonlySet<string> = appTextKinds,
): string[] {
  return fields.flatMap((field) => {
    const at = joined(base, field.key);
    if (field.kind === "list")
      return appBlockPaths(field.fields, `${at}.*`, kinds);
    if (!kinds.has(field.kind)) return [];
    // `base` is never empty here, so a prop called `source` stays words.
    if (field.kind !== "image" && !isWordsKey(base, field.key, field.key))
      return [];
    return [at];
  });
}
const appPictureKinds = new Set(["image"]);

/** A block from code's content paths, from its fields (`appBlockFields`). */
export const appBlockContentPaths = (fields: AppBlockField[]) =>
  appBlockPaths(fields, "props");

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
    return block ? appBlockContentPaths(appBlockFields(block)) : [];
  }
  return primitiveContent[name] ?? siteBlockContent[name] ?? [];
}

/** Which of this layer's content paths are a picture's address. */
export function picturePaths(node: Pick<NodeLike, "type" | "props">) {
  const name = node.type.resolvedName;
  if (name === appBlockName) {
    const block = appBlockOf(node.props.block);
    return block
      ? appBlockPaths(appBlockFields(block), "props", appPictureKinds)
      : [];
  }
  return primitivePictures[name] ?? siteBlockPictures[name] ?? [];
}

/*
 * Where links in words go, read loosely: a Markdown link's or picture's
 * target, a reference's, an autolink's, a bare web address or email address,
 * and an HTML or directive attribute's (href, src and the like). This is
 * for what no parser below makes a link: a directive's or HTML's address,
 * or one typed into plain words.
 */
const targetPatterns = [
  /\]\(\s*<([^>\n]*)>/g,
  /\]\(\s*([^\s)]+)/g,
  /^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*<?([^\s>]+)/gm,
  /<([a-z][a-z\d+.-]{1,31}:[^\s<>]*)>/gi,
  /\b((?:https?:\/\/|www\.)[^\s<>"'()[\]]+)/gi,
  /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g,
  /\b(?:href|src|srcset|action|formaction|poster|data|xlink:href)\s*=\s*["']?([^"'\s>}]+)/gi,
];

/** Every place a link or picture in these words could go. */
export function possibleLinkTargets(text: string): Set<string> {
  const targets = new Set<string>();
  for (const pattern of targetPatterns)
    for (const match of text.matchAll(pattern))
      if (match[1]) targets.add(match[1]);
  return targets;
}

/** Where a parsed text's links, pictures and reference definitions go. */
function parsedLinkTargets(tree: Root): Set<string> {
  const targets = new Set<string>();
  const visit = (node: Nodes) => {
    if (
      node.type === "link" ||
      node.type === "image" ||
      node.type === "definition"
    )
      targets.add(node.url);
    for (const child of (node as { children?: Nodes[] }).children ?? [])
      visit(child);
  };
  visit(tree);
  return targets;
}

/*
 * The ways words are read for their links. Two are the site's own parsers:
 * a Markdown field's, with GFM (`markdownTree`: an address after any
 * character or in `www.` form, a reference defined anywhere, on the next
 * line or in a quote, entities decoded), and formatted text's
 * (`inlineMarkdownTree`). The third is the loose reading above. Every text
 * is read all three ways, whatever its field, so none is missed.
 */
const linkReadings: readonly ((text: string) => Set<string>)[] = [
  (text) => parsedLinkTargets(markdownTree(text)),
  (text) => parsedLinkTargets(inlineMarkdownTree(text)),
  possibleLinkTargets,
];

/*
 * The words as stored and as the site shows them (`shownWords`): plan
 * tokens filled in, and trimmed as an Article's Markdown is. A token that
 * fills in empty ("{plan.free.yearly}") can join two harmless pieces into
 * a link, and the trim can turn an indented line (code) into a reference
 * definition, so each form is read too, whatever the field.
 */
const shownForms: readonly ((text: string) => string)[] = [
  (text) => text,
  (text) => shownWords(text),
  (text) => shownWords(text, { markdown: true }),
];

/**
 * Whether the words after a change link nowhere the words before didn't:
 * in each form and each reading, every address after is one there was
 * before.
 */
export function keepsLinkTargets(before: string, after: string) {
  const forms = new Map<string, [string, string]>();
  for (const shown of shownForms) {
    const pair: [string, string] = [shown(before), shown(after)];
    forms.set(pair.join("\u0000"), pair);
  }
  return [...forms.values()].every(([was, now]) =>
    linkReadings.every((read) => {
      const targets = read(was);
      for (const target of read(now)) if (!targets.has(target)) return false;
      return true;
    }),
  );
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
  | "parts"
  | "pictures"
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
  parts: "add or remove a layer's words or pictures",
  pictures: "use a picture from outside the media library",
  layout: "change a layer's layout",
  styles: "change a layer's styles",
  links: "change where a link goes",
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

/** A refusal of this kind, about this layer when it is one. */
export function contentIssue(
  kind: ContentIssueKind,
  layer?: string,
): ContentIssue {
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

/**
 * One change a content editor made: a string, at a path where there was
 * one. `picture` marks a picture's new address, one of the library's.
 */
export type ContentChange = {
  node: string;
  path: Path;
  value: string;
  picture?: true;
};

/**
 * What a change outside the content paths is, by the first place inside it
 * that differs (a padding inside a style is layout, not styles). An object
 * missing on one side reads as empty here: this only names the change.
 */
function kindOf(before: unknown, after: unknown, path: Path): ContentIssueKind {
  const objectish = (value: unknown) => value === undefined || isPlain(value);
  if (
    (isPlain(before) || isPlain(after)) &&
    objectish(before) &&
    objectish(after)
  ) {
    const left = (before ?? {}) as Record<string, unknown>;
    const right = (after ?? {}) as Record<string, unknown>;
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)]))
      if (!sameTree(left[key], right[key]))
        return kindOf(left[key], right[key], [...path, key]);
  }
  if (
    Array.isArray(before) &&
    Array.isArray(after) &&
    before.length === after.length
  )
    for (const [index, item] of after.entries())
      if (!sameTree(before[index], item))
        return kindOf(before[index], item, [...path, index]);
  return propKind(path);
}

/** Where a walk through one layer's props keeps what it finds. */
type Walk = {
  node: string;
  paths: readonly string[];
  pictures: readonly string[];
  changes: ContentChange[];
  /** What's refused, in the order found. */
  issues: ContentIssueKind[];
};

/**
 * Compares a layer's props, adding each change on its content paths to the
 * walk's and each refusal to its issues; true when it refused something.
 * On the way to a content path both sides have the same shape: the same
 * keys, a list as long, an object where there was one. On it, a string
 * changes to a string, its words linking nowhere new, and a picture's
 * address to one of the library's.
 */
function walk(at: Walk, before: unknown, after: unknown, path: Path): boolean {
  if (sameTree(before, after)) return false;
  const refuse = (kind: ContentIssueKind) => {
    at.issues.push(kind);
    return true;
  };
  if (isContentPath(at.paths, path)) {
    if (typeof before !== "string" || typeof after !== "string")
      return refuse(
        before === undefined || after === undefined ? "parts" : "settings",
      );
    if (isContentPath(at.pictures, path)) {
      if (libraryPictureId(after) === null) return refuse("pictures");
      at.changes.push({ node: at.node, path, value: after, picture: true });
      return false;
    }
    if (!keepsLinkTargets(before, after)) return refuse("links");
    at.changes.push({ node: at.node, path, value: after });
    return false;
  }
  if (path.length > 0 && !holdsContent(at.paths, path))
    return refuse(kindOf(before, after, path));
  if (isPlain(before) && isPlain(after)) {
    let refused = false;
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)]))
      refused = walk(at, before[key], after[key], [...path, key]) || refused;
    return refused;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    if (before.length !== after.length) return refuse("items");
    let refused = false;
    for (const [index, item] of after.entries())
      refused = walk(at, before[index], item, [...path, index]) || refused;
    return refused;
  }
  return refuse(
    before === undefined || after === undefined ? "parts" : "settings",
  );
}

/**
 * Every change from one page tree to the next, when each is a content
 * editor's to make, or the first that isn't: a layer added, removed, moved,
 * renamed, shown or hidden, or a prop outside its content paths. With
 * `all`, the changes that are theirs come back beside the first that isn't,
 * so the editor can save those and say why the rest can't be.
 */
export function contentChanges(
  before: ContentTree,
  after: ContentTree,
  { all = false }: { all?: boolean } = {},
): { changes: ContentChange[]; issue: ContentIssue | null } {
  const changes: ContentChange[] = [];
  let first: ContentIssue | null = null;
  // Notes a refusal; true when that's the end of it.
  const refused = (kind: ContentIssueKind, node?: NodeLike) => {
    first ??= contentIssue(kind, node ? layerName(node) : undefined);
    return !all;
  };
  const result = () => ({
    changes: first && !all ? [] : changes,
    issue: first,
  });
  for (const [id, node] of Object.entries(after))
    if (!Object.hasOwn(before, id) && refused("add", node)) return result();
  for (const [id, node] of Object.entries(before))
    if (!Object.hasOwn(after, id) && refused("remove", node)) return result();
  for (const [id, was] of Object.entries(before)) {
    const now = after[id];
    if (!now) continue;
    if (was.type.resolvedName !== now.type.resolvedName) {
      if (refused("replace", now)) return result();
      continue;
    }
    if (
      (!sameTree(was.nodes, now.nodes) ||
        (was.parent ?? null) !== (now.parent ?? null) ||
        !sameTree(was.linkedNodes ?? {}, now.linkedNodes ?? {}) ||
        Boolean(was.isCanvas) !== Boolean(now.isCanvas)) &&
      refused("move", now)
    )
      return result();
    if (Boolean(was.hidden) !== Boolean(now.hidden) && refused("hide", now))
      return result();
    if (
      ((was.displayName ?? "") !== (now.displayName ?? "") ||
        (was.custom?.displayName ?? "") !== (now.custom?.displayName ?? "")) &&
      refused("rename", now)
    )
      return result();
    const { displayName: _was, ...wasCustom } = was.custom ?? {};
    const { displayName: _now, ...nowCustom } = now.custom ?? {};
    if (!sameTree(wasCustom, nowCustom) && refused("settings", now))
      return result();
    const issues: ContentIssueKind[] = [];
    walk(
      {
        node: id,
        paths: contentPaths(was),
        pictures: picturePaths(was),
        changes,
        issues,
      },
      was.props,
      now.props,
      [],
    );
    if (issues[0] && refused(issues[0], now)) return result();
  }
  return result();
}

/** The library assets a content editor's changes set as pictures. */
export function picturesSet(changes: readonly ContentChange[]): string[] {
  const ids = new Set<string>();
  for (const change of changes) {
    const id = change.picture ? libraryPictureId(change.value) : null;
    if (id) ids.add(id);
  }
  return [...ids];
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
 * A content editor's page save, given the draft it replaces: what's wrong
 * with it, or null, and the library pictures it sets (the server checks
 * they're there). Its page settings and code must be left as they are, and
 * its content changed only where `contentChanges` allows.
 */
export function contentEditorSave(
  current: Record<string, unknown> & { content: unknown },
  input: Record<string, unknown>,
): { issue: ContentIssue | null; pictures: string[] } {
  const refused = (found: ContentIssue) => ({ issue: found, pictures: [] });
  for (const key of pageSettingKeys)
    if (input[key] !== undefined && !sameTree(input[key], current[key]))
      return refused(contentIssue("page"));
  if (
    input.headCode !== undefined &&
    !sameTree(input.headCode, current.headCode)
  )
    return refused(contentIssue("code"));
  if (input.content === undefined) return { issue: null, pictures: [] };
  const found = contentChanges(
    current.content as ContentTree,
    input.content as ContentTree,
  );
  return { issue: found.issue, pictures: picturesSet(found.changes) };
}

/** What's wrong with a content editor's page save, or null. */
export function contentEditorSaveIssue(
  current: Record<string, unknown> & { content: unknown },
  input: Record<string, unknown>,
): ContentIssue | null {
  return contentEditorSave(current, input).issue;
}

/** A page's live copy, as the server keeps it (pages.published). */
type LiveCopy = {
  title: string;
  description: string;
  content: unknown;
  headCode?: string;
  shareImage?: string;
  noindex?: boolean;
  inSiteSearch?: boolean;
};

/**
 * Whether a content editor may publish this draft over the live page, and
 * the library pictures it puts live: only when the page is live already
 * and the draft differs from it in words and pictures alone, by the same
 * rules as their saves. Its title, description, head code, share image,
 * search settings and layers are the live page's. (Never-published pages
 * and an agent's drafts are an admin's to publish; the server checks the
 * agent.)
 */
export function contentEditorPublish(
  draft: {
    title: string;
    description: string;
    content: unknown;
    headCode?: string | null;
    shareImage?: string | null;
    noindex?: boolean | null;
    inSiteSearch?: boolean | null;
  },
  live: LiveCopy | null,
): { may: boolean; pictures: string[] } {
  const no = { may: false, pictures: [] };
  if (!live) return no;
  if (
    draft.title !== live.title ||
    draft.description !== live.description ||
    (draft.headCode || "") !== (live.headCode || "") ||
    (draft.shareImage || "") !== (live.shareImage || "") ||
    Boolean(draft.noindex) !== Boolean(live.noindex) ||
    (draft.inSiteSearch !== false) !== (live.inSiteSearch !== false)
  )
    return no;
  const found = contentChanges(
    live.content as ContentTree,
    draft.content as ContentTree,
  );
  return found.issue ? no : { may: true, pictures: picturesSet(found.changes) };
}

/**
 * The tree with each change made in it: a content editor's changes, found
 * in the editor's own copy, made on the stored draft so nothing else the
 * editor would have tidied on load goes with them. A change is made only
 * where the stored draft has a string at its path, so nothing is added:
 * `missed` counts the others (a layer that's gone, or a part the editor
 * filled in on load that the stored draft doesn't have), and `made` lists
 * the ones made.
 */
export function applyContentChanges<T extends ContentTree>(
  tree: T,
  changes: readonly ContentChange[],
): { tree: T; missed: number; made: ContentChange[] } {
  const next = structuredClone(tree);
  const made: ContentChange[] = [];
  let missed = 0;
  for (const change of changes) {
    let at: unknown = next[change.node]?.props;
    for (const part of change.path.slice(0, -1))
      at =
        typeof at === "object" && at !== null
          ? (at as Record<string | number, unknown>)[part]
          : undefined;
    const last = change.path[change.path.length - 1];
    const parent = at as Record<string | number, unknown> | null | undefined;
    if (
      last === undefined ||
      typeof parent !== "object" ||
      parent === null ||
      !Object.hasOwn(parent, last) ||
      typeof parent[last] !== "string"
    ) {
      missed++;
      continue;
    }
    parent[last] = change.value;
    made.push(change);
  }
  return { tree: next, missed, made };
}

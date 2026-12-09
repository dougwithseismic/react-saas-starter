/*
 * Bringing a running site's pages up to the site template (PRD 91), for a
 * release that changes the template's pages: `node dist/site-patch.mjs`
 * (src/site-patch.ts) in the server's container, a dry run unless told
 * `--apply`. Template pages are copied into the database once, so without
 * it a running site never sees the template's new sections.
 *
 * It never overwrites anyone's work. For each template page:
 *
 * - Missing from the site: added, published, as installTemplate adds it,
 *   unless the site took it off: its old address redirects to a page (it
 *   was renamed), or the template the site has had it (it was deleted).
 *   Which template a site has is the newest point in the template's
 *   history it's known to have reached (see templateReach): a page that
 *   came in after that point was never there, so it's added. When nothing
 *   tells, any page an earlier release had counts as deleted. On a site
 *   the template was never installed on, nothing was deleted, so every
 *   page is added, with the template's answers library, as Admin → Pages →
 *   Install site template does.
 * - Still exactly as some version of the template left it (its published
 *   copy matches a fingerprint in template-versions.json), with no
 *   unpublished changes, and never published by a person since it was
 *   added: replaced by the template's page, draft and published, with the
 *   old copy kept as a version to restore. A person who published an
 *   older copy (restoring a version, say) chose it, so it stays.
 * - Edited, with no unpublished changes: the template's new sections (the
 *   blocks the page doesn't have yet, like a feature's clip) are added to
 *   its draft only, each beside the section it follows in the template,
 *   for a person to look over and publish. A section the patch offered a
 *   page before isn't offered again, so one the owner removed stays gone.
 *   A feature that moved group (the store, from Run to Sell) arrives in
 *   its new group's section, and its card goes from the old group's in
 *   the same draft, unless a person edited that card: then it stays, and
 *   the report says so. A section whose words a release rewrites (the home
 *   page's hero, `refreshedSectionBlocks`) gets the template's new words in
 *   the same draft, but only where it's still as a released template wrote
 *   it (its props match a fingerprint in template-versions.json
 *   `sections`): one a person rewrote stays as it is. A link a release
 *   adds to the footer (`patchedFooterLinks`, like /status) goes into an
 *   edited footer's draft the same way: into the column with the
 *   template's title, after the link it follows there, once.
 * - Anything else (unpublished changes, a test running or set up, audience
 *   rules, translations, an agent's edits waiting, a scheduled publish, or
 *   named with --skip): left alone and listed.
 *
 * A site without courses also gets the sample course (PRD 99), its lessons
 * published, unless an admin deleted it before; a site that has had it
 * since before gets its free lesson's worked examples, in place of PRD
 * 128's tour of the course page, once, where that lesson is still as it
 * was added. A store that has had the sample products since before gets
 * the payment plan and the order bump
 * two of them show (PRD 126), once, on each that is still as it was
 * added. A community with no spaces
 * gets the sample spaces and posts (PRD 102, part A1 follow-up), once, a
 * newsletter with no issue of its own beyond drafts the template's issues,
 * on the web only (PRD 106, part B), each once, MCP analytics the sample agent activity
 * (PRD 113, part A2), once, and Admin → Support the sample conversation
 * (PRD 140, part B2), once.
 * The template's sample components (PRD 78, part A2), which the about
 * page's cards are instances of, are added before the pages: a missing one
 * once, never one an admin deleted (components/samples.ts). A page it
 * writes holds instances only of the ones the site has; the rest are drawn
 * as the plain layers they'd make.
 *
 * The showcases (PRD 106) are template pages with fixed `template_` ids
 * (its overlays, which links and forms name). One a person moved to
 * another address is found by its id and left there, and one the audit
 * log shows a person deleted stays deleted, whatever the release. The
 * forms they use come with them (installShowcaseForms), each in the audit
 * log; a showcase whose form can't be added (a person deleted it or its
 * download, or another form has its address) is left out
 * (showcasePagesHeld) rather than added with an empty form. The pages a
 * run holds back are in its audit details (`held`), as Install site
 * template's are in its own, so a later run knows one was never here: it's
 * added once its form can be, though the site reached the point it came
 * in at, rather than taken for deleted.
 *
 * Every page it adds, replaces or drafts is in the audit log, by the "Site
 * patch" actor, in the same transaction: page.published for adds and
 * replacements (so the publish notification hears of them), page.updated
 * for drafts. Each entry's details list the sections it put on the page,
 * which is how a later run knows what it offered, and the template's point
 * (`templatePoint`), which is how it knows how far the site has got.
 *
 * Run again, it finds nothing left to do. `pnpm --filter @repo/server
 * site:versions` refreshes the fingerprints from the repository's history;
 * run it whenever the template's pages change.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  contentLinksTo,
  footerColumnLinks,
  glossaryPath,
  newsletterPath,
  type PageAccessSetting,
  type PageContent,
  pageContentInputSchema,
  pagePath,
  sampleCourseId,
  siteTemplate,
  starterCode,
  statusPagePath,
  templateContent,
  unsafeContentLink,
  withEachSampleSet,
  withSampleComponents,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  like,
  or,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import templateVersions from "./template-versions.json" with { type: "json" };
import { recordFirstVersions, recordVersion } from "./versions.js";

type Snapshot = { title: string; description: string; content: unknown };
type Node = {
  type?: { resolvedName?: string };
  props?: Record<string, unknown>;
  custom?: { displayName?: string };
  nodes?: string[];
  parent?: string | null;
};

/**
 * Where this build's template is in the template's history: its pages'
 * point in template-versions.json. Recorded in the audit details of an
 * install and of the site patch's entries, as `templatePoint`.
 */
export const templatePoint: number = templateVersions.point;

/** The point each fingerprint of each template page first appeared at, by slug. */
export type TemplatePoints = Record<string, Record<string, number>>;

/** The audit log's actor for what the site patch writes. */
export const sitePatchActor = {
  actorId: "site-patch",
  actorEmail: "Site patch",
} as const;

/** The section blocks a page can gain from the template as new sections. */
const newSectionBlocks = new Set([
  "FeatureClip",
  "FeatureBand",
  "FeatureSections",
  "FeatureGroup",
]);

/**
 * The blocks that hold a group of features on /features: FeatureSections
 * before the Operator Stack look, FeatureGroup since (PRD 133). They are
 * the same section in two looks, so a page with a group in one isn't
 * offered that group again in the other.
 */
const featureGroupBlocks = new Set(["FeatureSections", "FeatureGroup"]);

/**
 * The section blocks whose words a release can rewrite on an edited page
 * (PRD 115): the home page's hero. The site-versions script records the
 * fingerprint of every released copy's props (template-versions.json
 * `sections`), so the patch can tell a hero the template wrote from one a
 * person changed.
 */
export const refreshedSectionBlocks = new Set(["HomeHero"]);

/**
 * Each refreshed block's words: the props a release rewrites, which are
 * what makes it new and what its offer is known by. The rest of the hero
 * (its counters, counted from what's live, and its badges) changes with
 * nearly every release, so new counts alone aren't new words, and an offer
 * the owner turned down isn't made again when they change.
 */
export const refreshedSectionWords: Record<string, readonly string[]> = {
  HomeHero: ["title", "accent", "titleEnd", "text"],
};

/** A refreshed section's words, as the offer's key and the refresh compare them. */
const wordsOf = (block: string, node: Pick<Node, "props">) => {
  const props = node.props ?? {};
  return Object.fromEntries(
    (refreshedSectionWords[block] ?? []).flatMap((key) =>
      props[key] === undefined ? [] : [[key, props[key]]],
    ),
  );
};

/**
 * The audit key a refreshed section's new words are offered under, as
 * `HomeHero:words:<fingerprint of its words>`.
 */
export const sectionWordsKey = (node: Pick<Node, "type" | "props">) => {
  const block = node.type?.resolvedName ?? "";
  return `${block}:words:${componentFingerprint(wordsOf(block, node))}`;
};

/** A section's props as a short hash, as template-versions.json `sections` holds them. */
export const sectionFingerprint = (node: { props?: Record<string, unknown> }) =>
  componentFingerprint(node.props ?? {});

/** Every released copy of each refreshed block's props, by block. */
export type SectionPrints = Record<string, string[]>;

/** Blocks whose cards are features, each feature's card once on a page. */
const featureCardBlocks = new Set([
  "FeatureBand",
  "FeatureSections",
  "FeatureGroup",
]);

/** A feature's card in a FeatureBand or FeatureSections, known by its clip. */
type Card = { name?: unknown; text?: unknown; demo?: unknown };

/** JSON with every object's keys sorted, as Postgres's jsonb doesn't keep their order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`,
      )
      .join(",")}}`;
  return JSON.stringify(value);
}

/** A page's title, description and content, as a short hash. */
export const pageFingerprint = (page: Snapshot) =>
  createHash("sha256")
    .update(
      canonical({
        title: page.title,
        description: page.description,
        content: page.content,
      }),
    )
    .digest("hex")
    .slice(0, 16);

const same = (a: Snapshot, b: Snapshot) =>
  pageFingerprint(a) === pageFingerprint(b);

/**
 * A component's tree, props and variants as a short hash: how the sample
 * components (PRD 78, part A2) tell an older template's copy from one a
 * person changed (components/samples.ts).
 */
export const componentFingerprint = (data: unknown) =>
  createHash("sha256").update(canonical(data)).digest("hex").slice(0, 16);

export type StoredPage = {
  id: string;
  slug: string;
  title: string;
  description: string;
  content: unknown;
  published: Snapshot | null;
  /** Why it mustn't change now: a running test, translations and so on. */
  busy: string[];
  /** A person published a version of it after the first. */
  publishedByPerson?: boolean;
  /** The sections the patch has put on it or offered it before, by key. */
  offered?: string[];
  /**
   * A version of it was the template's page (one of its fingerprints is
   * in the page's history). Read only where nothing else tells whose it
   * is: a slug the site's template didn't have yet (templateHistory).
   */
  fromTemplate?: boolean;
};

export type TemplatePageRow = Snapshot & {
  slug: string;
  content: PageContent;
  /**
   * The fingerprints of the same template page with another set of the
   * sample components drawn as instances (withEachSampleSet): a page that
   * matches one is as up to date as one matching `content`.
   */
  alike?: string[];
  /** A template-owned page's fixed id (a showcase's, PRD 106). */
  id?: string;
  /** Who can read it, set as it's added (the members' guide). */
  access?: PageAccessSetting;
};

export type PatchAction =
  | {
      kind: "add";
      slug: string;
      /** An earlier release had it, but not the one this site has: it came in later. */
      later?: true;
    }
  | {
      kind: "replace";
      slug: string;
      id: string;
      /** Named with --replace: over a person's edits. */
      forced?: true;
    }
  | {
      kind: "draft";
      slug: string;
      id: string;
      /** The sections added, by name. */
      added: string[];
      /** And by key, for the audit log. */
      keys: string[];
      /** Features whose card went from their old group's section to the new one's. */
      moved: string[];
      /** Features whose old card a person edited, so it stays beside the new one. */
      kept: string[];
      /** Sections given the template's new words (the home page's hero), by name. */
      refreshed?: string[];
      /** Links added to the footer's columns, by label and address. */
      linked?: string[];
      content: PageContent;
    }
  | { kind: "current"; slug: string }
  | { kind: "leave"; slug: string; reason: string };

/** What a section is called in the report: its layer name, or its block's and clip's. */
function sectionName(node: Node): string {
  const name = node.custom?.displayName || node.type?.resolvedName || "Section";
  const demo = node.props?.demo;
  return typeof demo === "string" && demo ? `${name} (${demo} clip)` : name;
}

/** A section's identity across trees: its block, and what it's about. */
const sectionKey = (node: Node) =>
  [
    node.type?.resolvedName,
    node.props?.demo ?? "",
    node.props?.anchor ?? "",
  ].join(":");

const isNewSection = (node: Node | undefined): node is Node =>
  newSectionBlocks.has(node?.type?.resolvedName ?? "");

/** The new-section blocks on a page, at any depth. */
function newSectionNodes(content: PageContent): Node[] {
  const found: Node[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    const node = content[id] as Node | undefined;
    if (!node || seen.has(id)) return;
    seen.add(id);
    if (isNewSection(node)) found.push(node);
    for (const child of node.nodes ?? []) visit(child);
  };
  visit("ROOT");
  return found;
}

/** The keys of the new-section blocks on a page, at any depth. */
export const newSectionKeys = (content: PageContent): string[] =>
  newSectionNodes(content).map(sectionKey);

/** A group's anchor whichever look holds it (featureGroupBlocks), else null. */
const groupAnchor = (node: Node) =>
  featureGroupBlocks.has(node.type?.resolvedName ?? "") && node.props?.anchor
    ? String(node.props.anchor)
    : null;

/**
 * Which of the page's top-level sections is each of the template's, by
 * template id. Strongest evidence first, across all of them, so a weak
 * match never takes a section a stronger one needs: the same new-section
 * key; the same block with the same props; the same block and layer name,
 * when only one has it; the same block and id (the template's ids count
 * blocks of a kind, so they drift when a release inserts one).
 */
function counterparts(
  stored: Record<string, Node>,
  storedIds: string[],
  template: PageContent,
  templateIds: string[],
) {
  const placed = new Map<string, string>();
  const used = new Set<string>();
  const block = (node: Node | undefined) => node?.type?.resolvedName ?? "";
  const layer = (node: Node | undefined) => node?.custom?.displayName ?? "";
  const tests: ((
    mine: Node,
    theirs: Node,
    id: string,
    own: string,
  ) => boolean)[] = [
    (mine, theirs) =>
      isNewSection(theirs) && sectionKey(mine) === sectionKey(theirs),
    (mine, theirs) =>
      block(mine) === block(theirs) &&
      canonical(mine.props ?? {}) === canonical(theirs.props ?? {}),
    (mine, theirs) =>
      Boolean(layer(theirs)) &&
      block(mine) === block(theirs) &&
      layer(mine) === layer(theirs) &&
      storedIds.filter(
        (each) =>
          block(stored[each]) === block(theirs) &&
          layer(stored[each]) === layer(theirs),
      ).length === 1,
    (mine, theirs, id, own) => own === id && block(mine) === block(theirs),
  ];
  for (const test of tests)
    for (const id of templateIds) {
      const theirs = template[id] as Node | undefined;
      if (!theirs || placed.has(id)) continue;
      // A new section is only ever itself.
      if (isNewSection(theirs) && test !== tests[0]) continue;
      const own = storedIds.find((each) => {
        const mine = stored[each];
        return !used.has(each) && mine && test(mine, theirs, id, each);
      });
      if (own) {
        placed.set(id, own);
        used.add(own);
      }
    }
  return placed;
}

/**
 * The template's new sections the stored page doesn't have (and wasn't
 * offered before), added to a copy of its tree. Each goes after the
 * section that comes before it in the template, wherever that section is
 * on the page (one just added counts), else before the next one it has,
 * else last. Null when there are none.
 */
export function withNewSections(
  stored: PageContent,
  template: PageContent,
  offered: Iterable<string> = [],
): {
  content: PageContent;
  added: string[];
  keys: string[];
  moved: string[];
  kept: string[];
} | null {
  const storedRoot = stored.ROOT as Node | undefined;
  const templateRoot = template.ROOT as Node | undefined;
  if (!storedRoot?.nodes || !templateRoot?.nodes) return null;
  const skip = new Set([...newSectionKeys(stored), ...offered]);
  // The groups the page has, in either look.
  const groups = new Set(newSectionNodes(stored).map(groupAnchor));
  const content = structuredClone(stored) as Record<string, Node>;
  const root = content.ROOT as Node & { nodes: string[] };
  const order = templateRoot.nodes;
  const placed = counterparts(content, root.nodes, template, order);
  const added: string[] = [];
  const keys: string[] = [];
  const fresh: string[] = [];
  order.forEach((id, index) => {
    const node = template[id] as Node | undefined;
    if (!isNewSection(node) || skip.has(sectionKey(node))) return;
    const group = groupAnchor(node);
    if (group && groups.has(group)) return;
    const after = order
      .slice(0, index)
      .reverse()
      .find((each) => placed.has(each));
    const before = order.slice(index + 1).find((each) => placed.has(each));
    const position = after
      ? root.nodes.indexOf(placed.get(after) as string) + 1
      : before
        ? root.nodes.indexOf(placed.get(before) as string)
        : root.nodes.length;
    let into = id;
    for (let n = 2; content[into]; n++) into = `${id}-${n}`;
    content[into] = { ...structuredClone(node), parent: "ROOT", nodes: [] };
    root.nodes.splice(position, 0, into);
    placed.set(id, into);
    fresh.push(into);
    skip.add(sectionKey(node));
    added.push(sectionName(node));
    keys.push(sectionKey(node));
  });
  if (!added.length) return null;
  return {
    content: content as PageContent,
    added,
    keys,
    ...moveCards(content, fresh),
  };
}

/**
 * The template's new words for the page's refreshed sections (the home
 * page's hero), in a copy of its tree: a section's props become the
 * template's where they're still a released template's copy (`released`)
 * and its words (`refreshedSectionWords`) differ from the template's now.
 * One a person rewrote is named in `kept`; one the page doesn't have isn't
 * added; new words offered before aren't offered again, so a person who
 * turned them down, or put their old ones back, keeps theirs. The offer's
 * key is the words' fingerprint, so a later release that only recounts the
 * hero's counters doesn't make it again.
 */
export function withRefreshedSections(
  stored: PageContent,
  template: PageContent,
  released: SectionPrints = {},
  offered: Iterable<string> = [],
): {
  content: PageContent;
  refreshed: string[];
  keys: string[];
  kept: string[];
} {
  const content = structuredClone(stored) as Record<string, Node>;
  const refreshed: string[] = [];
  const keys: string[] = [];
  const kept: string[] = [];
  const root = content.ROOT as Node | undefined;
  const order = (template.ROOT as Node | undefined)?.nodes;
  if (!root?.nodes || !order)
    return { content: content as PageContent, refreshed, keys, kept };
  const skip = new Set(offered);
  const placed = counterparts(content, root.nodes, template, order);
  for (const id of order) {
    const theirs = template[id] as Node | undefined;
    const block = theirs?.type?.resolvedName ?? "";
    const own = placed.get(id);
    const mine = own ? content[own] : undefined;
    if (!theirs || !mine || !refreshedSectionBlocks.has(block)) continue;
    if (canonical(wordsOf(block, mine)) === canonical(wordsOf(block, theirs)))
      continue;
    const key = sectionWordsKey(theirs);
    if (skip.has(key)) continue;
    if (!(released[block] ?? []).includes(sectionFingerprint(mine))) {
      kept.push(mine.custom?.displayName || block);
      continue;
    }
    content[own as string] = {
      ...mine,
      props: structuredClone(theirs.props ?? {}),
    };
    refreshed.push(mine.custom?.displayName || block);
    keys.push(key);
  }
  return { content: content as PageContent, refreshed, keys, kept };
}

/**
 * The footer links a release adds that an edited footer gets in its draft:
 * the status page (PRD 72), the newsletter's archive (PRD 106, part B) and
 * Get the code, the public template on GitHub (PRD 133). Any other link a
 * person may have removed on purpose, so only these are offered.
 */
export const patchedFooterLinks = new Set([
  statusPagePath,
  newsletterPath,
  starterCode,
]);
/** The audit key a footer link is offered under. */
export const footerLinkKey = (href: string) => `SiteFooter:link:${href}`;

type FooterLink = { label?: unknown; href?: unknown };
type FooterColumn = { title?: unknown; links?: FooterLink[] };
const columnsOf = (node: Node | undefined) =>
  Array.isArray(node?.props?.columns)
    ? (node.props.columns as FooterColumn[])
    : [];
const footerNode = (content: Record<string, Node>) =>
  Object.values(content).find(
    (node) => node?.type?.resolvedName === "SiteFooter",
  );
const sameTitle = (a: unknown, b: unknown) =>
  typeof a === "string" &&
  typeof b === "string" &&
  a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The template footer's `patchedFooterLinks` the stored footer lacks (and
 * wasn't offered before), added to a copy of its tree: each into the
 * column with the template's column's title, else the last, after the link
 * that comes before it in the template's column, else last. A full column
 * gets none. A footer that links to the address anywhere already has it.
 */
export function withNewLinks(
  stored: PageContent,
  template: PageContent,
  offered: Iterable<string> = [],
): { content: PageContent; linked: string[]; keys: string[] } {
  const content = structuredClone(stored) as Record<string, Node>;
  const linked: string[] = [];
  const keys: string[] = [];
  const columns = columnsOf(footerNode(content));
  if (!columns.length) return { content: content as PageContent, linked, keys };
  const theirs = footerNode(template as Record<string, Node>);
  const skip = new Set(offered);
  for (const column of columnsOf(theirs))
    (column.links ?? []).forEach((link, index) => {
      const href = typeof link.href === "string" ? link.href : "";
      if (!patchedFooterLinks.has(href) || skip.has(footerLinkKey(href)))
        return;
      if (contentLinksTo(columns, href)) return;
      const into =
        columns.find((each) => sameTitle(each.title, column.title)) ??
        (columns.at(-1) as FooterColumn);
      into.links = Array.isArray(into.links) ? into.links : [];
      if (into.links.length >= footerColumnLinks) return;
      const before = (column.links ?? [])[index - 1]?.href;
      const at = into.links.findIndex((each) => each.href === before);
      into.links.splice(
        at < 0 ? into.links.length : at + 1,
        0,
        structuredClone(link),
      );
      linked.push(
        `${typeof link.label === "string" ? link.label : href} (${href})`,
      );
      keys.push(footerLinkKey(href));
    });
  return { content: content as PageContent, linked, keys };
}

/**
 * A feature that moved group comes with its new group's section (`fresh`,
 * just added); its card in another section of the same block on the page
 * goes, so the feature is listed, and its anchor used, once. A card a
 * person edited (its name or words aren't the template's) stays, and is
 * named in `kept` for the report.
 */
function moveCards(
  content: Record<string, Node>,
  fresh: string[],
): { moved: string[]; kept: string[] } {
  const moved: string[] = [];
  const kept: string[] = [];
  for (const id of fresh) {
    const node = content[id] as Node;
    const block = node.type?.resolvedName ?? "";
    if (!featureCardBlocks.has(block)) continue;
    const arriving = new Map<string, Card>();
    for (const card of (node.props?.items as Card[] | undefined) ?? [])
      if (typeof card.demo === "string" && card.demo)
        arriving.set(card.demo, card);
    for (const [otherId, other] of Object.entries(content)) {
      const items = other?.props?.items;
      if (
        fresh.includes(otherId) ||
        other?.type?.resolvedName !== block ||
        !Array.isArray(items)
      )
        continue;
      const stays = (items as Card[]).filter((card) => {
        const theirs =
          typeof card.demo === "string" ? arriving.get(card.demo) : undefined;
        if (!theirs) return true;
        const name = String(card.name || card.demo);
        if (card.name === theirs.name && card.text === theirs.text) {
          moved.push(
            `${name} from ${sectionName(other)} to ${sectionName(node)}`,
          );
          return false;
        }
        kept.push(`${name} in ${sectionName(other)}`);
        return true;
      });
      if (stays.length !== items.length)
        other.props = { ...other.props, items: stays };
    }
  }
  return { moved, kept };
}

/** Why a template page missing from the site stays missing, if it does. */
export type Gone = {
  /** Slugs whose old address redirects to a page: renamed. */
  redirected?: Iterable<string>;
  /** Slugs an earlier release's template had: deleted, if the site had them. */
  earlier?: Iterable<string>;
  /** The point each slug first appeared at (template-versions.json `since`). */
  since?: Record<string, number>;
  /**
   * The newest point this site's template is known to have reached
   * (templateReach): a page that came in after it was never here. Null when
   * nothing tells, and then every earlier slug counts as deleted.
   */
  reached?: number | null;
  /** Slugs whose page the audit log shows a person deleted. */
  deleted?: Iterable<string>;
  /**
   * Template-owned pages (fixed ids) at another address now, by slug: a
   * person moved them, so they stay where they are.
   */
  moved?: Record<string, string>;
  /**
   * Slugs of template-owned pages the audit log shows a person deleted, by
   * their id: deleted for good, whichever release this is.
   */
  removed?: Iterable<string>;
  /**
   * Slugs an earlier run or install held back (their audit details'
   * `held`): never here, though the site reached the point they came in
   * at, so a missing one is added unless the audit log shows a person
   * deleted it.
   */
  heldBefore?: Iterable<string>;
  /**
   * Why a page can't be added now, by slug: a showcase whose form can't
   * be (PRD 106), so its overlay would show an empty form. An update to a
   * template page that links to one the site doesn't have waits with it
   * (the header's Get started), rather than publish a link to a missing
   * page.
   */
  held?: Record<string, string>;
};

/** What the patch would do to each template page. */
export function planSitePatch({
  template,
  stored,
  known,
  installed,
  gone = {},
  skip = [],
  replace = [],
  sections = {},
}: {
  template: TemplatePageRow[];
  stored: StoredPage[];
  /** Fingerprints of every version of each template page, by slug. */
  known: Record<string, string[]>;
  /**
   * Fingerprints of every released copy of each refreshed section's props,
   * by block (template-versions.json `sections`): where an edited page's
   * hero is one, the hero gets the template's new words in its draft.
   */
  sections?: SectionPrints;
  /**
   * Whether the template was ever installed here (templateReach). A site it
   * never was on deleted nothing, so `gone.earlier` doesn't count.
   */
  installed: boolean;
  gone?: Gone;
  /** Slugs to leave alone whatever their state (--skip). */
  skip?: Iterable<string>;
  /**
   * Slugs to make the template's page again, over a person's edits and
   * unpublished changes (--replace). A page with other work on it (a test,
   * a schedule) or no published copy is still left alone.
   */
  replace?: Iterable<string>;
}): PatchAction[] {
  const bySlug = new Map(stored.map((page) => [page.slug, page]));
  const redirected = new Set(gone.redirected);
  const earlier = new Set(installed ? gone.earlier : []);
  const deleted = new Set(installed ? gone.deleted : []);
  const removed = new Set(gone.removed);
  const heldBefore = new Set(gone.heldBefore);
  const { since = {}, reached = null, moved = {}, held = {} } = gone;
  const skipped = new Set(skip);
  const replacing = new Set(replace);
  /**
   * Whether a page at a template address is the template's: a showcase's
   * by its fixed id; any other by its history, or, with none read, by the
   * template having had the address when it came to this site.
   */
  const fromTemplate = (page: TemplatePageRow, row: StoredPage) =>
    page.id
      ? row.id === page.id
      : (row.fromTemplate ?? (installed && !newSince(page.slug)));
  /** A slug the site's template didn't have yet. */
  const newSince = (slug: string) =>
    reached !== null && (since[slug] ?? 0) > reached;
  /** Why a page waits for a held one it links to, if it does. */
  const waiting = (page: TemplatePageRow) => {
    for (const [slug, reason] of Object.entries(held)) {
      const path = pagePath(slug);
      if (
        slug !== page.slug &&
        !bySlug.has(slug) &&
        contentLinksTo(page.content, path)
      )
        return `it links to ${path}, which can't be added yet, so it waits for it: ${reason}`;
    }
    return null;
  };
  return template.map((page): PatchAction => {
    const leave = (reason: string): PatchAction => ({
      kind: "leave",
      slug: page.slug,
      reason,
    });
    if (skipped.has(page.slug)) return leave("skipped with --skip");
    const row = bySlug.get(page.slug);
    const forced = replacing.has(page.slug);
    if (!row) {
      const hold = held[page.slug];
      if (hold) return leave(`it can't be added: ${hold}`);
      if (forced) return { kind: "add", slug: page.slug };
      if (moved[page.slug])
        return leave(
          `it's at ${moved[page.slug]} now: a person moved the template's page, so it stays there`,
        );
      if (removed.has(page.slug))
        return leave(
          "it's missing, and the audit log shows a person deleted the template's page",
        );
      if (redirected.has(page.slug))
        return leave(
          "it's missing, and its address redirects to another page, so it was renamed",
        );
      if (!earlier.has(page.slug)) return { kind: "add", slug: page.slug };
      // Held back before: never here, whatever point the site reached, so
      // only the audit log (below) can say it was deleted.
      const exact = heldBefore.has(page.slug);
      if (!exact && reached === null)
        return leave(
          "it's missing, and an earlier release's template had it, so it counts as deleted",
        );
      // Unknown means before anything on record: deleted, to be safe.
      if (!exact && (since[page.slug] ?? 0) <= (reached ?? 0))
        return leave(
          "it's missing, and this site's template had it, so it was deleted",
        );
      if (deleted.has(page.slug))
        return leave(
          "it's missing, and the audit log shows its page was deleted",
        );
      return newSince(page.slug)
        ? { kind: "add", slug: page.slug, later: true }
        : { kind: "add", slug: page.slug };
    }
    const draft = {
      title: row.title,
      description: row.description,
      content: row.content,
    };
    // The template's page, or it with another set of the sample
    // components as instances (one was missing, or an admin has changed
    // one since): up to date either way.
    const current = new Set([pageFingerprint(page), ...(page.alike ?? [])]);
    if (
      row.published &&
      current.has(pageFingerprint(row.published)) &&
      same(draft, row.published)
    )
      return { kind: "current", slug: page.slug };
    if (row.busy.length) return leave(row.busy.join("; "));
    if (!row.published) return leave("it isn't published");
    if (forced)
      return { kind: "replace", slug: page.slug, id: row.id, forced: true };
    if (!same(draft, row.published)) return leave("it has unpublished changes");
    if ((known[page.slug] ?? []).includes(pageFingerprint(row.published))) {
      if (row.publishedByPerson)
        return leave(
          "a person published this copy of the template's page (restoring a version, say), so it stays",
        );
      // An update waits for a held page it would link to. A page the site
      // lacks is still added: a header with one dead link beats none.
      const waits = waiting(page);
      return waits
        ? leave(waits)
        : { kind: "replace", slug: page.slug, id: row.id };
    }
    // Only into the template's own page: one at the address that never
    // was (the site made it before the template had the address, or the
    // template was never here) is the site's own.
    if (!fromTemplate(page, row))
      return leave(
        "a page of the site's own is at this address, so the template's sections aren't drafted into it",
      );
    const offered = row.offered ?? [];
    const next = withNewSections(
      row.content as PageContent,
      page.content,
      offered,
    );
    // And the template's new words for a hero nobody rewrote (PRD 115).
    const words = withRefreshedSections(
      next?.content ?? (row.content as PageContent),
      page.content,
      sections,
      offered,
    );
    // And the footer's new links, like the status page's (PRD 72).
    const links = withNewLinks(words.content, page.content, offered);
    if (!next && !words.refreshed.length && !links.linked.length)
      return leave(
        words.kept.length
          ? `it's been edited, and a person rewrote its ${words.kept.join(", ")}, so the template's new words for it stay out`
          : offered.length &&
              (withNewSections(row.content as PageContent, page.content) ||
                withRefreshedSections(
                  row.content as PageContent,
                  page.content,
                  sections,
                ).refreshed.length ||
                withNewLinks(row.content as PageContent, page.content).linked
                  .length)
            ? "it's been edited, and the template's new sections were offered to it before"
            : "it's been edited, and the template has no new sections for it",
      );
    // The draft writes the page's own blocks back with the new sections: a
    // link the site refuses among them (saved before PRD 97 part B) is
    // fixed in the editor first, as any save of the page would ask.
    const unsafe = unsafeContentLink(links.content);
    if (unsafe)
      return leave(`it has a link the site refuses, to fix first. ${unsafe}`);
    return {
      kind: "draft",
      slug: page.slug,
      id: row.id,
      added: next?.added ?? [],
      keys: [...(next?.keys ?? []), ...words.keys, ...links.keys],
      moved: next?.moved ?? [],
      kept: next?.kept ?? [],
      ...(words.refreshed.length ? { refreshed: words.refreshed } : {}),
      ...(links.linked.length ? { linked: links.linked } : {}),
      content: links.content,
    };
  });
}

/** The template's pages as the patch writes them, each checked like a save. */
export function templateRows(): TemplatePageRow[] {
  return siteTemplate.map((page) => {
    const content = templateContent(page, { sampleSections: true });
    const check = pageContentInputSchema.safeParse(content);
    if (!check.success)
      throw new Error(
        `Template page "${page.slug}" is invalid: ${check.error.issues.map((issue) => issue.message).join("; ")}`,
      );
    return {
      slug: page.slug,
      title: page.title,
      description: page.description,
      content,
      ...(page.id ? { id: page.id } : {}),
      ...(page.access ? { access: page.access } : {}),
    };
  });
}

/**
 * The ids of the site's pages that are this template's now, draft and
 * published (with any set of the sample components as instances): those
 * Install site template leaves as they are, whose instances already fit
 * the template's sample components (installSampleComponents' `owned`).
 */
export async function templatePagesNow(
  db: Database | Transaction,
): Promise<Set<string>> {
  const template = templateRows();
  const rows = await db
    .select({
      id: schema.pages.id,
      slug: schema.pages.slug,
      title: schema.pages.title,
      description: schema.pages.description,
      content: schema.pages.content,
      published: schema.pages.published,
    })
    .from(schema.pages)
    .where(
      inArray(
        schema.pages.slug,
        template.map((page) => page.slug),
      ),
    );
  const owned = new Set<string>();
  for (const row of rows) {
    const page = template.find((each) => each.slug === row.slug);
    if (!page || !row.published) continue;
    const current = new Set(
      withEachSampleSet(page.content).map((content) =>
        pageFingerprint({ ...page, content }),
      ),
    );
    if (current.has(pageFingerprint(row.published)) && same(row, row.published))
      owned.add(row.id);
  }
  return owned;
}

/**
 * A template page as it's added, published at `at`: with a showcase's
 * fixed id (PRD 106), which its forms and links name, or a new one, and
 * who can read it (the members' guide). The site patch, Install site
 * template, site:reset and the staged demos all add it so.
 */
export function publishedTemplateRow(page: TemplatePageRow, at: Date) {
  const snapshot = {
    title: page.title,
    description: page.description,
    content: page.content,
  };
  return {
    id: page.id ?? randomUUID(),
    slug: page.slug,
    ...snapshot,
    published: snapshot,
    publishedAt: at,
    createdAt: at,
    updatedAt: at,
    access: page.access ?? null,
  };
}

/** Why each page mustn't change now, by page id. */
export async function busyPages(db: Database | Transaction, ids: string[]) {
  const busy = new Map<string, string[]>();
  const add = (id: string, reason: string) =>
    busy.set(id, [...new Set([...(busy.get(id) ?? []), reason])]);
  if (!ids.length) return busy;
  // One after another: they share the transaction's connection.
  const tests = await db
    .select({
      id: schema.experiments.pageId,
      status: schema.experiments.status,
      startsAt: schema.experiments.startsAt,
    })
    .from(schema.experiments)
    .where(
      and(
        inArray(schema.experiments.pageId, ids),
        inArray(schema.experiments.status, ["draft", "running", "paused"]),
      ),
    );
  const rules = await db
    .select({ id: schema.pageRules.pageId })
    .from(schema.pageRules)
    .where(inArray(schema.pageRules.pageId, ids));
  const translations = await db
    .select({ id: schema.pageTranslations.pageId })
    .from(schema.pageTranslations)
    .where(inArray(schema.pageTranslations.pageId, ids));
  const edits = await db
    .select({ id: schema.pageEdits.pageId })
    .from(schema.pageEdits)
    .where(
      and(
        inArray(schema.pageEdits.pageId, ids),
        eq(schema.pageEdits.status, "pending"),
      ),
    );
  const schedules = await db
    .select({ id: schema.pageSchedules.pageId })
    .from(schema.pageSchedules)
    .where(inArray(schema.pageSchedules.pageId, ids));
  for (const row of tests)
    add(
      row.id,
      row.status !== "draft"
        ? "a test is running on it"
        : row.startsAt
          ? "a test is scheduled to start on it"
          : "a draft test is set up on it",
    );
  for (const row of rules) add(row.id, "it has audience rules");
  for (const row of translations) add(row.id, "it has translations");
  for (const row of edits) add(row.id, "an agent's edits are waiting");
  for (const row of schedules) add(row.id, "it has a scheduled change");
  return busy;
}

/**
 * The pages whose live copy a person published after their first version
 * (restoring an older one, say). Only the latest version counts: a page the
 * patch has replaced since was published by the patch, whoever published it
 * before.
 */
async function publishedByPeople(db: Database | Transaction, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const latest = await db
    .selectDistinctOn([schema.pageVersions.pageId], {
      id: schema.pageVersions.pageId,
      number: schema.pageVersions.number,
      publishedBy: schema.pageVersions.publishedBy,
    })
    .from(schema.pageVersions)
    .where(inArray(schema.pageVersions.pageId, ids))
    .orderBy(schema.pageVersions.pageId, desc(schema.pageVersions.number));
  return new Set(
    latest
      .filter((row) => row.number > 1 && row.publishedBy !== null)
      .map((row) => row.id),
  );
}

/**
 * The pages whose history has a copy of the template's page (a version
 * with one of its fingerprints), so they're the template's, whatever's on
 * them now.
 */
async function templateHistory(
  db: Database | Transaction,
  rows: { id: string; slug: string }[],
  prints: Record<string, string[]>,
) {
  if (!rows.length) return new Set<string>();
  const versions = await db
    .select({
      id: schema.pageVersions.pageId,
      snapshot: schema.pageVersions.snapshot,
    })
    .from(schema.pageVersions)
    .where(
      inArray(
        schema.pageVersions.pageId,
        rows.map((row) => row.id),
      ),
    );
  const slugOf = new Map(rows.map((row) => [row.id, row.slug]));
  return new Set(
    versions
      .filter((version) =>
        (prints[slugOf.get(version.id) ?? ""] ?? []).includes(
          pageFingerprint(version.snapshot),
        ),
      )
      .map((version) => version.id),
  );
}

/** The sections the patch has put on or offered each page, from its audit entries. */
async function offeredBefore(db: Database | Transaction, ids: string[]) {
  const offered = new Map<string, string[]>();
  if (!ids.length) return offered;
  const rows = await db
    .select({
      id: schema.auditLog.targetId,
      details: schema.auditLog.details,
    })
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.actorId, sitePatchActor.actorId),
        eq(schema.auditLog.targetType, "page"),
        inArray(schema.auditLog.targetId, ids),
      ),
    );
  for (const row of rows) {
    if (!row.id || !Array.isArray(row.details.sections)) continue;
    const keys = row.details.sections.filter(
      (key): key is string => typeof key === "string",
    );
    offered.set(row.id, [...(offered.get(row.id) ?? []), ...keys]);
  }
  return offered;
}

/**
 * Whether the site template was ever installed here, which is what makes a
 * template page that's missing a deleted one, and the newest point in its
 * history the site is known to have reached, which tells a page it deleted
 * from one a later release added.
 *
 * Installed, if any of these says so:
 *
 * - Admin → Pages → Install site template ran: `page.template_installed`
 *   in the audit log, which keeps every entry for good;
 * - the site patch wrote a page before: its own entries there;
 * - a page at one of the template's addresses is, or first was, a copy of
 *   the template's page there (its draft, published copy or first version
 *   matches a fingerprint on record): installed some other way, by
 *   site:reset or before the audit log began.
 *
 * Not "the site has none of the template's pages": an owner who installed
 * the template and then deleted every page of it still has the install in
 * the audit log, so those pages stay deleted. A page a person made at a
 * template address (their own /pricing) isn't a copy, so it doesn't count.
 *
 * Reached: the highest of the points those audit entries record
 * (`templatePoint`, from 2026-12-01) and the points at which the copies
 * above first appeared in the template. A copy only says the site had at
 * least that template, so this is a lower bound; null when nothing tells.
 */
export async function templateReach(
  db: Database | Transaction,
  {
    slugs,
    known,
    points,
  }: {
    slugs: string[];
    known: Record<string, string[]>;
    points: TemplatePoints;
  },
): Promise<{ installed: boolean; reached: number | null }> {
  const recorded = sql`${schema.auditLog.details}->>'templatePoint'`;
  const [logged] = await db
    .select({
      entries: count(),
      reached: sql<
        number | null
      >`max(case when ${recorded} ~ '^[0-9]+$' then (${recorded})::int end)`,
    })
    .from(schema.auditLog)
    .where(
      or(
        eq(schema.auditLog.action, "page.template_installed"),
        eq(schema.auditLog.actorId, sitePatchActor.actorId),
      ),
    );
  let installed = Boolean(logged?.entries);
  let reached = logged?.reached ?? null;
  const look = (slug: string, page: Snapshot | null) => {
    if (!page) return;
    const print = pageFingerprint(page);
    if (known[slug]?.includes(print)) installed = true;
    const at = points[slug]?.[print];
    if (at !== undefined) reached = Math.max(reached ?? at, at);
  };
  if (!slugs.length) return { installed, reached };
  const rows = await db
    .select({
      id: schema.pages.id,
      slug: schema.pages.slug,
      title: schema.pages.title,
      description: schema.pages.description,
      content: schema.pages.content,
      published: schema.pages.published,
    })
    .from(schema.pages)
    .where(inArray(schema.pages.slug, slugs));
  for (const row of rows) {
    look(row.slug, row);
    look(row.slug, row.published);
  }
  if (!rows.length) return { installed, reached };
  const first = await db
    .selectDistinctOn([schema.pageVersions.pageId], {
      slug: schema.pageVersions.slug,
      snapshot: schema.pageVersions.snapshot,
    })
    .from(schema.pageVersions)
    .where(
      inArray(
        schema.pageVersions.pageId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(schema.pageVersions.pageId, schema.pageVersions.number);
  for (const version of first) look(version.slug, version.snapshot);
  return { installed, reached };
}

/**
 * The template slugs a run of the patch or Install site template held
 * back (PRD 106), from their audit details' `held`: pages never added
 * then, however far the site's template got.
 */
async function heldBack(db: Database | Transaction): Promise<string[]> {
  const rows = await db
    .select({ details: schema.auditLog.details })
    .from(schema.auditLog)
    .where(
      and(
        or(
          eq(schema.auditLog.action, "page.template_installed"),
          eq(schema.auditLog.actorId, sitePatchActor.actorId),
        ),
        sql`jsonb_typeof(${schema.auditLog.details}->'held') = 'array'`,
      ),
    );
  return [
    ...new Set(
      rows.flatMap((row) =>
        Array.isArray(row.details.held)
          ? row.details.held.filter(
              (slug): slug is string => typeof slug === "string",
            )
          : [],
      ),
    ),
  ];
}

/** The template slugs whose page a person deleted, by the audit log. */
async function deletedSlugs(
  db: Database | Transaction,
  slugs: string[],
): Promise<string[]> {
  if (!slugs.length) return [];
  const byPath = new Map(slugs.map((slug) => [pagePath(slug), slug]));
  const rows = await db
    .selectDistinct({ path: schema.auditLog.targetLabel })
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.action, "page.deleted"),
        inArray(schema.auditLog.targetLabel, [...byPath.keys()]),
      ),
    );
  return rows.flatMap((row) => (row.path && byPath.get(row.path)) || []);
}

/**
 * Missing template-owned pages (fixed ids) that are elsewhere now, by slug,
 * with their address; and those the audit log shows a person deleted.
 */
async function ownedPages(
  db: Database | Transaction,
  missing: TemplatePageRow[],
): Promise<{ moved: Record<string, string>; removed: string[] }> {
  const slugOf = new Map(
    missing.flatMap((page) => (page.id ? [[page.id, page.slug]] : [])),
  );
  const ids = [...slugOf.keys()];
  if (!ids.length) return { moved: {}, removed: [] };
  const elsewhere = await db
    .select({ id: schema.pages.id, slug: schema.pages.slug })
    .from(schema.pages)
    .where(inArray(schema.pages.id, ids));
  const gone = await db
    .selectDistinct({ id: schema.auditLog.targetId })
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.action, "page.deleted"),
        inArray(schema.auditLog.targetId, ids),
      ),
    );
  return {
    moved: Object.fromEntries(
      elsewhere.map((row) => [slugOf.get(row.id), pagePath(row.slug)]),
    ),
    removed: gone.flatMap((row) => (row.id && slugOf.get(row.id)) || []),
  };
}

/** The template slugs whose old address redirects to a page. */
async function redirectedSlugs(
  db: Database | Transaction,
  slugs: string[],
): Promise<string[]> {
  if (!slugs.length) return [];
  const byPath = new Map(slugs.map((slug) => [pagePath(slug), slug]));
  const rows = await db
    .select({ from: schema.pageRedirects.fromPath })
    .from(schema.pageRedirects)
    .where(inArray(schema.pageRedirects.fromPath, [...byPath.keys()]));
  return rows.flatMap((row) => byPath.get(row.from) ?? []);
}

/** What a run of the patch did, or would do. */
export type SitePatch = {
  /** Page by page. */
  actions: PatchAction[];
  /** Whether the template was installed here before this run (templateReach). */
  installed: boolean;
  /** The newest template point the site was known to have reached before it (templateReach). */
  reached: number | null;
  /** The answers it added from the template's library, by slug. */
  answers: string[];
  /** The glossary terms it added (or, in a dry run, would add), by slug. */
  glossary?: string[];
  /**
   * Published pages at /glossary or under it, which the glossary's own
   * pages answer in front of (PRD 96), by slug.
   */
  hidden?: string[];
  /** Its line about the store's sample products (PRD 98), if it looked. */
  store?: string;
  /** The sample course it adds (PRD 99), by address: only to a site without courses. */
  courses?: string[];
  /** Its line about the sample course's free lesson, if it looked. */
  lessons?: string;
  /** Its line about the community's sample spaces (PRD 102, part A1 follow-up), if it looked. */
  community?: string;
  /** Its line about the newsletter's sample issues (PRD 106, part B), if it looked. */
  newsletter?: string;
  /** Its line about the sample components (PRD 78, part A2), if it looked. */
  components?: string;
  /** The showcases' forms it added (or would add), by name (PRD 106). */
  forms?: string[];
  /** Its line about the sample agent activity (PRD 113, part A2), if it looked. */
  agents?: string;
  /** Its line about the sample support conversation (PRD 140, part B2), if it looked. */
  support?: string;
  /** Its lines about the content fixes (PRD 133), if it looked. */
  fixes?: string;
};

/**
 * Plans the patch against the database and, with `apply`, writes it in one
 * transaction. Returns what it did (or would do), page by page.
 */
export async function runSitePatch(
  db: Database,
  {
    apply,
    known = templateVersions.versions as Record<string, string[]>,
    sections = templateVersions.sections as SectionPrints,
    earlier = templateVersions.earlier,
    since = templateVersions.since as Record<string, number>,
    points = templateVersions.points as TemplatePoints,
    point = templatePoint,
    template = templateRows(),
    skip = [],
    replace = [],
    answers,
    glossary,
    store,
    courses,
    lessons,
    community,
    newsletter,
    components,
    forms,
    held,
    agents,
    support,
    fixes,
    onPublished,
    at = new Date(),
  }: {
    apply: boolean;
    known?: Record<string, string[]>;
    /** Every released copy of each refreshed section's props, by block. */
    sections?: SectionPrints;
    /** Slugs an earlier release's template had. */
    earlier?: string[];
    /** The point each slug first appeared at. */
    since?: Record<string, number>;
    /** The point each fingerprint first appeared at, by slug. */
    points?: TemplatePoints;
    /** This template's point, recorded in the audit entries. */
    point?: number;
    template?: TemplatePageRow[];
    skip?: string[];
    replace?: string[];
    /**
     * Adds the template's answers library where its addresses are free,
     * returning the slugs it added: run, in the transaction, when the patch
     * adds pages to a site the template was never installed on, as the
     * Install site template button does.
     */
    answers?: (tx: Transaction) => Promise<string[]>;
    /**
     * Adds the template's glossary terms (PRD 96) whose addresses and names
     * are free and that nobody deleted or renamed away, after the answers
     * they link to; with `apply` false, lists them. Returns the slugs. Like
     * the answers, only on a site the template is on or is being added to.
     */
    glossary?: (tx: Transaction, apply: boolean) => Promise<string[]>;
    /**
     * Adds the template's sample products to a store with nothing in it,
     * once (PRD 98); with `apply` false, says whether it would. Returns the
     * report's line. Like the answers, only on a site the template is on or
     * is being added to.
     */
    store?: (tx: Transaction, apply: boolean) => Promise<string>;
    /**
     * Adds the sample course (PRD 99) to a site that has no courses,
     * returning its address; without `apply`, says whether it would. Run in
     * the transaction, after the answers library its teacher is from.
     */
    courses?: (
      tx: Transaction,
      options: { apply: boolean; at: Date },
    ) => Promise<string[]>;
    /**
     * Gives a site that has had the sample course a while its free lesson's
     * worked examples, once, where the lesson is still as it was added;
     * with `apply` false, says whether it would. Returns the report's line.
     * Not run when `courses` adds the course, which comes with them.
     */
    lessons?: (
      tx: Transaction,
      options: { apply: boolean; at: Date },
    ) => Promise<string>;
    /**
     * Adds the sample community spaces and posts (PRD 102, part A1
     * follow-up) to a community with no spaces, once; with `apply` false,
     * says whether it would. Returns the report's line. Like the sample
     * products, only on a site the template is on or is being added to.
     */
    community?: (
      tx: Transaction,
      options: { apply: boolean; at: Date },
    ) => Promise<string>;
    /**
     * Adds the template's newsletter issues (PRD 106, part B) to a
     * newsletter with no issue of its own beyond drafts, each once, on the
     * web only; with `apply` false,
     * says whether it would. Returns the report's line. Only on a site the
     * template is on or is being added to.
     */
    newsletter?: (
      tx: Transaction,
      options: { apply: boolean; at: Date },
    ) => Promise<string>;
    /**
     * Adds the template's sample components (PRD 78, part A2) when
     * `install` (the template is on the site or being added to it), with
     * the report's line; with `apply` false, says what it would do. Returns
     * the ones the site has after it, which the template's pages may hold
     * instances of. Without it, they hold none. `owned` is the ids of the
     * pages the patch replaces or finds the template's: an instance on any
     * other is the site's own.
     */
    components?: (
      tx: Transaction,
      options: {
        apply: boolean;
        at: Date;
        install: boolean;
        owned: ReadonlySet<string>;
      },
    ) => Promise<{ line?: string; ready: ReadonlySet<string> }>;
    /**
     * Adds the forms the showcases use (PRD 106) beside their pages, live,
     * unless a person deleted them; without `apply`, lists them. `adding`
     * is the template pages this run adds. Like the store, only where the
     * template is or is being added.
     */
    forms?: (
      tx: Transaction,
      options: {
        apply: boolean;
        at: Date;
        adding: string[];
        /** Who the audit log records as adding them, and with what. */
        actor: typeof sitePatchActor;
        details: Record<string, unknown>;
      },
    ) => Promise<{ id: string; name: string }[]>;
    /**
     * Template pages it can't add now, and why (showcasePagesHeld, PRD
     * 106): a showcase whose form can't be added is left out, not added
     * with an empty form. Read in the transaction.
     */
    held?: (tx: Transaction) => Promise<{ slug: string; reason: string }[]>;
    /**
     * Adds the sample agent activity (PRD 113, part A2) to MCP analytics,
     * once; with `apply` false, says whether it would. Returns the report's
     * line. Only on a site the template is on or is being added to.
     */
    agents?: (
      tx: Transaction,
      options: { apply: boolean; at: Date },
    ) => Promise<string>;
    /**
     * Adds the sample support conversation (PRD 140, part B2), once; with
     * `apply` false, says whether it would. Returns the report's line.
     * Only on a site the template is on or is being added to.
     */
    support?: (
      tx: Transaction,
      options: { apply: boolean; at: Date },
    ) => Promise<string>;
    /**
     * Makes the content fixes still due (PRD 133, runContentFixes): words
     * installed once, or typed by the site's admin, that a release
     * changes, each only where it's still exactly as it was; with `apply`
     * false, lists them. Returns the report's lines. After the showcases'
     * forms, so a form this run adds already has the new words. Only where
     * the template is or is being added.
     */
    fixes?: (
      tx: Transaction,
      options: {
        apply: boolean;
        at: Date;
        actor: typeof sitePatchActor;
        details: Record<string, unknown>;
      },
    ) => Promise<string>;
    /**
     * Hears each page it publishes (one it adds, one it replaces), in the
     * transaction: the command raises `page.published` (PRD 105), as a
     * publish in the admin does, so hooks and the publish notification
     * hear of it.
     */
    onPublished?: (
      tx: Transaction,
      page: { id: string; slug: string; title: string; publishedAt: Date },
      actorId: string,
    ) => unknown;
    at?: Date;
  },
): Promise<SitePatch> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: schema.pages.id,
        slug: schema.pages.slug,
        title: schema.pages.title,
        description: schema.pages.description,
        content: schema.pages.content,
        published: schema.pages.published,
        publishedAt: schema.pages.publishedAt,
      })
      .from(schema.pages)
      .where(
        inArray(
          schema.pages.slug,
          template.map((page) => page.slug),
        ),
      )
      .for("update");
    const ids = rows.map((row) => row.id);
    const busy = await busyPages(tx, ids);
    const people = await publishedByPeople(tx, ids);
    const offered = await offeredBefore(tx, ids);
    const present = new Set(rows.map((row) => row.slug));
    const absent = template.filter((page) => !present.has(page.slug));
    const missing = absent.map((page) => page.slug);
    const redirected = await redirectedSlugs(tx, missing);
    const deleted = await deletedSlugs(tx, missing);
    const { moved, removed } = await ownedPages(tx, absent);
    // Every fingerprint on record, and the template's as it is now.
    const prints: Record<string, string[]> = { ...known };
    const alike = new Map(
      template.map((page) => [
        page.slug,
        withEachSampleSet(page.content).map((content) =>
          pageFingerprint({ ...page, content }),
        ),
      ]),
    );
    for (const page of template)
      prints[page.slug] = [
        ...(prints[page.slug] ?? []),
        ...(alike.get(page.slug) ?? []),
      ];
    const { installed, reached } = await templateReach(tx, {
      slugs: [
        ...new Set([
          ...template.map((page) => page.slug),
          ...earlier,
          ...Object.keys(points),
        ]),
      ],
      known: prints,
      points,
    });
    // Whose page is at an address the site's template didn't have yet (or
    // at all): the template's only if its history says so.
    const unsure = rows.filter((row) => {
      const page = template.find((item) => item.slug === row.slug);
      return (
        page &&
        !page.id &&
        (!installed || (reached !== null && (since[row.slug] ?? 0) > reached))
      );
    });
    const history = await templateHistory(tx, unsure, prints);
    const holding = Object.fromEntries(
      ((await held?.(tx)) ?? []).map((page) => [page.slug, page.reason]),
    );
    const heldBefore = await heldBack(tx);
    const plan = (pages: TemplatePageRow[]) =>
      planSitePatch({
        template: pages,
        known,
        sections,
        installed,
        gone: {
          redirected,
          earlier,
          since,
          reached,
          deleted,
          moved,
          removed,
          heldBefore,
          held: holding,
        },
        skip,
        replace,
        stored: rows.map((row) => ({
          ...row,
          busy: busy.get(row.id) ?? [],
          publishedByPerson: people.has(row.id),
          offered: offered.get(row.id) ?? [],
          ...(unsure.includes(row)
            ? { fromTemplate: history.has(row.id) }
            : {}),
        })),
      });
    // The sample components go where the template is, or is about to be
    // (which pages are added, replaced or up to date doesn't depend on
    // which of them the pages hold). The pages are planned and written
    // with instances only of the ones the site has.
    const first = plan(
      template.map((page) => ({ ...page, alike: alike.get(page.slug) })),
    );
    const idOf = new Map(rows.map((row) => [row.slug, row.id]));
    const samples = await components?.(tx, {
      apply,
      at,
      install: installed || first.some((action) => action.kind === "add"),
      owned: new Set(
        first.flatMap((action) => {
          if (action.kind === "replace") return [action.id];
          const id = action.kind === "current" && idOf.get(action.slug);
          return id ? [id] : [];
        }),
      ),
    });
    const pages = template.map((page) => ({
      ...page,
      content: withSampleComponents(page.content, samples?.ready ?? new Set()),
      alike: alike.get(page.slug),
    }));
    const actions = plan(pages);
    // The glossary goes where the template is, or is about to be.
    const withGlossary =
      glossary && (installed || actions.some((action) => action.kind === "add"))
        ? glossary
        : undefined;
    // Pages the glossary's own address hides (PRD 96).
    const hidden = (
      await tx
        .select({ slug: schema.pages.slug })
        .from(schema.pages)
        .where(
          and(
            isNotNull(schema.pages.publishedAt),
            or(
              eq(schema.pages.slug, glossaryPath.slice(1)),
              like(schema.pages.slug, `${glossaryPath.slice(1)}/%`),
            ),
          ),
        )
    )
      .map((row) => row.slug)
      .sort();
    // The sample store goes where the template is, or is about to be; so
    // do the community's sample spaces, the newsletter's sample issues and
    // the showcases' forms.
    const adding = actions.flatMap((action) =>
      action.kind === "add" ? [action.slug] : [],
    );
    const reach = installed || adding.length > 0;
    const withStore = reach ? store : undefined;
    const withCommunity = reach ? community : undefined;
    const withNewsletter = reach ? newsletter : undefined;
    const withForms = reach ? forms : undefined;
    // And the sample agent activity, the sample support conversation and
    // the content fixes.
    const withAgents = reach ? agents : undefined;
    const withSupport = reach ? support : undefined;
    const withFixes = reach ? fixes : undefined;
    // What every entry it writes says of the run: the template's point and
    // the pages it held back, which a later run reads (heldBack).
    const holds = actions.flatMap((action) =>
      action.kind === "leave" &&
      !present.has(action.slug) &&
      holding[action.slug]
        ? [action.slug]
        : [],
    );
    const run = {
      sitePatch: true,
      templatePoint: point,
      ...(holds.length ? { held: holds } : {}),
    };
    const fixOptions = { apply, at, actor: sitePatchActor, details: run };
    const formOptions = { ...fixOptions, adding };
    // The sample course, or (on a site that has it) its free lesson.
    const withCourse = async () => {
      const added = (await courses?.(tx, { apply, at })) ?? [];
      const line =
        lessons && !added.length ? await lessons(tx, { apply, at }) : undefined;
      return { courses: added, ...(line ? { lessons: line } : {}) };
    };
    if (!apply)
      return {
        actions,
        installed,
        reached,
        answers: [],
        hidden,
        ...(withGlossary ? { glossary: await withGlossary(tx, false) } : {}),
        ...(withStore ? { store: await withStore(tx, false) } : {}),
        ...(await withCourse()),
        ...(withCommunity
          ? { community: await withCommunity(tx, { apply, at }) }
          : {}),
        ...(withNewsletter
          ? { newsletter: await withNewsletter(tx, { apply, at }) }
          : {}),
        ...(samples?.line ? { components: samples.line } : {}),
        forms: ((await withForms?.(tx, formOptions)) ?? []).map(
          (form) => form.name,
        ),
        ...(withAgents ? { agents: await withAgents(tx, { apply, at }) } : {}),
        ...(withSupport
          ? { support: await withSupport(tx, { apply, at }) }
          : {}),
        ...(withFixes ? { fixes: await withFixes(tx, fixOptions) } : {}),
      };

    const bySlug = new Map(pages.map((page) => [page.slug, page]));
    const rowBySlug = new Map(rows.map((row) => [row.slug, row]));
    const entries: (typeof schema.auditLog.$inferInsert)[] = [];
    const note = (
      action: "page.published" | "page.updated",
      page: { id: string; slug: string },
      details: { change: PatchAction["kind"]; sections: string[] } & Record<
        string,
        unknown
      >,
    ) =>
      entries.push({
        id: randomUUID(),
        createdAt: at,
        ...sitePatchActor,
        action,
        targetType: "page",
        targetId: page.id,
        targetLabel: pagePath(page.slug),
        details: { ...run, ...details },
      });

    const adds = actions
      .filter((action) => action.kind === "add")
      .map((action) =>
        publishedTemplateRow(bySlug.get(action.slug) as TemplatePageRow, at),
      );
    if (adds.length) {
      // A slug or a template-owned id taken meanwhile is left alone.
      const inserted = await tx
        .insert(schema.pages)
        .values(adds)
        .onConflictDoNothing()
        .returning({
          id: schema.pages.id,
          slug: schema.pages.slug,
          published: schema.pages.published,
        });
      await recordFirstVersions(tx, inserted, { actorId: null, at });
      for (const page of inserted) {
        const added = bySlug.get(page.slug) as TemplatePageRow;
        note("page.published", page, {
          change: "add",
          sections: newSectionKeys(added.content),
        });
        await onPublished?.(
          tx,
          { id: page.id, slug: page.slug, title: added.title, publishedAt: at },
          sitePatchActor.actorId,
        );
      }
    }
    for (const action of actions) {
      if (action.kind === "replace") {
        const page = bySlug.get(action.slug) as TemplatePageRow;
        const row = rowBySlug.get(action.slug);
        if (!row?.published) continue;
        // The page's own head code, share image and settings stay.
        const published = {
          ...row.published,
          title: page.title,
          description: page.description,
          content: page.content,
        };
        await recordVersion(tx, row, published, { actorId: null, at });
        await tx
          .update(schema.pages)
          .set({
            title: page.title,
            description: page.description,
            content: page.content,
            published,
            publishedAt: at,
            updatedBy: null,
            // An editor open on the old copy is told to reload.
            updatedAt: at,
          })
          .where(eq(schema.pages.id, action.id));
        note("page.published", row, {
          change: "replace",
          sections: newSectionKeys(page.content),
          ...(action.forced ? { forced: true } : {}),
        });
        await onPublished?.(
          tx,
          {
            id: action.id,
            slug: action.slug,
            title: page.title,
            publishedAt: at,
          },
          sitePatchActor.actorId,
        );
      } else if (action.kind === "draft") {
        await tx
          .update(schema.pages)
          .set({ content: action.content, updatedBy: null, updatedAt: at })
          .where(eq(schema.pages.id, action.id));
        note(
          "page.updated",
          { id: action.id, slug: action.slug },
          {
            change: "draft",
            sections: action.keys,
            added: action.added,
            ...(action.moved.length ? { moved: action.moved } : {}),
            ...(action.linked?.length ? { linked: action.linked } : {}),
          },
        );
      }
    }
    if (entries.length) await tx.insert(schema.auditLog).values(entries);
    // A site the template was never on gets its answers library too, which
    // the header, footer and pricing page link to.
    const added = !installed && answers && adds.length ? await answers(tx) : [];
    const terms = withGlossary ? await withGlossary(tx, true) : undefined;
    // The sample course before the store, whose sample bundle holds it.
    const sample = await withCourse();
    const course = sample.courses;
    const shop = withStore ? await withStore(tx, true) : undefined;
    const talk = withCommunity
      ? await withCommunity(tx, { apply, at })
      : undefined;
    const issue = withNewsletter
      ? await withNewsletter(tx, { apply, at })
      : undefined;
    // After the pages, whose Form blocks name them. It audits them.
    const showcaseForms = (await withForms?.(tx, formOptions)) ?? [];
    const fixed = withFixes ? await withFixes(tx, fixOptions) : undefined;
    const calls = withAgents ? await withAgents(tx, { apply, at }) : undefined;
    const chat = withSupport ? await withSupport(tx, { apply, at }) : undefined;
    if (course.length)
      await tx.insert(schema.auditLog).values(
        course.map((path) => ({
          id: randomUUID(),
          createdAt: at,
          ...sitePatchActor,
          action: "course.created",
          targetType: "course",
          targetId: sampleCourseId,
          targetLabel: path,
          details: { ...run, sample: true },
        })),
      );
    return {
      actions,
      installed,
      reached,
      answers: added,
      hidden,
      ...(terms ? { glossary: terms } : {}),
      ...(shop ? { store: shop } : {}),
      ...sample,
      ...(talk ? { community: talk } : {}),
      ...(issue ? { newsletter: issue } : {}),
      ...(samples?.line ? { components: samples.line } : {}),
      forms: showcaseForms.map((form) => form.name),
      ...(calls ? { agents: calls } : {}),
      ...(chat ? { support: chat } : {}),
      ...(fixed ? { fixes: fixed } : {}),
    };
  });
}

/** The patch's report, a line a page, with a summary on top. */
export function describeSitePatch(
  actions: PatchAction[],
  {
    apply,
    installed = true,
    reached = null,
    answers = [],
    glossary = [],
    hidden = [],
    store,
    courses = [],
    lessons,
    community,
    newsletter,
    components,
    forms = [],
    agents,
    support,
    fixes,
  }: {
    apply: boolean;
    installed?: boolean;
    reached?: number | null;
    answers?: string[];
    glossary?: string[];
    hidden?: string[];
    store?: string;
    courses?: string[];
    lessons?: string;
    community?: string;
    newsletter?: string;
    components?: string;
    forms?: string[];
    agents?: string;
    support?: string;
    fixes?: string;
  },
): string {
  const count = (kind: PatchAction["kind"]) =>
    actions.filter((action) => action.kind === kind).length;
  const lines = [
    `Site patch${apply ? "" : " (dry run)"}: ${count("add")} to add, ${count("replace")} to replace, ${count("draft")} with new sections in the draft, ${count("current")} up to date, ${count("leave")} left alone.`,
  ];
  if (!installed && count("add"))
    lines.push(
      `The site template was never installed here, so none of its pages was deleted: each missing one is added, with the template's answers library, as Admin → Pages → Install site template does.${apply ? ` ${answers.length} answers added.` : ""}`,
    );
  if (actions.some((action) => action.kind === "add" && action.later))
    lines.push(
      `This site has the template up to point ${reached} of its history (this release is point ${templatePoint}), so a missing page that came in after that was never here: it's added, not taken for deleted.`,
    );
  if (
    installed &&
    reached === null &&
    actions.some(
      (action) =>
        action.kind === "leave" && action.reason.includes("counts as deleted"),
    )
  )
    lines.push(
      "Nothing here says which release this site's template is from (no install or patch recorded it, and no page is still a copy of a template page), so a missing page an earlier release had counts as deleted. Add one with --replace <slug>.",
    );
  for (const path of courses)
    lines.push(
      apply
        ? `The site had no courses, so the sample course was added at ${path}, published, with its lessons.`
        : `The site has no courses, so the sample course would be added at ${path}, with its lessons.`,
    );
  // The sample course's free lesson, in one line.
  if (lessons) lines.push(lessons);
  const order: PatchAction["kind"][] = ["add", "replace", "draft", "leave"];
  for (const kind of order)
    for (const action of actions.filter((each) => each.kind === kind)) {
      const where = pagePath(action.slug);
      if (action.kind === "add")
        lines.push(
          action.later
            ? `  add      ${where}: new since this site's template`
            : `  add      ${where}`,
        );
      else if (action.kind === "replace")
        lines.push(
          action.forced
            ? `  replace  ${where}: named with --replace, so its edits go (its history keeps them)`
            : `  replace  ${where}`,
        );
      else if (action.kind === "draft") {
        const words = action.refreshed?.length
          ? `gives ${action.refreshed.join(", ")} the template's new words`
          : "";
        const links = action.linked?.length
          ? `links to ${action.linked.join(", ")}`
          : "";
        lines.push(
          `  draft    ${where}: ${[action.added.length ? `adds ${action.added.join(", ")}` : "", words, links].filter(Boolean).join(" and ")}`,
        );
        if (action.moved.length)
          lines.push(`           and moves ${action.moved.join("; ")}`);
        if (action.kept.length)
          lines.push(
            `           and leaves the edited cards for ${action.kept.join("; ")}, so those features are listed twice until a person removes one`,
          );
      } else if (action.kind === "leave")
        lines.push(`  leave    ${where}: ${action.reason}`);
    }
  // The glossary (PRD 96): terms whose names and addresses are free.
  if (glossary.length)
    lines.push(
      `Glossary: ${glossary.length} ${glossary.length === 1 ? "term" : "terms"} ${apply ? "added" : "to add"} (${glossary.join(", ")}). Terms whose names or addresses are in use, or that someone deleted, are left alone.`,
    );
  // Pages the glossary's address now answers in front of.
  if (hidden.length) {
    lines.push(
      `The glossary answers at ${glossaryPath} and every address under it, so ${hidden.length === 1 ? "this published page no longer shows" : `these ${hidden.length} published pages no longer show`}. Rename or delete ${hidden.length === 1 ? "it" : "them"} in Admin → Pages:`,
    );
    for (const slug of hidden) lines.push(`  hidden   ${pagePath(slug)}`);
  }
  // The store's sample products (PRD 98), in one line.
  if (store) lines.push(store);
  // The community's sample spaces (PRD 102, part A1 follow-up), in one line.
  if (community) lines.push(community);
  // The newsletter's sample issues (PRD 106, part B), in one line.
  if (newsletter) lines.push(newsletter);
  // The sample components (PRD 78, part A2), in one line.
  if (components) lines.push(components);
  // The showcases' forms (PRD 106).
  if (forms.length)
    lines.push(
      `Forms: ${forms.length} the showcases use ${apply ? "added, live" : "to add"} (${forms.join("; ")}). Forms a person deleted, or whose address another form has, are left alone.`,
    );
  // The sample agent activity (PRD 113, part A2), in one line.
  if (agents) lines.push(agents);
  // The sample support conversation (PRD 140, part B2), in one line.
  if (support) lines.push(support);
  // The content fixes (PRD 133), a line each.
  if (fixes) lines.push(fixes);
  lines.push(
    apply
      ? "Done. Pages with new sections in the draft wait for a person to publish them."
      : "Nothing was written. Run it again with --apply to write it.",
  );
  return lines.join("\n");
}

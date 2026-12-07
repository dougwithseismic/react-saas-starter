/*
 * The site audit (PRD 82, part B): what visitors get on the live site, read
 * from the published copies only. Broken internal links (an address with no
 * published page, doc or file, a page that isn't published, a referral link
 * no affiliate has, an overlay that isn't live, an `#anchor` with nothing to
 * land on on the pages that show it), links to other sites that are gone or
 * don't answer, images without alt text (on the page or in the media
 * library), missing or long meta descriptions, slow pages from real
 * visitors (PRD 69) and the pages nobody has changed in a while. The pages
 * module is never called: these are the automations module's own reads.
 *
 * Published copies are read in batches, twice: once for the ids anchors
 * land on and the overlays links open, then for the checks, so a big site
 * never sits in memory at once. A page that can't be read is listed as
 * "couldn't check", not a failure. Links to other sites are checked last,
 * each address once, through the webhooks' address guard (links.ts).
 */
import {
  answerOutline,
  answerPath,
  decodedPath,
  homeSlug,
  inlineMarkdownLinks,
  isMarkdownFormat,
  isOverlaySlug,
  isSitePath,
  linkKeySchema,
  localisedAnswerPath,
  localisedPath,
  matchRedirect,
  mediaIdOf,
  notFoundSlug,
  type OverlaySettings,
  overlayCloseHref,
  overlayHasPageTrigger,
  overlayName,
  overlayNameFromHref,
  overlayNamesIn,
  overlaySettingsOf,
  overlayShowsOn,
  pageHasAddress,
  pagePath,
  passwordFolderOf,
  plainTextOf,
  redirectRules,
  type SiteAudit,
  type SiteAuditCounts,
  type SiteAuditIssue,
  type SiteAuditPage,
  type SiteAuditPageKind,
  type SiteAuditStale,
  type SiteLanguagesInput,
  siteAuditGroupIds,
  siteAuditGroupOf,
  siteAuditLimits,
  siteParts,
  slowMetricText,
  splitLanguage,
  type VitalMetric,
  vitalBand,
  vitalsLimits,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  isNotNull,
  isNull,
  schema,
  sql,
} from "@repo/db";
import { renderedImages, renderedTargets } from "../agent-tools/links.js";
import { createSpeed } from "../analytics/speed.js";
import { answersSource } from "../answers/seo.js";
import { createAnswers } from "../answers/service.js";
import { docsSource } from "../docs/public-routes.js";
import { createPublicDocs } from "../docs/service.js";
import { pathsOf } from "../seo/files.js";
import { toolsSource } from "../seo/sources.js";
import { type LinkProbe, probeAll } from "./links.js";

const dayMs = 24 * 60 * 60 * 1000;
/** The metrics that make a page slow: Google's three Core Web Vitals. */
const slowMetrics: VitalMetric[] = ["LCP", "INP", "CLS"];
/** Anchors every page answers: the skip link's target and the page's top. */
const pageIds = ["main-content", "top"];
/** Links that open the cookie settings or close an overlay: never broken. */
const specialAnchors = new Set([overlayCloseHref, "#cookie-settings", "#"]);
/** Layout boxes draw `image` as a background, hidden from screen readers. */
const boxes = new Set(["Section", "Stack", "Grid"]);
/** Public app screens that aren't site pages, which links may point at. */
const appScreens = ["/design-system"];

type TreeNode = {
  type?: { resolvedName: string } | string;
  props?: Record<string, unknown>;
  displayName?: string;
  custom?: Record<string, unknown>;
  hidden?: boolean;
  nodes?: string[];
  linkedNodes?: Record<string, string>;
};
type Tree = Record<string, TreeNode>;

type Source = "page" | "translation" | "answer" | "answer-translation";

type Subject = {
  kind: SiteAuditPageKind;
  pageId: string | null;
  language: string | null;
  title: string;
  path: string | null;
  editPath: string | null;
  /** Where its published copy is read from: a page, an answer or a translation of either. */
  source: Source | null;
  /** The meta description, or null when it isn't checked here. */
  description: string | null;
  /** A site page's slug, for the overlays it shows. */
  slug: string | null;
};

/**
 * A page as visitors get it, for the `#anchors` that land on it: its
 * address and the ids in it, its own and its header's and footer's.
 */
type Landing = { path: string | null; sets: Set<string>[]; answer: boolean };

type Problem = Pick<SiteAuditIssue, "kind" | "message">;
/** A link checked once every page is read: a library file, a referral link. */
type Later = { media: string } | { referral: string };

/** A subject's published copy, read a batch at a time. */
type Copy = {
  tree?: Tree;
  /** An answer's Markdown body and its next-step link. */
  markdown?: string;
  nextStep?: { label: string; href: string } | null;
};

/** Stops an audit that has run past its time limit. */
export class SiteAuditTimeout extends Error {
  override name = "SiteAuditTimeout";
}

const nameOf = (node: TreeNode) =>
  typeof node.type === "string" ? node.type : (node.type?.resolvedName ?? "");

/** The node's name as the Layers panel shows it. */
function layerName(node: TreeNode) {
  const named = node.custom?.displayName;
  return typeof named === "string" && named
    ? named
    : node.displayName || nameOf(node) || "Block";
}

/** The visible nodes from ROOT down, in reading order: hidden ones are skipped with all they hold. */
function visibleNodes(tree: Tree): [string, TreeNode][] {
  const order: [string, TreeNode][] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    const node = tree[id];
    if (!node || seen.has(id) || node.hidden) return;
    seen.add(id);
    order.push([id, node]);
    for (const child of node.nodes ?? []) visit(child);
    for (const child of Object.values(node.linkedNodes ?? {})) visit(child);
  };
  visit("ROOT");
  return order;
}

const words = (text: unknown, max = 60) => {
  if (typeof text !== "string") return null;
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
};

/** "hero.webp" for "/media/abc/hero.webp?w=800". */
const fileName = (src: string) => {
  const bare = src.replace(/[?#].*$/, "");
  return words(decodedPath(bare.slice(bare.lastIndexOf("/") + 1)), 80);
};

/** The ids a page's published copy gives its elements, for its anchors. */
export function treeIds(tree: Tree) {
  const ids = new Set(pageIds);
  // FAQ items are "<anchor or faq>-<n>"; kept as prefixes.
  const prefixes = new Set<string>();
  for (const [, node] of visibleNodes(tree)) {
    const props = node.props ?? {};
    const name = nameOf(node);
    const anchor = typeof props.anchor === "string" ? props.anchor.trim() : "";
    if (anchor) ids.add(anchor);
    if (name === "FaqList") prefixes.add(`${anchor || "faq"}-`);
    // The demo steps section always lands at #demo.
    if (name === "DemoSteps") ids.add("demo");
    // A feature's card on /features is at its key (/features#forms).
    if (
      (name === "FeatureGroup" || name === "FeatureSections") &&
      Array.isArray(props.items)
    )
      for (const item of props.items as { key?: unknown }[])
        if (typeof item?.key === "string" && item.key.trim())
          ids.add(item.key.trim());
    // An article's ## and ### headings get ids as the answers do.
    for (const value of Object.values(props))
      if (typeof value === "string" && value.includes("#"))
        for (const item of answerOutline(value)) ids.add(item.id);
  }
  return { ids, prefixes };
}

function idsOf(tree: Tree) {
  const { ids, prefixes } = treeIds(tree);
  const all = new Set(ids);
  for (const prefix of prefixes) all.add(`${prefix}*`);
  return all;
}

function hasId(ids: Set<string>, id: string) {
  if (ids.has(id)) return true;
  for (const entry of ids)
    if (
      entry.endsWith("*") &&
      id.startsWith(entry.slice(0, -1)) &&
      /^\d+$/.test(id.slice(entry.length - 1))
    )
      return true;
  return false;
}

const under = (path: string, base: string) =>
  path === base || path.startsWith(`${base}/`);

/** A link's address as a message shows it. */
const clipped = (target: string) =>
  target.length > 120 ? `${target.slice(0, 119)}…` : target;

const anchorOf = (target: string) => {
  const raw = target.slice(target.indexOf("#") + 1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

/** "/Pricing/?a=1#b" → "/Pricing": how the server matches a redirect. */
function redirectPath(path: string) {
  const bare = decodedPath(path.replace(/[?#].*$/, ""));
  return (bare.length > 1 ? bare.replace(/\/+$/, "") : bare) || "/";
}

/** "/Pricing/?a=1#b" → "/pricing": how an address is matched to a page. */
export function bareSitePath(path: string) {
  return redirectPath(path).toLowerCase();
}

type Found = {
  link: (target: string) => void;
  /** `library`: an image block, which shows the library's alt when its own is empty. */
  image: (
    src: string,
    alt: unknown,
    block?: SiteAuditIssue["block"],
    library?: boolean,
  ) => void;
};

/** Every link and image in a published tree, block by block. */
function walkTree(
  tree: Tree,
  found: (block: SiteAuditIssue["block"]) => Found,
) {
  for (const [id, node] of visibleNodes(tree)) {
    if (!node.props) continue;
    const name = nameOf(node);
    const block = (text: string | null): SiteAuditIssue["block"] => ({
      id,
      name: layerName(node),
      text,
    });
    // A formatted Text's words are inline Markdown (PRD 97 part B).
    const formatted = isMarkdownFormat(node.props.format);
    const nodeText =
      words(node.props.label) ??
      words(
        typeof node.props.text === "string"
          ? plainTextOf(node.props.text, node.props.format)
          : node.props.text,
      ) ??
      words(node.props.title);
    const walk = (value: unknown, path: (string | number)[], depth: number) => {
      if (depth > 8 || value === null || value === undefined) return;
      const key = path.filter((part) => typeof part === "string").at(-1);
      if (typeof value === "string") {
        if (key === "href") found(block(nodeText)).link(value);
        else if (formatted && path.length === 1 && key === "text")
          for (const link of inlineMarkdownLinks(value))
            found(block(nodeText)).link(link);
        else if (key === "markdown") {
          const at = found(block(null));
          const { links } = renderedTargets(value);
          for (const link of links) at.link(link);
          for (const image of renderedImages(value))
            at.image(image.url, image.alt, block(fileName(image.url)));
        }
        return;
      }
      if (Array.isArray(value)) {
        value.forEach((item, index) => {
          walk(item, [...path, index], depth + 1);
        });
        return;
      }
      if (typeof value !== "object") return;
      const record = value as Record<string, unknown>;
      // A link with its label, as `{ label, href }` items keep them.
      if (typeof record.href === "string" && path.length > 0) {
        found(
          block(words(record.label) ?? words(record.text) ?? nodeText),
        ).link(record.href);
      }
      // An image: `{ src, alt }`, or the Image block's own props. A box's
      // background and a video's poster are decoration, drawn without alt.
      if (
        typeof record.src === "string" &&
        record.src.trim() &&
        key !== "poster" &&
        !(boxes.has(name) && path.length === 1 && path[0] === "image")
      )
        found(block(fileName(record.src))).image(
          record.src,
          record.alt,
          undefined,
          true,
        );
      for (const [name_, item] of Object.entries(record)) {
        if (name_ === "href" && path.length > 0) continue;
        if (name_ === "src" || name_ === "alt") continue;
        walk(item, [...path, name_], depth + 1);
      }
    };
    walk(node.props, [], 0);
  }
}

/**
 * Every link a tree's shown blocks hold, as the audit reads them: Admin →
 * Design's Map draws its "links to" lines from the same (PRD 107, part C).
 */
export function treeLinks(tree: Readonly<Record<string, unknown>>) {
  const links: string[] = [];
  const found: Found = {
    link: (target) => links.push(target),
    image: () => {},
  };
  walkTree(tree as Tree, () => found);
  return links;
}

export type SiteAuditOptions = {
  origin: string;
  now: Date;
  staleDays: number;
  /**
   * Pages checked so far of all to check, as the audit goes, then the links
   * to other sites checked of those it will check.
   */
  onProgress?: (
    checked: number,
    total: number,
    links?: { checked: number; total: number },
  ) => void | Promise<void>;
  /** A page whose copy couldn't be read; it's listed as "couldn't check". */
  onPageError?: (
    page: {
      id: string | null;
      kind: SiteAuditPageKind;
      language: string | null;
    },
    error: unknown,
  ) => void;
  /** Throws `SiteAuditTimeout` between batches once this long has passed. */
  timeLimitMs?: number;
  /** Checks a link to another site; without one, they're only counted. */
  probe?: LinkProbe;
};

const textOf = (value: unknown) => (typeof value === "string" ? value : "");
const chunks = <T>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, index) =>
    list.slice(index * size, (index + 1) * size),
  );

/** One problem for a slow page, however many of its numbers are poor. */
function slowPageText(metrics: { metric: VitalMetric; p75: number }[]) {
  return metrics
    .map((value, index) => {
      const text = slowMetricText(value.metric, value.p75);
      return index ? text.charAt(0).toLowerCase() + text.slice(1) : text;
    })
    .join("; ");
}

/** How to give a link something to land on, matching the editor's controls. */
function anchorFix(landing: Landing | undefined) {
  return landing?.answer
    ? "To fix it, link to one of the answer's headings: “## Getting started” is #getting-started."
    : "To fix it, link to a heading in an Article block (“## Getting started” is #getting-started) or to an FAQ list's Anchor id, set in its Style panel.";
}

/** Runs every check on the live site and groups the problems by page. */
export async function siteAudit(
  db: Database,
  options: SiteAuditOptions,
): Promise<SiteAudit> {
  const { now, staleDays } = options;
  const origin = URL.parse(options.origin)?.origin ?? null;
  const deadline = performance.now() + (options.timeLimitMs ?? Infinity);
  const inTime = () => {
    if (performance.now() > deadline) throw new SiteAuditTimeout();
  };
  const batch: number = siteAuditLimits.batch;
  const [settings] = await db
    .select({
      defaultLanguage: schema.siteSettings.defaultLanguage,
      languages: schema.siteSettings.languages,
    })
    .from(schema.siteSettings)
    .limit(1);
  const languages = settings?.languages ?? [];
  const siteLanguages = async () =>
    ({
      defaultLanguage: settings?.defaultLanguage ?? "en",
      languages,
    }) as SiteLanguagesInput;
  const answersService = createAnswers(db, {
    now: () => now,
    languages: siteLanguages,
  });
  const publicDocs = createPublicDocs({ languages: siteLanguages });
  const {
    pages: pagesTable,
    pageTranslations: translationsTable,
    answerTranslations: answerCopies,
  } = schema;
  // What each copy says about itself, without its blocks: those are read a
  // batch at a time below.
  const [
    pageRows,
    translationRows,
    answerRows,
    answerTranslationRows,
    folderRows,
    otherPaths,
    siteRedirectRows,
    pageRedirectRows,
    answerRedirectRows,
  ] = await Promise.all([
    db
      .select({
        id: pagesTable.id,
        slug: pagesTable.slug,
        title: pagesTable.title,
        live: sql<boolean>`${pagesTable.published} is not null`,
        liveTitle: sql<string | null>`${pagesTable.published}->>'title'`,
        description: sql<
          string | null
        >`${pagesTable.published}->>'description'`,
        noindex: sql<boolean>`coalesce((${pagesTable.published}->>'noindex')::boolean, false)`,
        locked: sql<boolean>`${pagesTable.passwordHash} is not null`,
      })
      .from(pagesTable),
    languages.length
      ? db
          .select({
            pageId: translationsTable.pageId,
            language: translationsTable.language,
            liveTitle: sql<
              string | null
            >`${translationsTable.published}->>'title'`,
            description: sql<
              string | null
            >`${translationsTable.published}->>'description'`,
          })
          .from(translationsTable)
          .where(
            and(
              isNotNull(translationsTable.published),
              inArray(translationsTable.language, languages),
            ),
          )
      : Promise.resolve([]),
    db
      .select({
        id: schema.answers.id,
        slug: schema.answers.slug,
        question: schema.answers.question,
      })
      .from(schema.answers)
      .where(eq(schema.answers.status, "published")),
    // Answers in the other languages the site offers (PRD 60).
    languages.length
      ? db
          .select({
            answerId: answerCopies.answerId,
            language: answerCopies.language,
            question: sql<
              string | null
            >`${answerCopies.published}->>'question'`,
          })
          .from(answerCopies)
          .where(
            and(
              isNotNull(answerCopies.published),
              isNotNull(answerCopies.publishedAt),
              inArray(answerCopies.language, languages),
            ),
          )
      : Promise.resolve([]),
    db
      .select({ folder: schema.pageFolderPasswords.folder })
      .from(schema.pageFolderPasswords),
    // Answers with their topics, authors and translations, the tools and
    // the docs.
    pathsOf([
      answersSource(answersService),
      toolsSource(),
      docsSource(publicDocs),
    ]),
    db
      .select({
        id: schema.siteRedirects.id,
        from: schema.siteRedirects.fromPath,
        to: schema.siteRedirects.toPath,
        status: schema.siteRedirects.status,
      })
      .from(schema.siteRedirects),
    db
      .select({ from: schema.pageRedirects.fromPath })
      .from(schema.pageRedirects),
    db
      .select({ from: schema.answerRedirects.fromPath })
      .from(schema.answerRedirects),
  ]);

  /* What the site answers at ------------------------------------------- */

  const live = pageRows.filter((row) => row.live);
  const liveById = new Map(live.map((row) => [row.id, row]));
  const bySlug = new Map(pageRows.map((row) => [row.slug, row]));
  const lockedFolders = new Set(folderRows.map((row) => row.folder));
  const addresses = new Set<string>(
    [...otherPaths, ...appScreens].map((path) => bareSitePath(path)),
  );
  for (const row of live)
    if (pageHasAddress(row.slug)) addresses.add(pagePath(row.slug));
  const liveTranslations = translationRows.filter((row) => {
    const page = liveById.get(row.pageId);
    return (
      page &&
      (pageHasAddress(page.slug) ||
        page.slug === siteParts.header ||
        page.slug === siteParts.footer)
    );
  });
  for (const row of liveTranslations) {
    const page = liveById.get(row.pageId);
    if (page && pageHasAddress(page.slug))
      addresses.add(localisedPath(row.language, page.slug));
  }
  const overlays = new Map(
    pageRows
      .filter((row) => isOverlaySlug(row.slug))
      .map((row) => [overlayName(row.slug), row.live]),
  );
  // Redirects match the address as typed, as the server does.
  const rules = redirectRules(
    siteRedirectRows.map((row) => ({
      ...row,
      status: (row.status === 302 ? 302 : 301) as 301 | 302,
    })),
  );
  const moved = new Set(
    [...pageRedirectRows, ...answerRedirectRows].map((row) =>
      redirectPath(row.from),
    ),
  );

  /* What gets checked --------------------------------------------------- */

  const editor = (pageId: string, language?: string) =>
    `/admin/pages/${encodeURIComponent(pageId)}/edit${language ? `?language=${encodeURIComponent(language)}` : ""}`;
  const partOf = (slug: string) =>
    slug === siteParts.header
      ? "header"
      : slug === siteParts.footer
        ? "footer"
        : slug === notFoundSlug
          ? "not-found"
          : isOverlaySlug(slug)
            ? "overlay"
            : null;
  // Search engines read descriptions of pages they may list: not site
  // parts, noindex pages or those behind a password.
  const listed = (row: (typeof live)[number]) =>
    !row.noindex &&
    !row.locked &&
    passwordFolderOf(row.slug, lockedFolders) === null;
  const subjects: Subject[] = [];
  for (const row of live) {
    const part = partOf(row.slug);
    subjects.push({
      kind: part ?? "page",
      pageId: row.id,
      language: null,
      title:
        part === "header"
          ? "Header"
          : part === "footer"
            ? "Footer"
            : row.liveTitle || row.title,
      path: part ? null : pagePath(row.slug),
      editPath: editor(row.id),
      source: "page",
      description: part || !listed(row) ? null : textOf(row.description),
      slug: row.slug,
    });
  }
  for (const row of liveTranslations) {
    const page = liveById.get(row.pageId);
    if (!page) continue;
    const part = partOf(page.slug);
    subjects.push({
      kind: part ?? "translation",
      pageId: page.id,
      language: row.language,
      title:
        part === "header"
          ? "Header"
          : part === "footer"
            ? "Footer"
            : row.liveTitle || page.liveTitle || page.title,
      path: part ? null : localisedPath(row.language, page.slug),
      editPath: editor(page.id, row.language),
      source: "translation",
      description: part || !listed(page) ? null : textOf(row.description),
      slug: page.slug,
    });
  }
  const answerById = new Map(answerRows.map((row) => [row.id, row]));
  for (const row of answerRows)
    subjects.push({
      kind: "answer",
      pageId: row.id,
      language: null,
      title: row.question,
      path: answerPath(row.slug),
      editPath: `/admin/answers/${encodeURIComponent(row.id)}/edit`,
      source: "answer",
      description: null,
      slug: null,
    });
  for (const row of answerTranslationRows) {
    const answer = answerById.get(row.answerId);
    if (!answer) continue;
    subjects.push({
      kind: "answer",
      pageId: answer.id,
      language: row.language,
      title: row.question || answer.question,
      path: localisedAnswerPath(row.language, answer.slug),
      editPath: `/admin/answers/${encodeURIComponent(answer.id)}/translations/${encodeURIComponent(row.language)}`,
      source: "answer-translation",
      description: null,
      slug: null,
    });
  }
  const keyOf = (
    subject: Pick<Subject, "kind" | "pageId" | "path" | "language">,
  ) =>
    `${subject.kind}:${subject.pageId ?? subject.path}:${subject.language ?? ""}`;

  /** The published copies of a batch of subjects of one source. */
  async function copiesOf(list: Subject[]) {
    const copies = new Map<string, Copy>();
    const source = list[0]?.source;
    const ids = [...new Set(list.map((subject) => subject.pageId ?? ""))];
    if (!ids.length || !source) return copies;
    if (source === "page") {
      const rows = await db
        .select({
          id: pagesTable.id,
          content: sql<unknown>`${pagesTable.published}->'content'`,
        })
        .from(pagesTable)
        .where(inArray(pagesTable.id, ids));
      const byId = new Map(rows.map((row) => [row.id, row.content]));
      for (const subject of list)
        copies.set(keyOf(subject), {
          tree: byId.get(subject.pageId ?? "") as Tree,
        });
    } else if (source === "translation") {
      const rows = await db
        .select({
          pageId: translationsTable.pageId,
          language: translationsTable.language,
          content: sql<unknown>`${translationsTable.published}->'content'`,
        })
        .from(translationsTable)
        .where(
          and(
            inArray(translationsTable.pageId, ids),
            inArray(translationsTable.language, languages),
          ),
        );
      const byKey = new Map(
        rows.map((row) => [`${row.pageId}:${row.language}`, row.content]),
      );
      for (const subject of list)
        copies.set(keyOf(subject), {
          tree: byKey.get(`${subject.pageId}:${subject.language}`) as Tree,
        });
    } else if (source === "answer-translation") {
      // Its own words; the next step is the original's, checked there.
      const rows = await db
        .select({
          answerId: answerCopies.answerId,
          language: answerCopies.language,
          body: sql<string | null>`${answerCopies.published}->>'body'`,
        })
        .from(answerCopies)
        .where(
          and(
            inArray(answerCopies.answerId, ids),
            inArray(answerCopies.language, languages),
          ),
        );
      const byKey = new Map(
        rows.map((row) => [`${row.answerId}:${row.language}`, row.body]),
      );
      for (const subject of list)
        copies.set(keyOf(subject), {
          markdown: byKey.get(`${subject.pageId}:${subject.language}`) ?? "",
        });
    } else {
      const rows = await db
        .select({
          id: schema.answers.id,
          body: schema.answers.body,
          nextStep: schema.answers.nextStep,
        })
        .from(schema.answers)
        .where(inArray(schema.answers.id, ids));
      const byId = new Map(rows.map((row) => [row.id, row]));
      for (const subject of list) {
        const row = byId.get(subject.pageId ?? "");
        copies.set(keyOf(subject), {
          markdown: row?.body ?? "",
          nextStep: row?.nextStep ?? null,
        });
      }
    }
    return copies;
  }

  /** Subjects a batch at a time, each batch from one source. */
  function* batches(list: Subject[]) {
    for (const source of [
      "page",
      "translation",
      "answer",
      "answer-translation",
    ] as const)
      yield* chunks(
        list.filter((subject) => subject.source === source),
        batch,
      );
  }
  const yieldToServer = () => new Promise((resolve) => setImmediate(resolve));

  // First pass: the ids in each copy, the overlays its links open and each
  // overlay's settings, from copies read a batch at a time and dropped. A
  // copy that can't be read is remembered, and its page listed as
  // "couldn't check".
  const ownIds = new Map<string, Set<string>>();
  const opens = new Map<string, Set<string>>();
  const overlaySettings = new Map<string, OverlaySettings>();
  const unreadable = new Map<string, unknown>();
  for (const list of batches(subjects)) {
    inTime();
    const copies = await copiesOf(list);
    for (const subject of list) {
      const key = keyOf(subject);
      const copy = copies.get(key);
      try {
        if (copy?.markdown !== undefined) {
          const ids = new Set(pageIds);
          for (const item of answerOutline(copy.markdown)) ids.add(item.id);
          ownIds.set(key, ids);
          continue;
        }
        const tree = copy?.tree as Tree;
        ownIds.set(key, idsOf(tree));
        const names = overlayNamesIn([tree]);
        if (names.size) opens.set(key, names);
        if (subject.kind === "overlay" && !subject.language && subject.slug) {
          const found = overlaySettingsOf(tree);
          if (found) overlaySettings.set(overlayName(subject.slug), found);
        }
      } catch (error) {
        unreadable.set(key, error);
      }
    }
    await yieldToServer();
  }

  /* Where anchors land -------------------------------------------------- */

  // The header and footer each page shows: its language's copy, or the
  // default's. Answers in another language take the home page's language's
  // copy, so only when the home page is in that language.
  const parts = new Map<string, Subject>();
  for (const subject of subjects)
    if (subject.kind === "header" || subject.kind === "footer")
      parts.set(`${subject.kind}:${subject.language ?? ""}`, subject);
  const homeLanguages = new Set(
    liveTranslations
      .filter((row) => liveById.get(row.pageId)?.slug === homeSlug)
      .map((row) => row.language),
  );
  function partFor(kind: "header" | "footer", subject: Subject) {
    const language =
      subject.source === "answer-translation" &&
      !homeLanguages.has(subject.language ?? "")
        ? null
        : subject.language;
    return (
      (language ? parts.get(`${kind}:${language}`) : undefined) ??
      parts.get(`${kind}:`) ??
      null
    );
  }
  function landingOf(subject: Subject): Landing | null {
    const own = ownIds.get(keyOf(subject));
    if (!own) return null;
    const sets = [own];
    for (const kind of ["header", "footer"] as const) {
      const part = partFor(kind, subject);
      const ids = part && ownIds.get(keyOf(part));
      if (ids) sets.push(ids);
    }
    return {
      path: subject.path,
      sets,
      answer:
        subject.source === "answer" || subject.source === "answer-translation",
    };
  }
  const landingByPath = new Map<string, Landing>();
  // Where the header, footer, overlays and not-found page are shown.
  const shownOn = new Map<string, Landing[]>();
  const showOn = (subject: Subject | null, landing: Landing) => {
    if (!subject) return;
    const key = keyOf(subject);
    const list = shownOn.get(key) ?? [];
    list.push(landing);
    shownOn.set(key, list);
  };
  // Overlays as the site shows them: the default copy, by name.
  const overlaySubjects = subjects.filter(
    (subject) => subject.kind === "overlay" && !subject.language,
  );
  const nameOfOverlay = (subject: Subject) => overlayName(subject.slug ?? "");
  for (const subject of subjects) {
    if (subject.kind === "not-found") {
      const landing = landingOf(subject);
      if (landing) shownOn.set(keyOf(subject), [landing]);
      continue;
    }
    if (!subject.path) continue;
    const landing = landingOf(subject);
    if (!landing) continue;
    landingByPath.set(subject.path, landing);
    const header = partFor("header", subject);
    const footer = partFor("footer", subject);
    showOn(header, landing);
    showOn(footer, landing);
    // An overlay is on a site page when its own triggers run there, or a
    // link on the page, its header or footer, or another overlay there
    // opens it (as the pages module carries them).
    if (!subject.slug || !overlaySubjects.length) continue;
    const linked = new Set<string>();
    for (const shown of [subject, header, footer])
      for (const name of (shown && opens.get(keyOf(shown))) ?? [])
        linked.add(name);
    const carried = new Set<string>();
    for (let before = -1; before !== carried.size; ) {
      before = carried.size;
      for (const overlay of overlaySubjects) {
        const name = nameOfOverlay(overlay);
        if (carried.has(name)) continue;
        const found = overlaySettings.get(name);
        const targeted = found
          ? overlayHasPageTrigger(found) && overlayShowsOn(found, subject.slug)
          : false;
        if (!targeted && !linked.has(name)) continue;
        carried.add(name);
        showOn(overlay, landing);
        for (const other of opens.get(keyOf(overlay)) ?? []) linked.add(other);
      }
    }
  }

  /* Links and images ---------------------------------------------------- */

  let linksChecked = 0;
  let imagesChecked = 0;

  /** Whether an `#overlay-…` link opens a live overlay, or why not. */
  function overlayProblem(hash: string, shown: string): Problem | null {
    const overlay = overlayNameFromHref(hash);
    const isLive = overlay ? overlays.get(overlay) : undefined;
    if (isLive) return null;
    return isLive === false
      ? {
          kind: "unpublished-link",
          message: `The link to ${shown} opens an overlay that isn't published`,
        }
      : {
          kind: "broken-link",
          message: `The link to ${shown} opens an overlay that doesn't exist`,
        };
  }
  const opensOverlay = (hash: string) =>
    hash.startsWith("#overlay-") || overlayNameFromHref(hash) !== null;

  /**
   * A `#anchor` that misses on the pages showing the link, or null. `shared`
   * for a header, footer or overlay, shown on pages other than its own.
   */
  function anchorProblem(
    shown: string,
    id: string,
    landings: Landing[],
    shared: boolean,
  ): Problem | null {
    const misses = landings.filter(
      (landing) => !landing.sets.some((ids) => hasId(ids, id)),
    );
    if (!misses.length) return null;
    const count = landings.length;
    const only = landings[0]?.path;
    const where =
      count === 1
        ? shared && only
          ? `the page it's shown on, ${only}`
          : "this page"
        : misses.length === count
          ? `the ${count.toLocaleString("en")} pages it's shown on`
          : `${misses.length.toLocaleString("en")} of the ${count.toLocaleString("en")} pages it's shown on, like ${misses[0]?.path ?? "/"}`;
    // Shown on many pages and right on some: name the page in the link.
    const hit = landings.find((landing) => !misses.includes(landing));
    const fix = hit?.path
      ? `To fix it, put the page in the link, like ${hit.path}#${id}, so it opens the page that has it.`
      : anchorFix(landings[0]);
    return {
      kind: "broken-anchor",
      message: `The link to ${shown} doesn't match anything on ${where}. ${fix}`,
    };
  }

  /** Why a link goes nowhere, null when it lands, or what to look up later. */
  function linkProblem(
    raw: string,
    landings: Landing[] | null,
    shared: boolean,
  ): Problem | Later | null {
    const target = raw.trim();
    if (!target || /^(mailto|tel|sms):/i.test(target)) return null;
    const shown = clipped(target);
    if (target.startsWith("#")) {
      linksChecked++;
      if (specialAnchors.has(target)) return null;
      if (opensOverlay(target)) return overlayProblem(target, shown);
      // Pages the link is on that couldn't be read aren't judged.
      if (!landings?.length) return null;
      return anchorProblem(shown, anchorOf(target), landings, shared);
    }
    let path: string;
    if (/^https?:\/\//i.test(target)) {
      const url = URL.parse(target);
      // Another site's: checked once every page is read.
      if (!url || !origin || url.origin !== origin) return null;
      path = `${url.pathname}${url.hash}`;
    } else if (/^\/(?![/\\])/.test(target)) path = target;
    else return null;
    linksChecked++;
    const bare = bareSitePath(path);
    // App screens (sign-in, the dashboard) aren't site pages: not checked.
    if (!isSitePath(bare)) return null;
    // A library file, checked against the media library.
    if (under(bare, "/media")) {
      const id = mediaIdOf(redirectPath(path));
      return id
        ? { media: id }
        : { kind: "broken-link", message: `The link to ${shown} goes nowhere` };
    }
    // A referral link (PRD 86): one no affiliate has lands on the home page.
    const referral = /^\/r\/([^/]+)$/.exec(bare)?.[1];
    if (referral !== undefined) {
      const key = linkKeySchema.safeParse(referral);
      return key.success
        ? { referral: key.data }
        : {
            kind: "broken-link",
            message: `The link to ${shown} is a referral link no affiliate has, so it lands on the home page`,
          };
    }
    // Other files (/robots.txt, /favicon.ico) aren't pages: not checked.
    if (/\.[a-z0-9]{1,6}$/i.test(bare)) return null;
    if (addresses.has(bare)) {
      const at = path.indexOf("#");
      if (at < 0 || at === path.length - 1) return null;
      const hash = path.slice(at);
      // `/pricing#overlay-newsletter` opens the overlay over that page.
      if (opensOverlay(hash)) return overlayProblem(hash, shown);
      const there = landingByPath.get(bare);
      const id = anchorOf(path);
      if (!there || there.sets.some((ids) => hasId(ids, id))) return null;
      return {
        kind: "broken-anchor",
        message: `The link to ${shown} lands on ${bare}, but nothing there is called “${id}”. ${anchorFix(there)}`,
      };
    }
    const typed = redirectPath(path);
    if (moved.has(typed) || matchRedirect(rules, typed)) return null;
    const { language, path: rest } = splitLanguage(bare, languages);
    const slug = rest === "/" ? homeSlug : rest.replace(/^\/+/, "");
    const page = bySlug.get(slug);
    if (page && pageHasAddress(slug))
      return {
        kind: "unpublished-link",
        message: `The link to ${shown} goes to ${language && page.live ? "a translation" : "a page"} that isn't published`,
      };
    return {
      kind: "broken-link",
      message: `The link to ${shown} goes nowhere`,
    };
  }

  /** "https://example.com/a" for a link to another site; null otherwise. */
  function externalAddress(raw: string) {
    const target = raw.trim();
    const absolute = target.startsWith("//") ? `https:${target}` : target;
    if (!/^https?:\/\//i.test(absolute)) return null;
    const url = URL.parse(absolute);
    if (!url || (origin && url.origin === origin)) return null;
    // The fragment never leaves the browser: one check per address.
    url.hash = "";
    return url.href;
  }

  const groups: (Omit<SiteAuditPage, "issues" | "more"> & {
    all: SiteAuditIssue[];
  })[] = [];
  const groupOf = new Map<string, (typeof groups)[number]>();
  function group(subject: Subject) {
    const key = keyOf(subject);
    let entry = groupOf.get(key);
    if (!entry) {
      entry = {
        kind: subject.kind,
        pageId: subject.pageId,
        language: subject.language,
        title: subject.title,
        path: subject.path,
        editPath: subject.editPath,
        all: [],
      };
      groupOf.set(key, entry);
      groups.push(entry);
    }
    return entry;
  }
  type Entry = (typeof groups)[number];
  type Place = Pick<SiteAuditIssue, "block" | "target">;
  // Decided once every page is read: images whose own alt is empty but
  // which may show the library's, links to library files and referral
  // links (looked up together), and links to other sites (checked last).
  const libraryImages: {
    mediaId: string;
    entry: Entry;
    issue: SiteAuditIssue;
  }[] = [];
  const laterLinks: { later: Later; entry: Entry; place: Place }[] = [];
  const externalUses: { url: string; entry: Entry; place: Place }[] = [];
  const unreadableIssue: SiteAuditIssue = {
    kind: "unchecked-page",
    message:
      "This page couldn't be checked: its published copy couldn't be read. Open it in the editor and publish it again.",
    block: null,
    target: null,
  };

  /** Every check on one subject's copy. */
  function check(subject: Subject, copy: Copy | undefined) {
    const entry = group(subject);
    const landing = subject.path ? landingByPath.get(subject.path) : undefined;
    const landings = landing
      ? [landing]
      : (shownOn.get(keyOf(subject)) ?? null);
    // One problem per address per block: a card grid repeating a link is one fix.
    const seen = new Set<string>();
    const once = (key: string) => {
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    };
    const add = (issue: SiteAuditIssue, mediaId: string | null = null) => {
      if (!once(`${issue.kind}|${issue.block?.id ?? ""}|${issue.target ?? ""}`))
        return;
      if (mediaId) libraryImages.push({ mediaId, entry, issue });
      else entry.all.push(issue);
    };
    const found = (block: SiteAuditIssue["block"]): Found => ({
      link(raw) {
        const target = raw.trim();
        const place = { block, target };
        const url = externalAddress(target);
        if (url) {
          if (once(`external|${block?.id ?? ""}|${target}`))
            externalUses.push({ url, entry, place });
          return;
        }
        const problem = linkProblem(target, landings, !landing);
        if (!problem) return;
        if ("kind" in problem) add({ ...problem, ...place });
        else if (once(`later|${block?.id ?? ""}|${target}`))
          laterLinks.push({ later: problem, entry, place });
      },
      image(src, alt, imageBlock, library) {
        imagesChecked++;
        if (typeof alt === "string" && alt.trim()) return;
        add(
          {
            kind: "missing-alt",
            message: "This image has no alt text",
            block: imageBlock ?? block,
            target: src,
          },
          library ? mediaIdOf(src) : null,
        );
      },
    });
    if (copy?.tree !== undefined) walkTree(copy.tree, found);
    if (copy?.markdown !== undefined) {
      const at = found(null);
      for (const link of renderedTargets(copy.markdown).links) at.link(link);
      for (const image of renderedImages(copy.markdown))
        at.image(image.url, image.alt, {
          id: "body",
          name: "Body",
          text: fileName(image.url),
        });
      if (copy.nextStep?.href)
        found({
          id: "next-step",
          name: "Next step",
          text: words(copy.nextStep.label),
        }).link(copy.nextStep.href);
    }
    if (subject.description !== null) {
      const description = subject.description.trim();
      if (!description)
        add({
          kind: "missing-description",
          message: "This page has no meta description",
          block: null,
          target: null,
        });
      else if (description.length > siteAuditLimits.descriptionMax)
        add({
          kind: "long-description",
          message: `The meta description is ${description.length} characters; search results cut it off after about ${siteAuditLimits.descriptionMax}`,
          block: null,
          target: null,
          length: description.length,
        });
    }
  }

  const total = subjects.length;
  let checked = 0;
  await options.onProgress?.(0, total);
  for (const list of batches(subjects)) {
    inTime();
    const copies = await copiesOf(list);
    for (const subject of list) {
      const key = keyOf(subject);
      const entry = group(subject);
      const before = entry.all.length;
      const queued = [
        libraryImages.length,
        laterLinks.length,
        externalUses.length,
      ] as const;
      try {
        // A page pass one couldn't read fails the same way here.
        if (unreadable.has(key)) throw unreadable.get(key);
        check(subject, copies.get(key));
      } catch (error) {
        entry.all.length = before;
        libraryImages.length = queued[0];
        laterLinks.length = queued[1];
        externalUses.length = queued[2];
        entry.all.push(unreadableIssue);
        options.onPageError?.(
          {
            id: subject.pageId,
            kind: subject.kind,
            language: subject.language,
          },
          error,
        );
      }
      checked++;
    }
    copies.clear();
    await options.onProgress?.(checked, total);
    // Lets the server answer other requests on a big site.
    await yieldToServer();
  }

  /* Library files and referral links ------------------------------------ */

  // An image block with no alt of its own shows the library's; a link to a
  // library file needs the file, public.
  const mediaIds = [
    ...new Set([
      ...libraryImages.map((item) => item.mediaId),
      ...laterLinks.flatMap(({ later }) =>
        "media" in later ? [later.media] : [],
      ),
    ]),
  ];
  const library = new Map<string, { alt: string; visibility: string }>();
  for (const list of chunks(mediaIds, 500)) {
    inTime();
    const rows = await db
      .select({
        id: schema.mediaAssets.id,
        alt: schema.mediaAssets.alt,
        visibility: schema.mediaAssets.visibility,
      })
      .from(schema.mediaAssets)
      .where(inArray(schema.mediaAssets.id, list));
    for (const row of rows) library.set(row.id, row);
  }
  for (const item of libraryImages)
    if (!library.get(item.mediaId)?.alt.trim()) item.entry.all.push(item.issue);
  // A referral link lands where its affiliate sends it while the affiliate
  // is approved: a short link's key or the affiliate's own code.
  const keys = [
    ...new Set(
      laterLinks.flatMap(({ later }) =>
        "referral" in later ? [later.referral] : [],
      ),
    ),
  ];
  const liveKeys = new Set<string>();
  for (const list of chunks(keys, 500)) {
    inTime();
    const approved = eq(schema.affiliates.status, "approved");
    const [links, codes] = await Promise.all([
      db
        .select({ key: schema.affiliateLinks.key })
        .from(schema.affiliateLinks)
        .innerJoin(
          schema.affiliates,
          eq(schema.affiliates.id, schema.affiliateLinks.affiliateId),
        )
        .where(
          and(
            inArray(schema.affiliateLinks.key, list),
            isNull(schema.affiliateLinks.deletedAt),
            isNotNull(schema.affiliates.code),
            approved,
          ),
        ),
      db
        .select({ code: schema.affiliates.code })
        .from(schema.affiliates)
        .where(and(inArray(schema.affiliates.code, list), approved)),
    ]);
    for (const row of links) liveKeys.add(row.key);
    for (const row of codes) if (row.code) liveKeys.add(row.code);
  }
  for (const { later, entry, place } of laterLinks) {
    const shown = clipped(place.target ?? "");
    if ("media" in later) {
      const file = library.get(later.media);
      if (file?.visibility === "public") continue;
      entry.all.push({
        kind: "broken-link",
        message: file
          ? `The link to ${shown} goes to a private file in the media library, which visitors can't open`
          : `The link to ${shown} goes to a file that isn't in the media library any more`,
        ...place,
      });
    } else if (!liveKeys.has(later.referral))
      entry.all.push({
        kind: "broken-link",
        message: `The link to ${shown} is a referral link no approved affiliate has, so it lands on the home page`,
        ...place,
      });
  }

  /* Slow pages (PRD 69) ------------------------------------------------- */

  inTime();
  const speed = await createSpeed(db, { now: () => now }).summary({
    days: siteAuditLimits.speedDays,
  });
  const subjectByPath = new Map(
    subjects
      .filter((subject) => subject.path)
      .map((subject) => [subject.path as string, subject]),
  );
  // Addresses that read the same ("/Pricing/" and "/pricing") are one page:
  // for each number, the reading with the most visits.
  type Reading = { metric: VitalMetric; p75: number; samples: number };
  const slowByPath = new Map<string, Map<VitalMetric, Reading>>();
  for (const row of speed.pages) {
    const path = bareSitePath(row.path);
    for (const metric of slowMetrics) {
      const stat = row.metrics[metric];
      if (stat.p75 === null || stat.samples < vitalsLimits.minSamples) continue;
      const readings = slowByPath.get(path) ?? new Map<VitalMetric, Reading>();
      const best = readings.get(metric);
      if (!best || stat.samples > best.samples)
        readings.set(metric, { metric, p75: stat.p75, samples: stat.samples });
      slowByPath.set(path, readings);
    }
  }
  for (const [path, readings] of slowByPath) {
    const metrics = slowMetrics.flatMap((metric) => {
      const reading = readings.get(metric);
      return reading && vitalBand(metric, reading.p75) === "poor"
        ? [reading]
        : [];
    });
    if (!metrics.length) continue;
    // Only addresses the site still answers at.
    const subject =
      subjectByPath.get(path) ??
      (addresses.has(path)
        ? ({
            kind: "other",
            pageId: null,
            language: null,
            title: path,
            path,
            editPath: null,
            source: null,
            description: null,
            slug: null,
          } satisfies Subject)
        : null);
    if (!subject) continue;
    group(subject).all.push({
      kind: "slow-page",
      message: slowPageText(metrics),
      block: null,
      target: null,
      metrics,
    });
  }

  /* Pages to refresh ---------------------------------------------------- */

  // When each live page's content last changed: its newest version that
  // changed something (or its first, or the copy from before history),
  // else its last publish.
  inTime();
  const changes = await db.execute<{
    id: string;
    changed_at: Date | string | null;
  }>(sql`
    select p.id, coalesce((
      select max(v.created_at) from page_versions v
      where v.page_id = p.id and (
        coalesce((v.changes->>'added')::int, 0)
          + coalesce((v.changes->>'changed')::int, 0)
          + coalesce((v.changes->>'removed')::int, 0)
          + coalesce((v.changes->>'moved')::int, 0) > 0
        or jsonb_array_length(coalesce(v.changes->'fields', '[]'::jsonb)) > 0
        or v.changes ? 'first' or v.changes ? 'baseline')
    ), p.published_at) as changed_at
    from pages p
    where p.published is not null`);
  const staleBefore = now.getTime() - staleDays * dayMs;
  const stale: SiteAuditStale[] = [];
  for (const row of changes.rows) {
    if (!row.changed_at) continue;
    const at = new Date(row.changed_at);
    if (at.getTime() >= staleBefore) continue;
    const page = liveById.get(row.id);
    if (!page || !pageHasAddress(page.slug)) continue;
    stale.push({
      pageId: page.id,
      title: page.liveTitle || page.title,
      path: pagePath(page.slug),
      editPath: editor(page.id),
      changedAt: at.toISOString(),
      days: Math.floor((now.getTime() - at.getTime()) / dayMs),
    });
  }
  stale.sort(
    (a, b) =>
      a.changedAt.localeCompare(b.changedAt) || a.path.localeCompare(b.path),
  );

  /* Links to other sites ------------------------------------------------ */

  // Each address once, a few at a time, up to the limit; none started once
  // the time left is less than one check takes, so the run ends in time.
  const urls = [...new Set(externalUses.map((use) => use.url))];
  const wanted = options.probe
    ? urls.slice(0, siteAuditLimits.externalLinks)
    : [];
  const margin = siteAuditLimits.externalTimeoutSeconds * 1000;
  if (wanted.length)
    await options.onProgress?.(total, total, {
      checked: 0,
      total: wanted.length,
    });
  const results = options.probe
    ? await probeAll(wanted, options.probe, {
        atOnce: siteAuditLimits.externalAtOnce,
        stop: () => performance.now() > deadline - margin,
        onResult: (done) =>
          options.onProgress?.(total, total, {
            checked: done,
            total: wanted.length,
          }),
      })
    : new Map();
  for (const { url, entry, place } of externalUses) {
    const result = results.get(url);
    if (!result) continue;
    linksChecked++;
    if (result.status === "ok") continue;
    const shown = clipped(place.target ?? url);
    entry.all.push(
      result.status === "broken"
        ? {
            kind: "broken-link",
            message: `The link to ${shown} answers ${result.code}: ${result.code === 410 ? "the page has been removed" : "there's no page there"}`,
            ...place,
          }
        : {
            kind: "unreachable-link",
            message: `The link to ${shown} couldn't be reached: ${result.reason}`,
            ...place,
          },
    );
  }

  /* Counts, order and limits -------------------------------------------- */

  const counts: SiteAuditCounts = {
    links: 0,
    alt: 0,
    descriptions: 0,
    speed: 0,
    unreachable: 0,
    unchecked: 0,
    stale: stale.length,
  };
  const rank = (issue: SiteAuditIssue) =>
    siteAuditGroupIds.indexOf(siteAuditGroupOf(issue.kind));
  const kindRank: SiteAuditPageKind[] = [
    "page",
    "translation",
    "answer",
    "other",
    "header",
    "footer",
    "not-found",
    "overlay",
  ];
  const withIssues = groups.filter((entry) => entry.all.length);
  for (const entry of withIssues)
    for (const issue of entry.all) counts[siteAuditGroupOf(issue.kind)]++;
  withIssues.sort(
    (a, b) =>
      b.all.length - a.all.length ||
      kindRank.indexOf(a.kind) - kindRank.indexOf(b.kind) ||
      (a.path ?? a.title).localeCompare(b.path ?? b.title) ||
      (a.language ?? "").localeCompare(b.language ?? ""),
  );
  // What a run keeps: the first problems, page by page; pages with none
  // kept are only counted.
  let room: number = siteAuditLimits.issues;
  let truncated = false;
  let pagesLeftOut = 0;
  const kept: SiteAuditPage[] = [];
  for (const { all, ...entry } of withIssues) {
    const sorted = [...all].sort(
      (a, b) => rank(a) - rank(b) || a.message.localeCompare(b.message),
    );
    const issues = sorted.slice(
      0,
      Math.max(0, Math.min(room, siteAuditLimits.issuesPerPage)),
    );
    room -= issues.length;
    if (issues.length < sorted.length) truncated = true;
    if (!issues.length) {
      pagesLeftOut++;
      continue;
    }
    kept.push({ ...entry, issues, more: sorted.length - issues.length });
  }
  return {
    checkedAt: now.toISOString(),
    staleDays,
    checked: {
      pages: subjects.length,
      links: linksChecked,
      images: imagesChecked,
    },
    counts,
    externalLinks: externalUses.length,
    externalChecked: results.size,
    externalSkipped: urls.length - results.size,
    pages: kept,
    stale: stale.slice(0, siteAuditLimits.stale),
    truncated,
    pagesLeftOut,
  };
}

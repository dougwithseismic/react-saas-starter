/*
 * An answer's body: Markdown with GitHub tables and lists, rendered the same
 * on the public page and in the editor's live preview. ## and ### headings
 * get the anchors `answerOutline` lists under "On this page"; links inside
 * the site go through the router. A page can add its own syntax (the docs'
 * ::video lines) with `extend`. With `termLinks` (PRD 96), the first
 * mention of each glossary term links to it with its definition card,
 * outside headings, links and code; links written to a term get it too.
 * The linker walks the same Markdown tree the server's does (contracts'
 * linkTermsInMarkdown), so the page and its terms agree. The page editor's
 * canvas uses `LiveMarkdown`, the same output a section at a time.
 */
import {
  glossarySlugOf,
  headingId,
  linkTermsInMarkdown,
  markdownTermLinks,
  markdownText,
  parseMarkdown,
  termLinkState,
} from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { Fragment, memo, type ReactNode, useMemo, useRef } from "react";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  MarkdownTermContext,
  MarkdownTermLink,
  type MarkdownTermLinks,
} from "../glossary/links";
import { MarkdownPre, rehypeCodeMeta } from "../markdown/code-block";
import { useMediaImage } from "../site/kit/media";

type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};
const hastText = (node: HastNode): string =>
  node.type === "text"
    ? (node.value ?? "")
    : (node.children ?? []).map(hastText).join("");

/**
 * Ids for ## and ### in document order, the same as `answerOutline`. A
 * section of a longer text starts from the ids before it (`seen`).
 */
function rehypeAnswerHeadings(options?: { seen?: Map<string, number> }) {
  return (tree: HastNode) => {
    const seen = new Map(options?.seen);
    const walk = (node: HastNode) => {
      if (node.type === "element" && /^h[23]$/.test(node.tagName ?? ""))
        node.properties = {
          ...node.properties,
          id: headingId(hastText(node).trim(), seen),
        };
      else node.children?.forEach(walk);
    };
    walk(tree);
  };
}

// A text column is about 760px at most, wherever the body shows.
const imageSizes = "(min-width: 800px) 760px, 100vw";

/**
 * A library image with its sizes as `srcset`, width and height, blurred
 * placeholder and alt text when the page carries its entry (PRD 75: the
 * site page's media, an answer's, the store's, or the editor's); any other
 * address as written.
 */
function MarkdownImage({ src, alt }: { src: string; alt: string }) {
  const image = useMediaImage(src, alt, { sizes: imageSizes });
  return <img {...image} src={image.src || undefined} alt={image.alt} />;
}

const heading =
  (Tag: "h2" | "h3") =>
  ({ children, id }: { children?: ReactNode; id?: string }) => (
    <Tag id={id}>{children}</Tag>
  );

const components: Components = {
  // The question is the page's only h1; a stray # reads as a section.
  h1: heading("h2"),
  h2: heading("h2"),
  h3: heading("h3"),
  a: ({ href = "", children, ...props }) =>
    // A term's page, or its translation's under a language prefix.
    glossarySlugOf(href) ? (
      <MarkdownTermLink
        href={href}
        auto={"data-term" in props}
        fallback={<Link to={href}>{children}</Link>}
      >
        {children}
      </MarkdownTermLink>
    ) : href.startsWith("/") && !href.startsWith("//") ? (
      <Link to={href}>{children}</Link>
    ) : href.startsWith("#") ? (
      <a href={href}>{children}</a>
    ) : (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ),
  img: ({ src, alt }) => (
    <MarkdownImage src={typeof src === "string" ? src : ""} alt={alt ?? ""} />
  ),
  pre: ({ children }) => <MarkdownPre>{children}</MarkdownPre>,
  table: ({ children }) => (
    <div className="answer-table">
      <table>{children}</table>
    </div>
  ),
};

type Plugins = NonNullable<Options["remarkPlugins"]>;
const remarkPlugins: Plugins = [remarkGfm];
const rehypePlugins = [rehypeAnswerHeadings, rehypeCodeMeta];

type MarkdownTree = Parameters<typeof linkTermsInMarkdown>[0];

/**
 * Links the first mention of each term in the Markdown tree as parsed,
 * before a page's own syntax (the docs' ::video lines) changes it.
 */
function remarkTermLinks(options: MarkdownTermLinks) {
  return (tree: MarkdownTree, file: { value?: unknown }) => {
    linkTermsInMarkdown(
      tree,
      options.matcher,
      termLinkState({
        skip: options.skip,
        current: options.current,
        only: options.only,
      }),
      String(file.value ?? ""),
    );
  };
}

/** More remark plugins and components; keep it a module constant. */
export type MarkdownExtension = {
  remarkPlugins: NonNullable<Options["remarkPlugins"]>;
  components: Components;
};

/** Memoised: the editor's preview re-renders on every keystroke elsewhere. */
export const AnswerMarkdown = memo(function AnswerMarkdown({
  body,
  extend,
  termLinks,
}: {
  body: string;
  extend?: MarkdownExtension;
  /** Glossary term links (useMarkdownTermLinks); keep it stable. */
  termLinks?: MarkdownTermLinks;
}) {
  const plugins = useMemo<Plugins>(
    () => [
      ...remarkPlugins,
      ...(termLinks?.auto
        ? ([[remarkTermLinks, termLinks]] satisfies Plugins)
        : []),
      ...(extend?.remarkPlugins ?? []),
    ],
    [extend, termLinks],
  );
  const parts = useMemo(
    () => (extend ? { ...components, ...extend.components } : components),
    [extend],
  );
  return (
    <div className="answer-body">
      <MarkdownTermContext.Provider value={termLinks ?? null}>
        <ReactMarkdown
          remarkPlugins={plugins}
          rehypePlugins={rehypePlugins}
          components={parts}
          skipHtml
        >
          {body}
        </ReactMarkdown>
      </MarkdownTermContext.Provider>
    </div>
  );
});

/*
 * Where a text can be cut into sections that render alone exactly as they
 * do whole: before each `#` heading at the start of a line, outside fenced
 * code. Such a line always ends the list, quote, table or paragraph before
 * it. Null when it can't be cut: reference links and footnotes are defined
 * once for the whole text, an HTML block can run over a heading line, and
 * an indented fence (in a list) with an unindented line in it may have been
 * ended by that line.
 */
export function markdownSections(body: string): string[] | null {
  if (/^ {0,3}(\[[^\]\n]+\]:|<[A-Za-z!?/])/m.test(body)) return null;
  const lines = body.split("\n");
  const sections: string[] = [];
  let start = 0;
  let fence = "";
  let indented = false;
  for (const [index, line] of lines.entries()) {
    const [, indent = "", run = "", rest = ""] =
      /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    if (fence) {
      if (run[0] === fence[0] && run.length >= fence.length && !rest.trim())
        fence = "";
      else if (indented && /^\S/.test(line)) return null;
      continue;
    }
    // A backtick fence's info string has no backticks; with one it's code.
    if (run && !(run[0] === "`" && rest.includes("`"))) {
      fence = run;
      indented = indent.length > 0;
      continue;
    }
    if (index > start && /^#{1,6}(\s|$)/.test(line)) {
      sections.push(lines.slice(start, index).join("\n"));
      start = index;
    }
  }
  sections.push(lines.slice(start).join("\n"));
  return sections;
}

/** A section's ## and ### ids before `seen`, read as `answerOutline` reads them. */
function sectionHeadings(source: string) {
  const ids: string[] = [];
  let fenced = false;
  for (const line of source.split("\n")) {
    if (/^\s{0,3}(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) continue;
    const match = /^\s{0,3}#{2,3}\s+(.+?)\s*#*\s*$/.exec(line);
    if (match?.[1]) ids.push(headingId(markdownText(match[1])));
  }
  return ids;
}

/**
 * Where the term linker stands as a section starts: the terms the whole
 * text links by hand, the ones linked before it, and how many links so far,
 * each a plain value so a section's memo holds while those stay the same.
 */
type SectionTerms = { seeded: string; linked: string; count: number };

const ids = (list: string) => (list ? list.split(",") : []);

/** The linker's state as a section starts, from `SectionTerms`. */
function sectionState(links: MarkdownTermLinks, terms: SectionTerms) {
  const state = termLinkState({
    skip: links.skip,
    current: links.current,
    only: links.only,
  });
  for (const id of [...ids(terms.seeded), ...ids(terms.linked)])
    state.linked.add(id);
  state.count = terms.count;
  return state;
}

/** `remarkTermLinks` for one section, starting where the text before left off. */
function remarkSectionTermLinks({
  links,
  terms,
}: {
  links: MarkdownTermLinks;
  terms: SectionTerms;
}) {
  return (tree: MarkdownTree, file: { value?: unknown }) => {
    linkTermsInMarkdown(
      tree,
      links.matcher,
      sectionState(links, terms),
      String(file.value ?? ""),
    );
  };
}

/**
 * Each section's `SectionTerms`, worked out as the whole text's linker would
 * reach it: the hand links of every section first, then each section's
 * mentions in order. A section is read again only when it, or where the
 * linker stands as it starts, changed: typing in one section reads that
 * one, and the ones after it only if it changed what they link.
 */
function useSectionTerms(
  sources: readonly string[] | null,
  links: MarkdownTermLinks | undefined,
): SectionTerms[] | null {
  const cache = useRef<{
    links: MarkdownTermLinks | undefined;
    hand: Map<string, string[]>;
    runs: Map<string, { found: string[]; count: number }>;
  }>({ links: undefined, hand: new Map(), runs: new Map() });
  return useMemo(() => {
    if (!sources || !links?.auto) return null;
    const { matcher } = links;
    if (cache.current.links !== links)
      cache.current = { links, hand: new Map(), runs: new Map() };
    const hand = new Map<string, string[]>();
    const seeded = new Set<string>();
    for (const source of sources) {
      const known =
        hand.get(source) ??
        cache.current.hand.get(source) ??
        [...markdownTermLinks(source)].flatMap((slug) => {
          const term = matcher.bySlug.get(slug);
          return term ? [term.id] : [];
        });
      hand.set(source, known);
      for (const id of known) seeded.add(id);
    }
    const seed = [...seeded].sort().join(",");
    const runs = new Map<string, { found: string[]; count: number }>();
    const linked: string[] = [];
    let count = 0;
    const out = sources.map((source) => {
      const terms = { seeded: seed, linked: linked.join(","), count };
      const key = `${seed}|${terms.linked}|${count}\u0000${source}`;
      let after = runs.get(key) ?? cache.current.runs.get(key);
      if (!after) {
        const state = sectionState(links, terms);
        const found =
          state.count >= state.max
            ? []
            : linkTermsInMarkdown(
                parseMarkdown(source),
                matcher,
                state,
                source,
              );
        after = { found, count: state.count };
      }
      runs.set(key, after);
      linked.push(...after.found);
      count = after.count;
      return terms;
    });
    cache.current = { links, hand, runs };
    return out;
  }, [sources, links]);
}

const MarkdownSection = memo(function MarkdownSection({
  source,
  seen,
  extend,
  links,
  termSeed,
  termLinked,
  termCount,
}: {
  source: string;
  /** Earlier headings with this section's ids: "id count" per line. */
  seen: string;
  extend?: MarkdownExtension;
  /** Term links, with where the linker stands as this section starts. */
  links?: MarkdownTermLinks;
  termSeed?: string;
  termLinked?: string;
  termCount?: number;
}) {
  const plugins = useMemo<Options["rehypePlugins"]>(() => {
    const counts = seen
      .split("\n")
      .filter(Boolean)
      .map((line): [string, number] => {
        const [id = "", count = "0"] = line.split(" ");
        return [id, Number(count)];
      });
    return [[rehypeAnswerHeadings, { seen: new Map(counts) }], rehypeCodeMeta];
  }, [seen]);
  const remark = useMemo<Plugins>(
    () => [
      ...remarkPlugins,
      ...(links?.auto && termCount !== undefined
        ? ([
            [
              remarkSectionTermLinks,
              {
                links,
                terms: {
                  seeded: termSeed ?? "",
                  linked: termLinked ?? "",
                  count: termCount,
                },
              },
            ],
          ] satisfies Plugins)
        : []),
      ...(extend?.remarkPlugins ?? []),
    ],
    [extend, links, termSeed, termLinked, termCount],
  );
  const parts = useMemo(
    () => (extend ? { ...components, ...extend.components } : components),
    [extend],
  );
  return (
    <ReactMarkdown
      remarkPlugins={remark}
      rehypePlugins={plugins}
      components={parts}
      skipHtml
    >
      {source}
    </ReactMarkdown>
  );
});

/**
 * `AnswerMarkdown` for the page editor's canvas, which re-renders as the
 * author types: the same output, rendered a section at a time with each
 * section memoised, so a change re-renders only the section it's in. A
 * 60,000-character article rendered whole took about 200ms a time.
 */
export const LiveMarkdown = memo(function LiveMarkdown({
  body,
  extend,
  termLinks,
}: {
  body: string;
  /** As AnswerMarkdown's; keep it a module constant. */
  extend?: MarkdownExtension;
  /** As AnswerMarkdown's; keep it stable. */
  termLinks?: MarkdownTermLinks;
}) {
  const sections = useMemo(() => {
    const parts = markdownSections(body);
    if (!parts) return null;
    const counts = new Map<string, number>();
    const keys = new Map<string, number>();
    return parts
      .filter((source) => source.trim())
      .map((source) => {
        const ids = sectionHeadings(source);
        const seen = [...new Set(ids)]
          .filter((id) => counts.has(id))
          .map((id) => `${id} ${counts.get(id)}`)
          .join("\n");
        for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
        // Keyed by the heading it starts with, so typing in one section leaves
        // the others' elements as they were.
        const first = source.split("\n", 1)[0] ?? "";
        const repeat = keys.get(first) ?? 0;
        keys.set(first, repeat + 1);
        return { key: `${repeat} ${first}`, source, seen };
      });
  }, [body]);
  // A term links at its first mention in the whole text: each section
  // starts where the linker left off in the ones before it.
  const sources = useMemo(
    () => sections?.map((section) => section.source) ?? null,
    [sections],
  );
  const terms = useSectionTerms(sources, termLinks);
  if (!sections)
    return <AnswerMarkdown body={body} extend={extend} termLinks={termLinks} />;
  return (
    <div className="answer-body">
      <MarkdownTermContext.Provider value={termLinks ?? null}>
        {sections.map(({ key, source, seen }, index) => (
          // The line break react-markdown puts between blocks, so the markup
          // is the page's to the byte.
          <Fragment key={key}>
            {index > 0 && "\n"}
            <MarkdownSection
              source={source}
              seen={seen}
              extend={extend}
              links={terms ? termLinks : undefined}
              termSeed={terms?.[index]?.seeded}
              termLinked={terms?.[index]?.linked}
              termCount={terms?.[index]?.count}
            />
          </Fragment>
        ))}
      </MarkdownTermContext.Provider>
    </div>
  );
});

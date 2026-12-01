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
  headingId,
  linkTermsInMarkdown,
  markdownText,
  termLinkState,
} from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { Fragment, memo, type ReactNode, useMemo } from "react";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  MarkdownTermContext,
  MarkdownTermLink,
  type MarkdownTermLinks,
} from "../glossary/links";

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
    href.startsWith("/glossary/") ? (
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
    <img
      src={typeof src === "string" ? src : undefined}
      alt={alt ?? ""}
      loading="lazy"
    />
  ),
  table: ({ children }) => (
    <div className="answer-table">
      <table>{children}</table>
    </div>
  ),
};

type Plugins = NonNullable<Options["remarkPlugins"]>;
const remarkPlugins: Plugins = [remarkGfm];
const rehypePlugins = [rehypeAnswerHeadings];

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

const MarkdownSection = memo(function MarkdownSection({
  source,
  seen,
}: {
  source: string;
  /** Earlier headings with this section's ids: "id count" per line. */
  seen: string;
}) {
  const plugins = useMemo<Options["rehypePlugins"]>(() => {
    const counts = seen
      .split("\n")
      .filter(Boolean)
      .map((line): [string, number] => {
        const [id = "", count = "0"] = line.split(" ");
        return [id, Number(count)];
      });
    return [[rehypeAnswerHeadings, { seen: new Map(counts) }]];
  }, [seen]);
  return (
    <ReactMarkdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={plugins}
      components={components}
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
  termLinks,
}: {
  body: string;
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
  // A term links at its first mention in the whole text, which a section
  // can't know on its own: text that links terms renders whole.
  if (!sections || termLinks?.auto)
    return <AnswerMarkdown body={body} termLinks={termLinks} />;
  return (
    <div className="answer-body">
      <MarkdownTermContext.Provider value={termLinks ?? null}>
        {sections.map(({ key, source, seen }, index) => (
          // The line break react-markdown puts between blocks, so the markup
          // is the page's to the byte.
          <Fragment key={key}>
            {index > 0 && "\n"}
            <MarkdownSection source={source} seen={seen} />
          </Fragment>
        ))}
      </MarkdownTermContext.Provider>
    </div>
  );
});

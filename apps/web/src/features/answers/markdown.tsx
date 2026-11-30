/*
 * An answer's body: Markdown with GitHub tables and lists, rendered the same
 * on the public page and in the editor's live preview. ## and ### headings
 * get the anchors `answerOutline` lists under "On this page"; links inside
 * the site go through the router. A page can add its own syntax (the docs'
 * ::video lines) with `extend`.
 */
import { headingId } from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { memo, type ReactNode, useMemo } from "react";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";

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

/** Ids for ## and ### in document order, the same as `answerOutline`. */
function rehypeAnswerHeadings() {
  return (tree: HastNode) => {
    const seen = new Map<string, number>();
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
  a: ({ href = "", children }) =>
    href.startsWith("/") && !href.startsWith("//") ? (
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

const remarkPlugins = [remarkGfm];
const rehypePlugins = [rehypeAnswerHeadings];

/** More remark plugins and components; keep it a module constant. */
export type MarkdownExtension = {
  remarkPlugins: NonNullable<Options["remarkPlugins"]>;
  components: Components;
};

/** Memoised: the editor's preview re-renders on every keystroke elsewhere. */
export const AnswerMarkdown = memo(function AnswerMarkdown({
  body,
  extend,
}: {
  body: string;
  extend?: MarkdownExtension;
}) {
  const plugins = useMemo(
    () =>
      extend ? [...remarkPlugins, ...extend.remarkPlugins] : remarkPlugins,
    [extend],
  );
  const parts = useMemo(
    () => (extend ? { ...components, ...extend.components } : components),
    [extend],
  );
  return (
    <div className="answer-body">
      <ReactMarkdown
        remarkPlugins={plugins}
        rehypePlugins={rehypePlugins}
        components={parts}
        skipHtml
      >
        {body}
      </ReactMarkdown>
    </div>
  );
});

/*
 * A short field as visitors see it (PRD 97 part B): an author's bio, a
 * topic's description, a form's Paragraph and step intro. Plain text shows
 * as typed, as it always has; once formatted it's Markdown (bold, italic,
 * code, links and lists), rendered on the server like the rest of the page
 * in the element's own type style.
 */
import { isMarkdownFormat } from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import type { CSSProperties, ElementType, ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import "./short-text.css";

const remarkPlugins = [remarkGfm];

// A short field has no headings, images or tables of its own; written in
// Markdown anyway, a heading reads as a bold line and an image as nothing.
const strongLine = ({ children }: { children?: ReactNode }) => (
  <p>
    <strong>{children}</strong>
  </p>
);
const components: Components = {
  h1: strongLine,
  h2: strongLine,
  h3: strongLine,
  h4: strongLine,
  h5: strongLine,
  h6: strongLine,
  img: () => null,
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
};

export function ShortText({
  text,
  format,
  as: Tag = "p",
  className,
  style,
}: {
  text: string;
  /** The field's format: "markdown" once formatted. */
  format?: string | null;
  /** The element plain text shows in; formatted, a div of paragraphs. */
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
}) {
  if (!isMarkdownFormat(format))
    return (
      <Tag className={className} style={style}>
        {text}
      </Tag>
    );
  return (
    <div
      className={className ? `${className} short-text` : "short-text"}
      style={style}
    >
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        components={components}
        skipHtml
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

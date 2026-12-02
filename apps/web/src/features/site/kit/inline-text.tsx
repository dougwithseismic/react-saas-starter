// biome-ignore-all lint/suspicious/noArrayIndexKey: the text's runs and their parts have no identity but their place
/*
 * A Text block's inline Markdown on the page (PRD 97 part B): bold, italic,
 * inline code and links, rendered on the server like the rest of the page,
 * with no editor loaded. The canvas renders it with this too, and its inline
 * editor makes the same elements (strong, em, code, a), so text looks the
 * same published, on the canvas and while it's being typed. Line breaks show
 * as typed (the block's white-space keeps them).
 */
import {
  type InlineRun,
  inlineMarkdownRuns,
  refusedScheme,
} from "@repo/contracts";
import { Fragment, type ReactNode, useMemo } from "react";

type Phrasing = InlineRun["children"][number];

/** How a link renders: the site's own (SiteLink), or null for none. */
export type InlineLink = (props: {
  href: string;
  children: ReactNode;
}) => ReactNode;

function phrasing(
  nodes: readonly Phrasing[],
  link: InlineLink | null,
): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return node.value;
      case "break":
        return "\n";
      case "inlineCode":
        return <code key={index}>{node.value}</code>;
      case "strong":
        return <strong key={index}>{phrasing(node.children, link)}</strong>;
      case "emphasis":
        return <em key={index}>{phrasing(node.children, link)}</em>;
      case "link": {
        const words = phrasing(node.children, link);
        // Inside a link box, or an address the site won't follow: the words.
        return (
          <Fragment key={index}>
            {link && !refusedScheme(node.url)
              ? link({ href: node.url, children: words })
              : words}
          </Fragment>
        );
      }
      default:
        return (
          <Fragment key={index}>
            {phrasing((node as { children?: Phrasing[] }).children ?? [], link)}
          </Fragment>
        );
    }
  });
}

export function InlineMarkdown({
  text,
  link,
}: {
  text: string;
  link: InlineLink | null;
}) {
  const runs = useMemo(() => inlineMarkdownRuns(text), [text]);
  return runs.map((run, index) => (
    <Fragment key={index}>
      {run.gap}
      {phrasing(run.children, link)}
    </Fragment>
  ));
}

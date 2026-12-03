// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import {
  articleStarter,
  type LinkTerm,
  siteTemplate,
  templateAnswers,
  templateContent,
  termMatcher,
} from "@repo/contracts";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  AnswerMarkdown,
  LiveMarkdown,
  markdownSections,
} from "../src/features/answers/markdown";
import { docVideoMarkdown } from "../src/features/docs/doc-video";
import type { MarkdownTermLinks } from "../src/features/glossary/links";
import { MediaContext } from "../src/features/site/kit/media";

/*
 * The page editor's canvas renders an article a section at a time (PRD 97),
 * so a pause in typing re-renders the section it's in, not 60,000
 * characters. It must render exactly what the public page does.
 */

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    children,
  }: {
    to: string;
    params?: { slug?: string };
    children?: ReactNode;
  }) => <a href={to.replace("$slug", params?.slug ?? "$slug")}>{children}</a>,
}));

const whole = (body: string, termLinks?: MarkdownTermLinks) =>
  renderToStaticMarkup(<AnswerMarkdown body={body} termLinks={termLinks} />);
const live = (body: string, termLinks?: MarkdownTermLinks) =>
  renderToStaticMarkup(<LiveMarkdown body={body} termLinks={termLinks} />);

const term = (
  slug: string,
  name: string,
  aliases: string[] = [],
): LinkTerm => ({
  id: `term_${slug}`,
  slug,
  name,
  aliases,
  shortDefinition: `${name}, defined in a sentence.`,
  autoLink: true,
});
const terms = [
  term("churn-rate", "Churn rate", ["churn"]),
  term("revenue", "Revenue"),
  term("monthly-recurring-revenue", "Monthly recurring revenue", ["MRR"]),
  ...Array.from({ length: 12 }, (_, index) =>
    term(`metric-${index}`, `Metric ${"abcdefghijkl"[index]}`),
  ),
];
const matcher = termMatcher(terms);
const linksTo = (html: string) =>
  [...html.matchAll(/href="\/glossary\/([^"]+)"/g)].map((match) => match[1]);

function corpus() {
  const items: [string, string][] = [];
  for (const page of siteTemplate)
    for (const node of Object.values(templateContent(page)))
      if (node.type.resolvedName === "Article")
        items.push([page.slug, String(node.props.markdown ?? "")]);
  items.push(["article starter", articleStarter.markdown]);
  for (const answer of templateAnswers.answers)
    items.push([answer.slug, answer.body]);
  for (const folder of ["public", "handbook"]) {
    const dir = new URL(`../../../docs/${folder}/`, import.meta.url);
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".md")))
      items.push([
        `${folder}/${file}`,
        readFileSync(new URL(file, dir), "utf8").replace(
          /^---\n[\s\S]*?\n---\n+/,
          "",
        ),
      ]);
  }
  return items;
}

describe("live markdown", () => {
  // The largest handbook pages run to a few hundred KB, which can take longer
  // than the default 5 s while other suites run.
  it.each(corpus())(
    "renders %s as the page does",
    (_name, body) => {
      expect(live(body)).toBe(whole(body));
    },
    30_000,
  );

  it("cuts before each heading, outside code", () => {
    expect(
      markdownSections(
        "Intro\n## One\n- a\n## Two\n```\n## not a heading\n```\n### Three",
      ),
    ).toEqual([
      "Intro",
      "## One\n- a",
      "## Two\n```\n## not a heading\n```",
      "### Three",
    ]);
    expect(markdownSections("~~~~\n## code\n~~~\n## still code\n~~~~")).toEqual(
      ["~~~~\n## code\n~~~\n## still code\n~~~~"],
    );
  });

  it("keeps whole what can't be cut", () => {
    // Defined once for the whole text.
    expect(markdownSections("See [the docs][1].\n\n## A\n\n[1]: /docs")).toBe(
      null,
    );
    expect(markdownSections("A note.[^1]\n\n## B\n\n[^1]: Why.")).toBe(null);
    // An HTML block runs to a blank line, over a heading.
    expect(markdownSections("<div>\n## Inside\n</div>")).toBe(null);
    // A list's fence, ended (or not) by an unindented line.
    expect(markdownSections("- a\n\n  ```\nplain\n## B\n  ```")).toBe(null);
  });

  it("numbers repeated headings across sections as the outline does", () => {
    const body =
      "## Set up\n\nOne.\n\n## Details\n\n## Set up\n\nTwo.\n\n### Set up\n\n## Set *up*";
    const html = live(body);
    expect(html).toBe(whole(body));
    expect(
      [...html.matchAll(/id="([^"]+)"/g)].map((match) => match[1]),
    ).toEqual(["set-up", "details", "set-up-1", "set-up-2", "set-up-3"]);
  });

  it("links each term at its first mention in the whole text", () => {
    const auto: MarkdownTermLinks = { matcher, auto: true };
    const body = [
      "Revenue matters.",
      "## Churn\n\nChurn eats revenue. MRR too.",
      "## Again\n\nChurn and revenue, again; [churn rate](/glossary/churn-rate).",
      "## Late\n\nA [hand link](/glossary/monthly-recurring-revenue) later on.",
    ].join("\n\n");
    const html = live(body, auto);
    expect(html).toBe(whole(body, auto));
    // Churn rate and MRR are linked by hand further down, so their earlier
    // mentions aren't; revenue only where it's first mentioned.
    expect(linksTo(html)).toEqual([
      "revenue",
      "churn-rate",
      "monthly-recurring-revenue",
    ]);
  });

  it("stops at the page's cap across sections", () => {
    const auto: MarkdownTermLinks = { matcher, auto: true };
    const body = Array.from(
      { length: 12 },
      (_, index) => `## Part ${index}\n\nMetric ${"abcdefghijkl"[index]} here.`,
    ).join("\n\n");
    const html = live(body, auto);
    expect(html).toBe(whole(body, auto));
    expect(linksTo(html)).toHaveLength(10);
  });

  it("keeps skipped terms, the term's own page and a plan's list", () => {
    const body =
      "Churn and revenue.\n\n## More\n\nMRR, churn, revenue, Metric a.";
    for (const termLinks of [
      { matcher, auto: true, skip: ["term_revenue"] },
      { matcher, auto: true, current: "term_churn-rate" },
      { matcher, auto: true, only: ["term_metric-0", "term_revenue"] },
      { matcher, auto: false },
    ] satisfies MarkdownTermLinks[])
      expect(live(body, termLinks)).toBe(whole(body, termLinks));
  });

  it("renders a page's own syntax the same", () => {
    const id = "a".repeat(32);
    const entries = {
      [id]: {
        width: null,
        height: null,
        alt: "",
        focus: null,
        placeholder: null,
        color: null,
        src: "/media/tour.mp4",
        srcset: "",
        video: {
          sources: [{ src: "/media/tour.mp4", type: "video/mp4" }],
          poster: null,
          captions: null,
          uploadedAt: "2026-12-01T00:00:00.000Z",
        },
      },
    };
    const body = `Intro\n\n## Watch\n\n::video{src="media:${id}" title="A *tour*"}\n\nAfter.`;
    const render = (node: ReactNode) =>
      renderToStaticMarkup(
        <MediaContext.Provider value={{ entries }}>
          {node}
        </MediaContext.Provider>,
      );
    const html = render(<LiveMarkdown body={body} extend={docVideoMarkdown} />);
    expect(html).toBe(
      render(<AnswerMarkdown body={body} extend={docVideoMarkdown} />),
    );
    expect(html).toContain("<figcaption>A *tour*</figcaption>");
  });

  it.each(corpus())(
    "renders %s with term links as the page does",
    (_name, body) => {
      const auto: MarkdownTermLinks = { matcher, auto: true };
      expect(live(body, auto)).toBe(whole(body, auto));
    },
  );

  it("renders the tricky cases the same", () => {
    for (const body of [
      "",
      "## Only a heading",
      "# Stray top\n\nText",
      "Para\n## Straight after\ntext",
      "> quote\n## After the quote",
      "| A | B |\n| - | - |\n| 1 | 2 |\n## After the table",
      "1. one\n2. two\n## Then\n3. three",
      "Text\n\n    ## indented code\n## Real",
      "- item\n  ## inside the item\n- next",
      "Setext\n===\n\n## ATX\n\nSetext two\n---",
      "## Ends with hashes ##\n\n#hashtag isn't one\n\n#",
      "Line one  \n## After a hard break",
      "\n\n## After blank lines",
    ])
      expect(live(body), body).toBe(whole(body));
  });
});

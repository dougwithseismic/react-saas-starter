// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import {
  articleStarter,
  siteTemplate,
  templateAnswers,
  templateContent,
} from "@repo/contracts";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  AnswerMarkdown,
  LiveMarkdown,
  markdownSections,
} from "../src/features/answers/markdown";

/*
 * The page editor's canvas renders an article a section at a time (PRD 97),
 * so a pause in typing re-renders the section it's in, not 60,000
 * characters. It must render exactly what the public page does.
 */

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children?: ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));

const whole = (body: string) =>
  renderToStaticMarkup(<AnswerMarkdown body={body} />);
const live = (body: string) =>
  renderToStaticMarkup(<LiveMarkdown body={body} />);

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
  it.each(corpus())("renders %s as the page does", (_name, body) => {
    expect(live(body)).toBe(whole(body));
  });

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

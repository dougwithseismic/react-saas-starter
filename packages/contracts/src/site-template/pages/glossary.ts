// The Glossary's system page (PRD 159, part A): how every glossary term at
// /glossary/<slug> (and its translations at /<lang>/glossary/<slug>) looks,
// designed once in the Framer page designer with `{term.*}` fields and
// Glossary blocks. Has no public address of its own.
import { glossaryPageSlugs } from "../../answers-site.js";
import { glossaryPath } from "../../glossary.js";
import { inlineMarkdownFormat } from "../../inline-markdown.js";
import type { BlockSpec, TemplatePage } from "../build.js";
import { block, section, stack, sx, text, wrap } from "../presets/kit.js";

function glossaryTermSections(): BlockSpec[] {
  return [
    section(
      {
        name: "Hero",
        tag: "header",
        style: sx(
          {
            ...wrap,
            background: "var(--neutral)",
            color: "#ffffff",
            alignItems: "center",
            paddingTop: 120,
            paddingBottom: 56,
          },
          undefined,
          { paddingTop: 96, paddingBottom: 40 },
        ),
      },
      [
        stack(
          {
            name: "Hero column",
            style: sx({ gap: 16, width: "100%", maxWidth: 1120, minWidth: 0 }),
          },
          [
            {
              block: "Text",
              name: "Breadcrumb",
              props: {
                text: `[Glossary](${glossaryPath})`,
                format: inlineMarkdownFormat,
                tag: "p",
                preset: "sm",
                style: sx({ color: "rgba(255, 255, 255, 0.78)" }),
              },
            },
            text("{term.name}", {
              name: "Term name",
              tag: "h1",
              preset: "h2",
              style: sx({ color: "#ffffff", maxWidth: 880 }),
            }),
            text("Also called {term.aliases}", {
              name: "Aliases",
              tag: "p",
              preset: "lg",
              style: sx({ color: "rgba(255, 255, 255, 0.8)" }),
            }),
            block("TermAuthor", "Byline", { look: "byline", tone: "dark" }),
          ],
        ),
      ],
    ),
    section(
      {
        name: "Definition",
        tag: "article",
        style: sx(
          {
            ...wrap,
            background: "#ffffff",
            alignItems: "center",
            paddingTop: 48,
            paddingBottom: 96,
          },
          undefined,
          { paddingTop: 32, paddingBottom: 64 },
        ),
      },
      [
        stack(
          {
            name: "Column",
            style: sx(
              { gap: 32, width: "100%", maxWidth: 1120, minWidth: 0 },
              undefined,
              { gap: 24 },
            ),
          },
          [
            stack(
              {
                name: "Short definition",
                style: sx(
                  {
                    gap: 10,
                    background: "var(--card)",
                    borderRadius: "var(--radius)",
                    paddingTop: 24,
                    paddingRight: 28,
                    paddingBottom: 24,
                    paddingLeft: 28,
                    maxWidth: 760,
                  },
                  undefined,
                  {
                    paddingTop: 20,
                    paddingRight: 20,
                    paddingBottom: 20,
                    paddingLeft: 20,
                  },
                ),
              },
              [
                text("Definition", {
                  name: "Definition label",
                  tag: "p",
                  preset: "h6",
                  style: sx({ color: "var(--ink)" }),
                }),
                text("{term.shortDefinition}", {
                  name: "Short definition text",
                  tag: "p",
                  preset: "lg",
                  style: sx({ color: "var(--ink-2)" }),
                }),
              ],
            ),
            block("TermBody", "Term explanation", { outline: true }),
            block("TermSources", "Sources"),
            block("TermTopics", "Topics"),
            block("TermRelated", "Related terms and answers", {
              show: "both",
            }),
            block("TermNextStep", "Next step", { pager: true }),
            block("TermAuthor", "About the author", {
              look: "card",
              tone: "light",
            }),
          ],
        ),
      ],
    ),
  ];
}

export const glossaryTermTemplatePage: TemplatePage = {
  slug: glossaryPageSlugs.term,
  title: "Glossary term",
  description:
    "How every glossary term page at /glossary/<slug> looks: the term name and aliases, short definition, explanation with glossary links, sources, topics, related terms and answers, next step and A–Z pager.",
  nav: "transparent",
  sections: glossaryTermSections(),
};

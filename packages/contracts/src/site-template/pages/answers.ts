// The Answers library's system page (PRD 159, part A): how every answer at
// /answers/<slug> (and its translations at /<lang>/answers/<slug>) looks,
// designed once in the Framer page designer with `{answer.*}` fields and
// Answer blocks. Has no public address of its own.
import { answersPath } from "../../answers.js";
import { answerPageSlugs } from "../../answers-site.js";
import { inlineMarkdownFormat } from "../../inline-markdown.js";
import type { BlockSpec, TemplatePage } from "../build.js";
import { block, section, stack, sx, text, wrap } from "../presets/kit.js";

function answerSections(): BlockSpec[] {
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
            style: sx({ gap: 20, width: "100%", maxWidth: 1120, minWidth: 0 }),
          },
          [
            {
              block: "Text",
              name: "Breadcrumb",
              props: {
                text: `[Answers](${answersPath})`,
                format: inlineMarkdownFormat,
                tag: "p",
                preset: "sm",
                style: sx({ color: "rgba(255, 255, 255, 0.78)" }),
              },
            },
            text("{answer.question}", {
              name: "Question",
              tag: "h1",
              preset: "h2",
              style: sx({ color: "#ffffff", maxWidth: 880 }),
            }),
            block("AnswerAuthor", "Byline", { look: "byline", tone: "dark" }),
          ],
        ),
      ],
    ),
    section(
      {
        name: "Answer",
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
                name: "Short answer",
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
                text("Short answer", {
                  name: "Short answer label",
                  tag: "p",
                  preset: "h6",
                  style: sx({ color: "var(--ink)" }),
                }),
                text("{answer.shortAnswer}", {
                  name: "Short answer text",
                  tag: "p",
                  preset: "lg",
                  style: sx({ color: "var(--ink-2)" }),
                }),
              ],
            ),
            block("AnswerBody", "Answer body", { outline: true }),
            block("AnswerSources", "Sources"),
            block("AnswerTopics", "Topics"),
            block("AnswerNextStep", "Next step"),
            block("AnswerAuthor", "About the author", {
              look: "card",
              tone: "light",
            }),
            block("AnswerRelated", "Related answers"),
          ],
        ),
      ],
    ),
  ];
}

export const answerTemplatePage: TemplatePage = {
  slug: answerPageSlugs.answer,
  title: "Answer",
  description:
    "How every answer page at /answers/<slug> looks: the question, short answer, full explanation with glossary links and paywall support, sources, topics, author and related answers.",
  nav: "transparent",
  sections: answerSections(),
};

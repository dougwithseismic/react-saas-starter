/*
 * The answers pages' hero and breadcrumb in the workshop (PRD 108, part
 * C1), inside the site's scope as the public pages draw them.
 */
import { workshop } from "@repo/ui/workshop";
import { onSite } from "../design/feature-frames";
import { AnswerList, AnswersHero, Avatar, HeroCrumbs } from "./ui";

const trail = [
  { name: "Home", to: "/" },
  { name: "Answers", to: "/answers" },
];

const crumbs = <HeroCrumbs trail={trail} current="Billing" />;

export default {
  AnswersHero: workshop(AnswersHero, {
    frame: onSite,
    states: {
      default: {
        crumbs,
        title: "Billing",
        lead: "Plans, invoices, refunds and changing how you pay.",
        flat: true,
      },
      page: {
        crumbs,
        title: "Billing",
        lead: "Plans, invoices, refunds and changing how you pay.",
      },
      plain: { title: "Answers", flat: true },
      long: {
        crumbs,
        title: "Can I move my subscription to another workspace?",
        titleClass: "t-h1",
        lead: "Yes, from **Billing**: the plan, its invoices and its seats move together.",
        leadFormat: "markdown",
        flat: true,
      },
    },
  }),
  HeroCrumbs: workshop(HeroCrumbs, {
    // The dark band the breadcrumb sits on.
    frame: (children, state) =>
      onSite(
        <div className="pages-hero answers-hero-flat p-6">{children}</div>,
        state,
      ),
    states: {
      default: { trail, current: "How do refunds work?" },
      links: { trail },
      top: { trail: [], current: "Answers" },
    },
  }),
  Avatar: workshop(Avatar, {
    frame: onSite,
    states: {
      default: {
        author: { name: "Sam Rivera", photoUrl: "" },
        size: 48,
      },
      large: {
        author: { name: "Ada Lovelace", photoUrl: "" },
        size: 64,
      },
    },
  }),
  AnswerList: workshop(AnswerList, {
    frame: onSite,
    states: {
      default: {
        answers: [
          {
            slug: "how-long-should-an-ab-test-run",
            question: "How long should an A/B test run?",
            shortAnswer:
              "Run an A/B test for at least one full week until each variant reaches its target sample size.",
            topics: [{ slug: "experiments", name: "Experiments" }],
            author: {
              slug: "sam-rivera",
              name: "Sam Rivera",
              role: "Product Lead",
              photoUrl: "",
            },
            publishedAt: "2026-11-12T10:00:00.000Z",
            updatedAt: "2026-11-12T10:00:00.000Z",
            readingMinutes: 3,
          },
        ],
      },
    },
  }),
};

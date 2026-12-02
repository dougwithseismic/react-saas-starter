/*
 * The answers pages' hero and breadcrumb in the workshop (PRD 108, part
 * C1), inside the site's scope as the public pages draw them.
 */
import { workshop } from "@repo/ui/workshop";
import { onSite } from "../design/feature-frames";
import { AnswersHero, HeroCrumbs } from "./ui";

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
};

// Members' home (PRD 101, part A): the signed-in member's own page,
// designed once in the editor. It has no address of its own: it shows at
// the one Site settings → Members' home names (/home by default). Each
// section shows only when the member has something in it; a member with
// nothing yet sees what the site offers.
import { membersHomePageSlug } from "../../members-site.js";
import type { TemplatePage } from "../build.js";

export const membersHomePage: TemplatePage = {
  slug: membersHomePageSlug,
  title: "Members' home",
  description:
    "Each member's own page: where to pick up, their courses, downloads, membership, orders and email.",
  sections: [
    {
      block: "MembersWelcome",
      name: "Welcome",
      props: {
        greeting: "Welcome back",
        signedOutHeading: "Your members' home",
        signedOutText:
          "Sign in to pick up your courses, downloads, orders and membership.",
        appLink: true,
      },
    },
    {
      block: "MembersContinue",
      name: "Continue",
      props: { kicker: "Pick up where you left off" },
    },
    {
      block: "MembersCourses",
      name: "Courses",
      props: {
        heading: "Your courses",
        includedHeading: "Included in your plan",
      },
    },
    {
      block: "MembersDownloads",
      name: "Downloads",
      props: { heading: "Downloads" },
    },
    {
      block: "MembersMembership",
      name: "Membership",
      props: { heading: "Membership" },
    },
    {
      block: "MembersOrders",
      name: "Orders",
      props: { heading: "Orders" },
    },
    {
      block: "MembersEmail",
      name: "Email",
      props: { heading: "Email" },
    },
    {
      block: "MembersOffers",
      name: "Get started",
      props: {
        heading: "Start here",
        intro:
          "Nothing here yet. Here's what you can do with your account today.",
      },
    },
  ],
};

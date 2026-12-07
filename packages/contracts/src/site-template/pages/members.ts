// Members' home (PRD 101, part A): the signed-in member's own page,
// designed once in the editor. It has no address of its own: it shows at
// the one Site settings → Members' home names (/home by default). Each
// section shows only when the member has something in it; a member with
// nothing yet sees what the site offers.
import {
  memberProfilePageSlug,
  membersHomePageSlug,
} from "../../members-site.js";
import type { TemplatePage } from "../build.js";

export const membersHomePage: TemplatePage = {
  slug: membersHomePageSlug,
  title: "Members' home",
  description:
    "Each member's own page: where to pick up, their courses, downloads, membership, orders, email and profile.",
  sections: [
    {
      block: "MembersWelcome",
      name: "Welcome",
      props: {
        greeting: "Welcome",
        signedOutHeading: "Your members' home",
        signedOutText:
          "Sign in to pick up your courses, downloads, orders and membership.",
        appLink: true,
      },
    },
    // Shown only to a member with nothing yet, so it leads the page for them
    // and is gone once they have something.
    {
      block: "MembersOffers",
      name: "Get started",
      props: {
        heading: "Start here",
        intro:
          "Nothing here yet. Here's what you can do with your account today.",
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
    // What they're asked to review, and what they wrote (PRD 129).
    {
      block: "MembersReviews",
      name: "Reviews",
      props: { heading: "Reviews" },
    },
    {
      block: "MembersEmail",
      name: "Email",
      props: { heading: "Email" },
    },
    {
      block: "MembersProfile",
      name: "Profile",
      props: { heading: "Profile" },
    },
  ],
};

// A member's page (PRD 101, part A2): designed once, shown at
// /members/<handle> for every member whose profile the visitor may see.
export const memberProfilePage: TemplatePage = {
  slug: memberProfilePageSlug,
  title: "Member's page",
  description:
    "Each member's page at /members/<handle>: their photo, name, bio, location and links.",
  sections: [
    {
      block: "MemberProfile",
      name: "Profile",
      props: {
        missingHeading: "No profile here",
        missingText:
          "This member's page is private or doesn't exist. Members' pages are for signed-in members unless the member makes theirs public.",
      },
    },
  ],
};

// The community's system page (PRD 102, part A1): its home feed, each
// space and each thread, designed once in the editor. It has no address of
// its own: it shows at the community's address (/community until Site
// settings → Community moves it) and every address under it.
import { communityPageSlug } from "../../community.js";
import type { TemplatePage } from "../build.js";

export const communityPage: TemplatePage = {
  slug: communityPageSlug,
  title: "Community",
  description:
    "The community: the latest posts from the spaces a member can read, the spaces beside them, each space and each thread.",
  sections: [
    {
      block: "Community",
      name: "Community",
      props: {
        heading: "Community",
        intro:
          "Ask questions, share what you're working on and hear from the team. Only members can read it.",
      },
    },
  ],
};

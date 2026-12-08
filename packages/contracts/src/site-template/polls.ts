// The site template's sample polls (PRD 120, part B): one in a community
// post and one at the end of the newsletter's first issue, so a new site
// shows polls working. The site patch and site:reset add them after the
// sample spaces and the first issue, and to a site that already has those.
// Nobody is made up to vote: the counts start at zero.
//
// The community poll is a post in Announcements by the site's first admin,
// asking which of the sample course's lessons the next live lesson should
// cover, after the past live lesson the sample events have. The post has a
// fixed UUID (a post's address needs one) and the polls fixed ids, so an
// unedited sample can be told from the owner's own. Neither closes, so
// neither goes stale.
import type { Poll } from "../polls.js";
import { type SampleSpacePost, templateCommunity } from "./community.js";
import { templateNewsletterIssue } from "./newsletter-issue.js";

/** The sample community post that carries a poll. */
type SamplePollPost = Omit<SampleSpacePost, "pinned"> & { poll: Poll };

const communityPoll: SamplePollPost = {
  id: "94c56e56-9267-4c06-a42d-ab305aa4b24b",
  // Announcements, beside the past live lesson it follows.
  spaceId: templateCommunity.events.past.spaceId,
  title: "Vote on the next live lesson",
  body: `The last live lesson was on picking the customer you can win first. The next one takes another lesson from the sample course, and you choose which.

Vote below, and say in a reply what you'd like answered. You can change your vote whenever you like.`,
  minutesAgo: 3,
  poll: {
    id: "sample_poll_next_live_lesson",
    question: "What should the next live lesson cover?",
    answers: [
      { id: "sample_lesson_switch", label: "Find the moment they switch" },
      {
        id: "sample_lesson_positioning",
        label: "Write a positioning line you can test",
      },
      { id: "sample_lesson_price", label: "Price on the value you create" },
      { id: "sample_lesson_referrals", label: "Run a referral loop" },
    ],
    multiple: false,
    closesAt: null,
    results: "voters",
    anonymous: false,
  },
};

/** The poll at the end of the newsletter's first issue. */
const issuePoll: Poll = {
  id: "sample_poll_next_issue",
  question:
    "Which part of WithSeismic Starter should the next issue take apart?",
  answers: [
    { id: "sample_issue_editor", label: "The page editor" },
    { id: "sample_issue_shop", label: "The shop and checkout" },
    { id: "sample_issue_members", label: "Members-only reading" },
    { id: "sample_issue_community", label: "The course and the community" },
  ],
  multiple: false,
  closesAt: null,
  results: "voters",
  anonymous: false,
};

/** The template's sample polls: the community post, and the first issue's. */
export const templatePolls = {
  community: communityPoll,
  newsletter: { postId: templateNewsletterIssue.id, poll: issuePoll },
};

// The site template's sample community (PRD 102, part A1 follow-up): three
// spaces and the posts that open them, added by the site patch, site:reset
// and demo staging to a community with no spaces, once. Each space has a
// fixed id starting `sample_`, the sample-content convention. A post's
// address needs a UUID (communityAddress), so the sample posts have fixed
// UUIDs instead, listed here. They're posted as the site's first admin, so
// a real person on the site writes them. No replies, reactions or members
// are made up.
//
// Events (PRD 102, part E): weekly office hours, a series that never goes
// stale, and a past session with its notes and the chat's summary. Both
// are online, hosted by the first admin, with no meeting link: the admin
// adds their own, so no third-party address is made up. The series' id
// starts `sample_` (its dates have UUIDs, as an event's address needs);
// the past session has a fixed UUID, listed here. Its replay is the sample
// course's first lesson, which it walks through, when that lesson is there.
import type { SpaceAccess, SpaceType } from "../community.js";
import { sampleCourseId } from "../courses.js";

export type SampleSpace = {
  id: string;
  slug: string;
  name: string;
  emoji: string;
  description: string;
  type: SpaceType;
  access: SpaceAccess;
};

export type SampleSpacePost = {
  id: string;
  spaceId: string;
  title: string;
  /** Markdown, as the community's editor writes it. */
  body: string;
  /** Pinned to the top of its space. */
  pinned: boolean;
  /** How long before the install it was posted, so the feed reads in order. */
  minutesAgo: number;
};

const spaceId = (key: string) => `sample_space_${key}`;
const everyone: SpaceAccess = { signedIn: true };

const spaces: SampleSpace[] = [
  {
    id: spaceId("announcements"),
    slug: "announcements",
    name: "Announcements",
    emoji: "📣",
    description:
      "News from the team: what's new, what's changing and what's coming. The team posts here, and everyone can reply.",
    type: "announcements",
    access: everyone,
  },
  {
    id: spaceId("introductions"),
    slug: "introductions",
    name: "Introductions",
    emoji: "👋",
    description:
      "New here? Say hello: who you are, what you're working on and what you'd like help with.",
    type: "discussion",
    access: everyone,
  },
  {
    id: spaceId("questions"),
    slug: "questions",
    name: "Questions",
    emoji: "🙋",
    description:
      "Stuck on something? Ask here. When a reply solves it, mark it as the answer so the next person finds it too.",
    type: "discussion",
    access: everyone,
  },
];

const welcome = `Welcome. This is where members talk to each other and to the team. It works best when people share what they're working on and help each other along.

Here's how it's set up:

- **Announcements** is where the team posts news. Only the team posts here, but you can reply to anything.
- **Introductions** is for saying hello. Tell everyone who you are and what you're working on.
- **Questions** is for anything you're stuck on. When a reply solves it, mark it as the answer.

To join in, reply to a post, quote a reply to answer it directly, use Mention to bring someone into a thread, or react to say thanks without adding a reply. The bell at the top of the page tells you when someone replies to you or mentions you.

Be kind, stay on topic and keep private details out of public threads. If something here could be better, say so in a reply.`;

const introductions = `Say hello in a reply. A few lines is plenty:

- who you are and where you're based;
- what you're building, learning or running;
- one thing you'd like help with this month.

Then read a couple of the other introductions. If someone is working on something you've done before, reply and say so.`;

const questions = `A clear question gets a quick answer. Before you post:

1. Search first: someone may have asked it already.
2. Say what you're trying to do, what you tried and what happened instead.
3. Add the exact error message or a screenshot.
4. Tick **This is a question** when you post, so you can mark the reply that solved it as the answer.

One question per post keeps the answers easy to find.`;

const posts: SampleSpacePost[] = [
  {
    id: "3a469a17-b5b7-4573-9120-90809fba83d0",
    spaceId: spaceId("announcements"),
    title: "Welcome to the community",
    body: welcome,
    pinned: true,
    minutesAgo: 0,
  },
  {
    id: "1956ac35-8dd3-4ac9-8778-f811cdf3d94a",
    spaceId: spaceId("introductions"),
    title: "Introduce yourself",
    body: introductions,
    pinned: false,
    minutesAgo: 1,
  },
  {
    id: "2c9c4417-2c63-42e9-8495-302c33662e64",
    spaceId: spaceId("questions"),
    title: "How to ask a question that gets answered",
    body: questions,
    pinned: false,
    minutesAgo: 2,
  },
];

export type SampleEventSeries = {
  id: string;
  spaceId: string;
  every: "weekly";
  /** Its day (0 is Sunday) and time, in the site's time zone. */
  weekday: number;
  time: string;
  minutes: number;
  title: string;
  /** Markdown, in the community's formatted text. */
  description: string;
};

export type SamplePastEvent = {
  id: string;
  spaceId: string;
  /** How many days before the install it was, at `time` in the site's zone. */
  daysAgo: number;
  time: string;
  minutes: number;
  title: string;
  description: string;
  notes: string;
  chatSummary: string;
  /** The sample course's lesson that is its replay, when it's there. */
  replayLessonId: string;
};

const officeHours: SampleEventSeries = {
  id: "sample_series_office_hours",
  spaceId: spaceId("questions"),
  every: "weekly",
  weekday: 4,
  time: "17:00",
  minutes: 45,
  title: "Office hours",
  description: `An open call with the team, every week. Bring a question about getting set up, your plan or anything you're stuck on, or just listen in to what others ask.

Answer **Going** and the meeting's link shows on this page 15 minutes before the start. Answer for every date at once to keep a standing place.`,
};

const liveLesson: SamplePastEvent = {
  id: "7d0f3b6e-52a1-4c8e-9f27-3e6b1a9c4d58",
  spaceId: spaceId("announcements"),
  daysAgo: 6,
  time: "17:00",
  minutes: 60,
  title: "Live lesson: pick the customer you can win first",
  description:
    "A live session on choosing your first customers, with time for questions: why a challenger starts with one narrow group, and how to score the segments you could serve.",
  notes: `- **Why narrow wins.** A market leader is built for the middle of the market, so the customers at its edges are under-served. That's a challenger's opening.
- **Scoring segments.** Score each group you could sell to on pain, fit, reach, value and word of mouth, then compare the totals.
- **Look at who you have.** Your best segment is often already among your customers, waiting for a name.

**Before next week:** score three segments you could serve, and bring the one you'd pick to office hours.`,
  chatSummary: `- **How narrow is too narrow?** Narrow enough that you can name where these customers gather and what they read. The lesson's scoring shows whether the group is big enough to matter.
- **What if two segments score the same?** Pick the one your current customers already come from: you'll learn faster there.
- **Does this work for B2B?** Yes. The same scoring works; longer sales cycles just mean each test takes longer to read.`,
  replayLessonId: `${sampleCourseId}_m1_l1`,
};

/**
 * The sample community: its spaces in order, the posts that open them,
 * and its events.
 */
export const templateCommunity = {
  spaces,
  posts,
  events: { series: officeHours, past: liveLesson },
};

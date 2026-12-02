// The site template's sample community (PRD 102, part A1 follow-up): three
// spaces and the posts that open them, added by the site patch, site:reset
// and demo staging to a community with no spaces, once. Each space has a
// fixed id starting `sample_`, the sample-content convention. A post's
// address needs a UUID (communityAddress), so the sample posts have fixed
// UUIDs instead, listed here. They're posted as the site's first admin, so
// a real person on the site writes them. No replies, reactions or members
// are made up.
import type { SpaceAccess, SpaceType } from "../community.js";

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

/** The sample community: its spaces in order, and the posts that open them. */
export const templateCommunity = { spaces, posts };

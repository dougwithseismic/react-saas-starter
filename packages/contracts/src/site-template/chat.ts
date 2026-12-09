// The site template's sample chat space: a Lounge beside the sample spaces,
// opened by a welcome message from the team with a short thread under it
// that shows how a reply opens beside the chat. The site patch, site:reset,
// Install site template and demo staging add it once, after the sample
// spaces. The space has a `sample_` id and the message and its replies
// fixed UUIDs (a thread's address needs one), so an unedited sample can be
// told from the owner's own. All three are by the site's first admin: no
// member is made up to chat.
import type { SampleSpace } from "./community.js";

export type SampleChatLine = {
  id: string;
  /** Markdown, as the chat's box writes it: no title. */
  body: string;
  /** How long before the install it was written, so the chat reads in order. */
  minutesAgo: number;
};

const lounge: SampleSpace = {
  id: "sample_space_lounge",
  slug: "lounge",
  name: "Lounge",
  emoji: "💬",
  description:
    "The community's chat: quick questions, small wins and what you're working on today. Reply to a message to talk it through in its own thread.",
  type: "chat",
  access: { signedIn: true },
};

const welcome: SampleChatLine = {
  id: "5b8e2c71-9d34-4f0a-8c6e-2a71f4d9b356",
  body: `Welcome to the Lounge. This is the community's chat: short messages as they happen, newest at the bottom. Use it for quick questions, small wins and what you're working on today.

To talk about one message without filling the chat, reply to it. The reply opens as a thread beside the chat, and the message shows how many replies it has. A question others will want to find later is best asked in Questions.`,
  minutesAgo: 6,
};

const thread: SampleChatLine[] = [
  {
    id: "c4a19f02-6e7b-4d85-b3f1-8e05d2a6c947",
    body: "This is a thread. Replies to a message stay here, beside the chat, so the Lounge keeps moving while you talk something through.",
    minutesAgo: 5,
  },
  {
    id: "e07d5b3a-1f92-4c68-a4e9-6b3c8f1d2a70",
    body: "Whoever wrote the message hears about each reply in the bell at the top of the page. Use Mention to bring someone else in.",
    minutesAgo: 4,
  },
];

/** The sample chat space, its welcome message and that message's thread. */
export const templateChat = { space: lounge, message: welcome, thread };

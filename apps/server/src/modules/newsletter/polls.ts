/*
 * A newsletter post's poll (PRD 120): voting on the post's page, and from
 * the email, where each answer is a link signed for that subscriber. The
 * team (admins, and the read-only demo) sees a published post's counts
 * whatever the poll says; no one sees who voted for what in a newsletter's
 * poll. A draft's poll is an admin's preview only, as its page is (the
 * drafts rule, `fillsDrafts`): the demo viewer gets the visitors' 404.
 */
import {
  fillsDrafts,
  isReadOnly,
  opensAdmin,
  type PollEmailVote,
  pollClosed,
  postOnSite,
  postPath,
  readPoll,
} from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { memberVoter, type PollReader, type Polls } from "../polls/service.js";
import type { Sending } from "./sending.js";

const { newsletterPosts: posts } = schema;

/** Who's looking: the signed-in account, or null. */
type PollAccount = { id: string; role?: string | null } | null;

const noPoll = () =>
  new HTTPException(404, { message: "This post has no poll" });

/** What a poll needs of its post. */
const postColumns = {
  title: posts.title,
  slug: posts.slug,
  status: posts.status,
  delivery: posts.delivery,
  poll: posts.poll,
};

export function createNewsletterPolls(
  db: Database,
  { polls, voteFrom }: { polls: Polls; voteFrom: Sending["voteFrom"] },
) {
  /** The post's title and address, its poll, and whether it's on the site. */
  async function postOf(postId: string) {
    const [found] = await db
      .select(postColumns)
      .from(posts)
      .where(eq(posts.id, postId));
    if (!found) return null;
    return {
      title: found.title,
      slug: found.slug,
      poll: readPoll(found.poll),
      live: postOnSite(found),
    };
  }

  /** The post's poll; a post that isn't on the site is an admin's preview. */
  async function pollAt(postId: string, account: PollAccount) {
    const found = await postOf(postId);
    if (!found?.poll || (!found.live && !fillsDrafts(account?.role)))
      throw noPoll();
    return { poll: found.poll, live: found.live };
  }

  function readerOf(account: PollAccount, live: boolean): PollReader {
    const seen = { team: opensAdmin(account?.role), people: false };
    if (!account)
      return {
        ...seen,
        voter: null,
        refusal: "Sign in to vote, or vote from the email.",
      };
    if (isReadOnly(account.role))
      return {
        ...seen,
        voter: null,
        refusal: "This account can read the newsletter but not vote.",
      };
    return {
      ...seen,
      voter: memberVoter(account.id),
      refusal: live ? null : "Votes open once the post is published.",
    };
  }

  return {
    /** The poll as this reader sees it. */
    async view(postId: string, account: PollAccount) {
      const { poll, live } = await pollAt(postId, account);
      return polls.view(poll, readerOf(account, live));
    },

    /** A member's vote on the post's page, in place of their last. */
    async vote(postId: string, account: PollAccount, choices: string[]) {
      const { poll, live } = await pollAt(postId, account);
      return polls.vote(poll, readerOf(account, live), choices, "web");
    },

    /**
     * A vote from an email's link. Without `choices` it's the click itself:
     * the linked answer (added to the others in a poll of several), unless
     * a scanner seems to have followed the link. With them it's the reader
     * changing their answer on the page.
     */
    async emailVote(
      { token, choices }: { token: string; choices?: string[] },
      visitor: { agent?: string },
    ): Promise<PollEmailVote> {
      const from = await voteFrom(token, visitor);
      if (!from)
        throw new HTTPException(404, { message: "This link isn't valid." });
      const [found, voter] = await Promise.all([
        postOf(from.postId),
        polls.subscriberVoter(from.subscriberId),
      ]);
      const poll = found?.poll;
      if (!found || !poll || !voter)
        throw new HTTPException(404, {
          message: "This poll isn't in the post any more.",
        });
      const reader: PollReader = {
        voter,
        refusal: null,
        team: false,
        people: false,
      };
      const post = {
        title: found.title,
        url: found.live ? postPath(found.slug) : null,
      };
      const linked = poll.answers.some((answer) => answer.id === from.answerId);
      // The click counts unless a scanner followed it, or the poll closed.
      const click = !choices && !from.machine && !pollClosed(poll);
      if (click && !linked) {
        const view = await polls.view(poll, reader);
        return {
          poll: {
            ...view,
            note: "That answer was taken out of the poll. Choose another.",
          },
          post,
          counted: false,
        };
      }
      const chosen =
        choices ??
        (click
          ? poll.multiple
            ? [...(await polls.mine(poll, voter)), from.answerId]
            : [from.answerId]
          : null);
      return chosen
        ? {
            poll: await polls.vote(poll, reader, chosen, "email"),
            post,
            counted: true,
          }
        : { poll: await polls.view(poll, reader), post, counted: false };
    },
  };
}

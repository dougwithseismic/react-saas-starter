/**
 * Community post polls (PRD 120): poll authorization/reader construction,
 * voting, closing polls, and moderator tally inspection.
 */
import {
  type Poll,
  type PollSettings,
  pollClosed,
  readPoll,
  settlePoll,
} from "@repo/contracts";
import { eq, schema } from "@repo/db";
import { memberVoter, type PollReader } from "../polls/service.js";
import type { CommunityHelpers } from "./helpers.js";
import {
  type CommunityRuntime,
  type CommunityScope,
  fail,
  type PostRow,
  removedNow,
  type SpaceState,
  signedIn,
} from "./shared.js";

const { communityPosts } = schema;

export function createCommunityPolls(
  runtime: CommunityRuntime,
  helpers: CommunityHelpers,
) {
  const { db, now, polls } = runtime;
  const { seenPost } = helpers;

  /**
   * Who may do what with a post's poll (PRD 120): vote as a reaction is
   * made (signed in, not read-only, not muted, the post live and
   * approved). The space's moderators see the counts and who voted; the
   * read-only demo sees the counts, never who. Its author or a moderator
   * may close it.
   */
  function pollReaderOf(
    scope: CommunityScope,
    space: SpaceState,
    thread: PostRow,
  ): PollReader {
    const me = scope.person;
    const seen = {
      team: space.moderator || scope.readOnly,
      people: space.moderator && !scope.readOnly,
      canClose:
        !!me &&
        !scope.readOnly &&
        (space.moderator || thread.authorId === me.id),
    };
    if (!me) return { ...seen, voter: null, refusal: "Sign in to vote." };
    const refusal = scope.readOnly
      ? "This account can read the community but not vote in it."
      : removedNow(thread)
        ? "This post was removed."
        : thread.heldAt
          ? "This post is waiting for a moderator. Voting opens once it's approved."
          : space.muted;
    return { ...seen, voter: memberVoter(me.id), refusal };
  }

  /** A post's poll and what's needed to judge it: a thread, never a reply. */
  async function pollAt(scope: CommunityScope, postId: string) {
    const found = await seenPost(scope, postId);
    const poll = found.post.parentId ? null : readPoll(found.post.poll);
    if (!poll) throw fail(404, "This post has no poll");
    return { ...found, poll };
  }

  /** A poll to keep from what was sent, refusing a closing time already past. */
  function newPoll(input: PollSettings | null): Poll | null {
    if (!input) return null;
    if (pollClosed(input, now()))
      throw fail(400, "Choose a closing time in the future");
    return settlePoll(input, null);
  }

  /**
   * Votes in a post's poll, in place of this member's earlier vote: no
   * choices takes it back. Refused once it closes, on a removed or held
   * post, and while the member is muted in the space.
   */
  async function votePoll(
    scope: CommunityScope,
    postId: string,
    choices: string[],
  ) {
    signedIn(scope);
    const { thread, space, poll } = await pollAt(scope, postId);
    return polls.vote(poll, pollReaderOf(scope, space, thread), choices, "web");
  }

  /** Closes a post's poll now: its author or the space's moderators. */
  async function closePoll(scope: CommunityScope, postId: string) {
    signedIn(scope);
    const { thread, space, poll } = await pollAt(scope, postId);
    const reader = pollReaderOf(scope, space, thread);
    if (!reader.canClose)
      throw fail(
        403,
        scope.readOnly
          ? "This account can't change polls"
          : "Only the post's author or a moderator can close its poll",
      );
    let closed = poll;
    if (!pollClosed(poll, now())) {
      closed = { ...poll, closesAt: now().toISOString() };
      await db
        .update(communityPosts)
        .set({ poll: closed })
        .where(eq(communityPosts.id, thread.id));
    }
    return polls.view(closed, reader);
  }

  /**
   * A poll's results for the space's moderators: counts per answer and,
   * unless the poll is anonymous, who chose each. The read-only demo
   * gets the counts.
   */
  async function pollTally(scope: CommunityScope, postId: string) {
    const { thread, space, poll } = await pollAt(scope, postId);
    if (!space.moderator && !scope.readOnly)
      throw fail(403, "Only the space's moderators see who voted");
    const tally = await polls.tally(poll, {
      people: !scope.readOnly && !poll.anonymous,
      via: false,
    });
    return { tally, post: { id: thread.id, authorId: thread.authorId } };
  }

  return {
    pollReaderOf,
    pollAt,
    newPoll,
    votePoll,
    closePoll,
    pollTally,
  };
}

export type CommunityPollsService = ReturnType<typeof createCommunityPolls>;

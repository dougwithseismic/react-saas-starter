/*
 * Polls (PRD 120): votes, counts and who voted, for the community's and
 * the newsletter's posts alike. A poll is kept with its post; the post's
 * own module decides who may read and vote, and asks here for the rest.
 * Counts are always counted from the votes, never stored.
 */
import {
  type Poll,
  type PollTally,
  type PollView,
  pollClosed,
  pollEditLosses,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";

const { pollVotes, subscribers, user } = schema;
type Db = Database | Transaction;

/** Who's voting: a member, or a subscriber with no account at their address. */
export type Voter = {
  key: string;
  userId: string | null;
  subscriberId: string | null;
};

export const memberVoter = (userId: string): Voter => ({
  key: `u:${userId}`,
  userId,
  subscriberId: null,
});

/** What a reader may do with a poll, as the post's module decides it. */
export type PollReader = (
  | { voter: Voter; refusal: string | null }
  /** Why they can't vote (signed out, read-only, can't take part here). */
  | { voter: null; refusal: string }
) & {
  /** The team: sees the counts whatever the poll says. */
  team: boolean;
  /** May open who voted for what (never in an anonymous poll). */
  people: boolean;
  /** May close it early: in the community, its author or a moderator. */
  canClose?: boolean;
};

const refuse = (status: 400 | 403 | 409, message: string) =>
  new HTTPException(status, { message });

/**
 * The votes for answers the poll still has. An edit clears a removed
 * answer's votes, but a vote that read the poll before the edit can land
 * after it: counting only the current answers keeps it out.
 */
const currentVotes = (poll: Poll) =>
  and(
    eq(pollVotes.pollId, poll.id),
    inArray(
      pollVotes.answerId,
      poll.answers.map((answer) => answer.id),
    ),
  );

/** What the poll says under the answers, for this reader. */
function noteOf(
  poll: Poll,
  reader: PollReader,
  { closed, shown }: { closed: boolean; shown: boolean },
) {
  if (closed)
    return poll.results === "admins" && !reader.team
      ? "This poll has closed. The team shares the results."
      : null;
  if (reader.refusal) return reader.refusal;
  if (shown) return null;
  return poll.results === "admins"
    ? "Only the team sees the results."
    : "Vote to see the results.";
}

export function createPolls(
  db: Database,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  /** The poll's votes per answer, and its voters. */
  async function countsOf(poll: Poll) {
    const counted = currentVotes(poll);
    const [byAnswer, [all]] = await Promise.all([
      db
        .select({
          answerId: pollVotes.answerId,
          votes: sql<number>`count(*)::int`,
        })
        .from(pollVotes)
        .where(counted)
        .groupBy(pollVotes.answerId),
      db
        .select({
          voters: sql<number>`count(distinct ${pollVotes.voter})::int`,
        })
        .from(pollVotes)
        .where(counted),
    ]);
    return {
      voters: all?.voters ?? 0,
      answers: new Map(byAnswer.map((row) => [row.answerId, row.votes])),
    };
  }

  /** The answers one voter chose that the poll still has. */
  async function mine(poll: Poll, voter: Voter | null) {
    if (!voter) return [];
    const rows = await db
      .select({ answerId: pollVotes.answerId })
      .from(pollVotes)
      .where(and(currentVotes(poll), eq(pollVotes.voter, voter.key)));
    return rows.map((row) => row.answerId);
  }

  /**
   * The poll as one reader sees it. `chosen` is their answers when the
   * caller has just written them.
   */
  async function view(
    poll: Poll,
    reader: PollReader,
    chosen?: string[],
  ): Promise<PollView> {
    const closed = pollClosed(poll, now());
    // Counted only when this reader could be shown the counts.
    const mayShow =
      reader.team || closed || (poll.results === "voters" && !!reader.voter);
    const [count, choices] = await Promise.all([
      mayShow ? countsOf(poll) : null,
      chosen ?? mine(poll, reader.voter),
    ]);
    const shown =
      !!count &&
      (reader.team ||
        (poll.results === "voters" && (closed || !!choices.length)));
    return {
      id: poll.id,
      question: poll.question,
      answers: poll.answers.map((answer) => ({
        id: answer.id,
        label: answer.label,
        votes: shown ? (count.answers.get(answer.id) ?? 0) : null,
      })),
      multiple: poll.multiple,
      closesAt: poll.closesAt,
      closed,
      results: poll.results,
      anonymous: poll.anonymous,
      voters: shown ? count.voters : null,
      mine: choices,
      canVote: !closed && !reader.refusal,
      canClose: !closed && !!reader.canClose,
      note: noteOf(poll, reader, { closed, shown }),
      canSeeVoters: reader.people && !poll.anonymous,
    };
  }

  /**
   * Records a reader's choices, in place of what they chose before (none
   * takes their vote back), and returns the poll as they now see it.
   * Refused with why they can't vote, once the poll has closed, for an
   * answer that isn't the poll's, and for two answers in a one-answer poll.
   */
  async function vote(
    poll: Poll,
    reader: PollReader,
    choices: string[],
    via: "web" | "email",
  ) {
    if (!reader.voter) throw refuse(403, reader.refusal);
    if (reader.refusal) throw refuse(403, reader.refusal);
    const { voter } = reader;
    if (pollClosed(poll, now())) throw refuse(409, "This poll has closed.");
    const chosen = [...new Set(choices)];
    const known = new Set(poll.answers.map((answer) => answer.id));
    if (chosen.some((id) => !known.has(id)))
      throw refuse(400, "That answer isn't in the poll any more.");
    if (!poll.multiple && chosen.length > 1)
      throw refuse(400, "Choose one answer.");
    const at = now();
    await db.transaction(async (tx) => {
      // One voter's votes at a time: two clicks at once would otherwise
      // both clear, then both write.
      await tx.execute(
        sql`select pg_advisory_xact_lock(120, hashtext(${`${poll.id}:${voter.key}`}))`,
      );
      await tx
        .delete(pollVotes)
        .where(
          and(eq(pollVotes.pollId, poll.id), eq(pollVotes.voter, voter.key)),
        );
      if (chosen.length)
        await tx.insert(pollVotes).values(
          chosen.map((answerId) => ({
            pollId: poll.id,
            answerId,
            voter: voter.key,
            userId: voter.userId,
            subscriberId: voter.subscriberId,
            via,
            createdAt: at,
          })),
        );
    });
    return view(poll, reader, chosen);
  }

  /**
   * Clears the votes an edit takes away: an answer's when it's gone, and
   * every vote when the poll goes, is replaced, or goes from several
   * answers each to one.
   */
  async function settleEdit(tx: Db, before: Poll | null, after: Poll | null) {
    if (!before) return;
    const lost = pollEditLosses(before, after);
    if (lost.all)
      await tx.delete(pollVotes).where(eq(pollVotes.pollId, before.id));
    else if (lost.answers.length)
      await tx
        .delete(pollVotes)
        .where(
          and(
            eq(pollVotes.pollId, before.id),
            inArray(pollVotes.answerId, lost.answers),
          ),
        );
  }

  /**
   * A poll's results for the team: counts per answer, and with `people`
   * who chose each (members by their account's name; a subscriber who
   * voted from an email without an account isn't named). `via` splits the
   * votes between the site and email.
   */
  async function tally(
    poll: Poll,
    { people, via }: { people: boolean; via: boolean },
  ): Promise<PollTally> {
    const counted = currentVotes(poll);
    const [count, named, routes] = await Promise.all([
      countsOf(poll),
      people
        ? db
            .select({
              answerId: pollVotes.answerId,
              id: user.id,
              name: user.name,
            })
            .from(pollVotes)
            .innerJoin(user, eq(user.id, pollVotes.userId))
            .where(counted)
            .orderBy(pollVotes.createdAt)
        : [],
      via
        ? db
            .select({
              via: pollVotes.via,
              voters: sql<number>`count(distinct ${pollVotes.voter})::int`,
            })
            .from(pollVotes)
            .where(counted)
            .groupBy(pollVotes.via)
        : [],
    ]);
    return {
      poll,
      closed: pollClosed(poll, now()),
      voters: count.voters,
      answers: poll.answers.map((answer) => ({
        id: answer.id,
        label: answer.label,
        votes: count.answers.get(answer.id) ?? 0,
        people: people
          ? named
              .filter((row) => row.answerId === answer.id)
              .map(({ id, name }) => ({ id, name }))
          : null,
      })),
      via: via
        ? {
            web: routes.find((row) => row.via === "web")?.voters ?? 0,
            email: routes.find((row) => row.via === "email")?.voters ?? 0,
          }
        : null,
    };
  }

  /**
   * The voter for a subscriber voting from an email: the member with a
   * verified account at their address, so their vote on the site and from
   * the email is one; otherwise the subscriber.
   */
  async function subscriberVoter(subscriberId: string): Promise<Voter | null> {
    const [row] = await db
      .select({ id: subscribers.id, userId: user.id })
      .from(subscribers)
      .leftJoin(
        user,
        and(
          sql`lower(${user.email}) = ${subscribers.email}`,
          eq(user.emailVerified, true),
        ),
      )
      .where(eq(subscribers.id, subscriberId))
      .limit(1);
    if (!row) return null;
    return row.userId
      ? { key: `u:${row.userId}`, userId: row.userId, subscriberId }
      : { key: `s:${row.id}`, userId: null, subscriberId };
  }

  /** Every vote in a poll goes: the post holding it is deleted. */
  async function forget(tx: Db, poll: Poll | null) {
    if (poll) await tx.delete(pollVotes).where(eq(pollVotes.pollId, poll.id));
  }

  return {
    view,
    vote,
    mine,
    settleEdit,
    tally,
    subscriberVoter,
    forget,
  };
}

export type Polls = ReturnType<typeof createPolls>;

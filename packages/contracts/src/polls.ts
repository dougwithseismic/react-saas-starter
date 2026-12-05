/*
 * Polls (PRD 120): one question with two to ten answers, in a community
 * post or a newsletter post. A poll is kept with its post (a `poll`
 * column) and its votes in `poll_votes`, keyed by the poll's id, so a
 * poll taken off and put back starts again. The server gives the poll and
 * each answer its id (`settlePoll`): an answer kept through an edit keeps
 * its votes, and one taken away loses them.
 */
import { z } from "zod";
import { oneLine } from "./answer-rules.js";

export const pollLimits = {
  question: 200,
  answer: 100,
  minAnswers: 2,
  maxAnswers: 10,
} as const;

/** Who sees the counts: voters once they've voted (and everyone once it closes), or only the team. */
export const pollResultsChoices = ["voters", "admins"] as const;
export const pollResultsSchema = z.enum(pollResultsChoices);
export type PollResults = z.infer<typeof pollResultsSchema>;
export const pollResultsLabels: Record<PollResults, string> = {
  voters: "After they vote",
  admins: "Only to the team",
};

/** A poll's or an answer's id: letters, digits, `_` and `-`, so it fits a signed link. */
const pollIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,40}$/, "That isn't a poll id");

const filledLine = (max: number, empty: string) => oneLine(max).min(1, empty);

export const pollAnswerInputSchema = z.strictObject({
  /** An answer already in the poll keeps its id, and so its votes. */
  id: pollIdSchema.optional(),
  label: filledLine(pollLimits.answer, "Write the answer"),
});

export const pollInputSchema = z
  .strictObject({
    question: filledLine(pollLimits.question, "Ask a question"),
    answers: z
      .array(pollAnswerInputSchema)
      .min(pollLimits.minAnswers, "Give at least two answers")
      .max(pollLimits.maxAnswers, `Up to ${pollLimits.maxAnswers} answers`),
    multiple: z.boolean().default(false),
    /** When voting stops; null keeps it open. */
    closesAt: z.iso.datetime({ offset: true }).nullable().default(null),
    results: pollResultsSchema.default("voters"),
    /** Community polls: the team sees counts but not who voted for what. */
    anonymous: z.boolean().default(false),
  })
  .superRefine((poll, ctx) => {
    const labels = new Set(
      poll.answers.map((answer) => answer.label.toLowerCase()),
    );
    if (labels.size !== poll.answers.length)
      ctx.addIssue({
        code: "custom",
        path: ["answers"],
        message: "List each answer once",
      });
    const ids = poll.answers.flatMap((answer) => answer.id ?? []);
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({
        code: "custom",
        path: ["answers"],
        message: "Two answers have the same id",
      });
  });
/** A poll as sent, checked; a kept `Poll` is one too. */
export type PollSettings = z.output<typeof pollInputSchema>;

/** A poll as it's kept with its post. */
export const pollSchema = z.object({
  id: pollIdSchema,
  question: z.string(),
  answers: z.array(z.object({ id: pollIdSchema, label: z.string() })),
  multiple: z.boolean(),
  closesAt: z.string().nullable(),
  results: pollResultsSchema,
  anonymous: z.boolean(),
});
export type Poll = z.infer<typeof pollSchema>;

/** A kept poll, or null when the column holds anything else. */
export function readPoll(value: unknown): Poll | null {
  const parsed = pollSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** A kept poll as an editor holds it: each answer with its id, so it keeps its votes. */
export function pollSettingsOf(poll: Poll): PollSettings {
  return {
    question: poll.question,
    answers: poll.answers.map(({ id, label }) => ({ id, label })),
    multiple: poll.multiple,
    closesAt: poll.closesAt,
    results: poll.results,
    anonymous: poll.anonymous,
  };
}

/** A new poll in an editor: a question to ask and two answers to write. */
export const blankPoll = (): PollSettings => ({
  question: "",
  answers: [{ label: "" }, { label: "" }],
  multiple: false,
  closesAt: null,
  results: "voters",
  anonymous: false,
});

const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

/**
 * The poll to keep from what was sent: the poll keeps its id, and each
 * answer that names one of the poll's answers keeps that answer's id. Any
 * other id is dropped for a new one, so an edit can't take another poll's.
 */
export function settlePoll(input: PollSettings, before: Poll | null): Poll {
  const known = new Set(before?.answers.map((answer) => answer.id));
  return {
    id: before?.id ?? newId(),
    question: input.question,
    answers: input.answers.map((answer) => ({
      id: answer.id && known.has(answer.id) ? answer.id : newId(),
      label: answer.label,
    })),
    multiple: input.multiple,
    closesAt: input.closesAt ? new Date(input.closesAt).toISOString() : null,
    results: input.results,
    anonymous: input.anonymous,
  };
}

/**
 * What an edit costs the votes so far: the answers taken away, and
 * whether every vote goes (one answer each now, where it was several).
 */
export function pollEditLosses(before: Poll | null, after: Poll | null) {
  if (!before) return { all: false, answers: [] as string[] };
  if (!after || after.id !== before.id || (before.multiple && !after.multiple))
    return { all: true, answers: [] as string[] };
  const kept = new Set(after.answers.map((answer) => answer.id));
  return {
    all: false,
    answers: before.answers
      .map((answer) => answer.id)
      .filter((id) => !kept.has(id)),
  };
}

export const pollClosed = (poll: Pick<Poll, "closesAt">, now = new Date()) =>
  !!poll.closesAt && new Date(poll.closesAt).getTime() <= now.getTime();

/** The answers a voter chose: none takes their vote back. */
export const pollVoteSchema = z.strictObject({
  choices: z.array(pollIdSchema).max(pollLimits.maxAnswers),
});

/** A poll as one reader sees it. */
export const pollViewSchema = z.object({
  id: z.string(),
  question: z.string(),
  answers: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      /** Null while the counts are hidden from this reader. */
      votes: z.number().int().nullable(),
    }),
  ),
  multiple: z.boolean(),
  closesAt: z.string().nullable(),
  closed: z.boolean(),
  results: pollResultsSchema,
  anonymous: z.boolean(),
  /** People who voted; null while the counts are hidden. */
  voters: z.number().int().nullable(),
  /** The answers this reader chose. */
  mine: z.array(z.string()),
  canVote: z.boolean(),
  /** May close it early (a community post's author or moderators), while it's open. */
  canClose: z.boolean(),
  /** Why they can't vote, or why the counts are hidden. */
  note: z.string().nullable(),
  /** The team (or the space's moderators) may open who voted. */
  canSeeVoters: z.boolean(),
});
export type PollView = z.infer<typeof pollViewSchema>;

/** A poll's results for the team. */
export const pollTallySchema = z.object({
  poll: pollSchema,
  closed: z.boolean(),
  voters: z.number().int(),
  answers: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      votes: z.number().int(),
      /** Who chose it; null for an anonymous poll, a newsletter's, or the read-only demo. */
      people: z
        .array(z.object({ id: z.string(), name: z.string() }))
        .nullable(),
    }),
  ),
  /** Newsletter polls: votes on the site and from the email. */
  via: z.object({ web: z.number().int(), email: z.number().int() }).nullable(),
});
export type PollTally = z.infer<typeof pollTallySchema>;

/** What `/email/poll` shows after a click in an email. */
export const pollEmailVoteSchema = z.object({
  poll: pollViewSchema,
  post: z.object({ title: z.string(), url: z.string().nullable() }),
  /** The vote was counted this time. */
  counted: z.boolean(),
});
export type PollEmailVote = z.infer<typeof pollEmailVoteSchema>;

export const pollEmailVoteInputSchema = z.strictObject({
  token: z.string().min(1).max(200),
  /** Absent: the answer the clicked link names. */
  choices: z.array(pollIdSchema).max(pollLimits.maxAnswers).optional(),
});

/** Share of the votes, to the nearest whole percent. */
export function pollShare(votes: number, total: number) {
  return total > 0 ? Math.round((votes / total) * 100) : 0;
}

/**
 * "Closes Fri 5 Dec, 18:00" or "Closed": in the reader's time zone, or in
 * `timeZone` and named, where the reader's isn't known (an email).
 */
export function pollClosingText(
  poll: Pick<Poll, "closesAt">,
  { now = new Date(), timeZone }: { now?: Date; timeZone?: string } = {},
) {
  if (!poll.closesAt) return null;
  if (pollClosed(poll, now)) return "Closed";
  const when = new Date(poll.closesAt).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone, timeZoneName: "short" } : {}),
  });
  return `Closes ${when}`;
}

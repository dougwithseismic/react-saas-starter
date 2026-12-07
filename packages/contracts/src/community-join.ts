/*
 * Questions before joining (PRD 124, part A). An admin can ask people a
 * few questions before they join the community, or one space, and approve
 * or decline each request from the moderation queue. Until they're
 * approved, the community (or the space) stays locked to them, the way a
 * plan locks a space. Everyone already taking part when it's turned on is
 * let in.
 */
import { z } from "zod";
import { checkChoices, oneLine } from "./answer-rules.js";

export const joinLimits = {
  questions: 5,
  label: 200,
  options: 10,
  option: 80,
  answer: 1_000,
} as const;

/** Days a member waits after a decline before they can ask again. */
export const joinRetryDays = 7;

/** When someone declined at `decidedAt` can ask again. */
export const joinRetryAt = (decidedAt: Date) =>
  new Date(decidedAt.getTime() + joinRetryDays * 24 * 60 * 60_000);

/** A date as the lock card and the email say it: "11 December". */
export const joinDate = (at: Date | string) =>
  new Date(at).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

export const joinQuestionKinds = ["text", "choice"] as const;
export const joinQuestionKindSchema = z.enum(joinQuestionKinds);
export type JoinQuestionKind = z.infer<typeof joinQuestionKindSchema>;
export const joinQuestionKindLabels: Record<JoinQuestionKind, string> = {
  text: "Written answer",
  choice: "One of a list",
};

/** One line, not blank. */
const line = (max: number, blank: string) =>
  oneLine(max).pipe(z.string().min(1, blank));

const questionId = z
  .string()
  .regex(/^[a-z0-9-]{1,40}$/, "A question's id is letters, digits and dashes");

/** A question as it's saved: a written answer, or one of a list. */
export const joinQuestionSchema = z
  .strictObject({
    id: questionId,
    label: line(joinLimits.label, "Write the question"),
    kind: joinQuestionKindSchema,
    options: z
      .array(line(joinLimits.option, "Write each answer"))
      .max(joinLimits.options),
    required: z.boolean(),
  })
  .superRefine(checkChoices);
export type JoinQuestion = z.infer<typeof joinQuestionSchema>;

/** Whether to ask before letting people in, and what. */
export const joinSettingsSchema = z
  .strictObject({
    on: z.boolean(),
    questions: z.array(joinQuestionSchema).max(joinLimits.questions),
  })
  .refine(
    (join) =>
      new Set(join.questions.map((question) => question.id)).size ===
      join.questions.length,
    "Each question needs its own id",
  );
export type JoinSettings = z.infer<typeof joinSettingsSchema>;

export const joinOff: JoinSettings = { on: false, questions: [] };

/**
 * A stored setting, read. Nothing saved is off; a setting this build can't
 * read still asks for approval, with no questions, so a broken value never
 * opens the door.
 */
export function readJoinSettings(value: unknown): JoinSettings {
  if (value === null || value === undefined) return joinOff;
  return (
    joinSettingsSchema.safeParse(value).data ?? { on: true, questions: [] }
  );
}

/** What a member sends: an answer to each question, by its id. */
export const joinRequestInputSchema = z.strictObject({
  answers: z
    .array(
      z.strictObject({
        questionId,
        answer: z.string().trim().max(joinLimits.answer),
      }),
    )
    .max(joinLimits.questions),
});
export type JoinRequestInput = z.infer<typeof joinRequestInputSchema>;

/** An answer as it's kept: with the question as it was asked. */
export type JoinAnswer = { questionId: string; label: string; answer: string };

/**
 * The answers to keep, in the questions' order, or what's wrong with them:
 * every required question answered, a choice one of its list, a written
 * answer within its length. Answers to questions no longer asked are left
 * out.
 */
export function joinAnswersFor(
  questions: readonly JoinQuestion[],
  input: JoinRequestInput,
): { answers: JoinAnswer[] } | { problem: string } {
  const given = new Map(
    input.answers.map((each) => [each.questionId, each.answer.trim()]),
  );
  const answers: JoinAnswer[] = [];
  for (const question of questions) {
    const answer = given.get(question.id) ?? "";
    if (!answer) {
      if (question.required) return { problem: `Answer "${question.label}"` };
      continue;
    }
    if (question.kind === "choice" && !question.options.includes(answer))
      return { problem: `Choose an answer to "${question.label}"` };
    answers.push({ questionId: question.id, label: question.label, answer });
  }
  return { answers };
}

/**
 * What a member sees where they'd join the community or a space: the
 * questions, and how their request stands. `none` asks the questions.
 */
export const joinStateSchema = z.object({
  questions: z.array(joinQuestionSchema),
  status: z.enum(["none", "pending", "declined"]),
  /** When they asked, while it waits or once it's declined. */
  askedAt: z.string().nullable(),
  /** After a decline: when they can ask again (null: now). */
  retryAt: z.string().nullable(),
});
export type JoinState = z.infer<typeof joinStateSchema>;

/** What a locked community or space says to someone who'd join it. */
export function joinLockText(
  state: Pick<JoinState, "status" | "retryAt">,
  where: "community" | "space",
): string {
  const it = where === "community" ? "the community" : "this space";
  if (state.status === "pending")
    return `Your request to join ${it} is waiting for approval. You'll hear when it's decided.`;
  if (state.status === "declined")
    return state.retryAt
      ? `Your request to join ${it} wasn't approved. You can ask again from ${joinDate(state.retryAt)}.`
      : `Your request to join ${it} wasn't approved. You can ask again.`;
  return `Ask to join ${it}: answer a few questions and a moderator will let you in.`;
}

/** A request waiting in the moderation queue. */
export const joinRequestSchema = z.object({
  id: z.string(),
  person: z.object({
    id: z.string(),
    name: z.string(),
    /** Their profile's page, when it shows to members. */
    path: z.string().nullable(),
  }),
  /** Null: the whole community. (community.ts imports this file, so the
   * space's shape is spelled out rather than imported.) */
  space: z
    .object({
      id: z.string(),
      slug: z.string(),
      name: z.string(),
      emoji: z.string(),
    })
    .nullable(),
  answers: z.array(z.object({ label: z.string(), answer: z.string() })),
  createdAt: z.string(),
});
export type JoinRequest = z.infer<typeof joinRequestSchema>;

/** A moderator's decision on a request, and what the route answers. */
export type JoinDecision = "approve" | "decline";
export const joinDecisionResultSchema = z.object({
  ok: z.literal(true),
  userId: z.string(),
});

/** A bell notice about a decision: approved or declined. */
export const joinOutcomes = ["join_approved", "join_declined"] as const;
export type JoinOutcome = (typeof joinOutcomes)[number];

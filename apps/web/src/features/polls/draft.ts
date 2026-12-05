/*
 * A poll being written (PRD 120), in the community's composer and the
 * newsletter's editor alike: its answers added and taken away, its closing
 * time in the reader's own clock, and what's wrong with it before it's sent.
 */
import {
  type PollSettings,
  pollClosed,
  pollInputSchema,
  pollLimits,
} from "@repo/contracts";

const pad = (value: number) => String(value).padStart(2, "0");

/** A datetime-local input's value for an ISO time, in the reader's zone. */
export function localInputOf(iso: string | null) {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** The ISO time a datetime-local input's value means, or null when empty. */
export function isoOfLocalInput(value: string) {
  if (!value) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

export const canAddAnswer = (poll: PollSettings) =>
  poll.answers.length < pollLimits.maxAnswers;
export const canRemoveAnswer = (poll: PollSettings) =>
  poll.answers.length > pollLimits.minAnswers;

export const withAnswer = (poll: PollSettings): PollSettings => ({
  ...poll,
  answers: [...poll.answers, { label: "" }],
});

export const withoutAnswer = (
  poll: PollSettings,
  index: number,
): PollSettings => ({
  ...poll,
  answers: poll.answers.filter((_, at) => at !== index),
});

export const withAnswerLabel = (
  poll: PollSettings,
  index: number,
  label: string,
): PollSettings => ({
  ...poll,
  answers: poll.answers.map((answer, at) =>
    at === index ? { ...answer, label } : answer,
  ),
});

/**
 * What's wrong with a poll before it's sent, or null. `future` refuses a
 * closing time already past (a community poll can't open closed).
 */
export function pollProblem(poll: PollSettings, { future = false } = {}) {
  const parsed = pollInputSchema.safeParse(poll);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const answer = issue?.path[0] === "answers" ? issue.path[1] : undefined;
    return typeof answer === "number"
      ? `Answer ${answer + 1}: ${issue?.message}`
      : (issue?.message ?? "Check the poll.");
  }
  if (future && poll.closesAt && pollClosed(poll))
    return "Choose a closing time in the future.";
  return null;
}

/*
 * Quizzes (PRD 99, part B1): a form in quiz mode. Each question it scores
 * has its right answers and an explanation; the form has a pass mark and a
 * number of tries. The answers are kept apart from the definition (the
 * form's `quiz`, copied to `published_quiz` on Publish), so nothing a
 * visitor loads carries them: the server scores each try and only then
 * says what was right.
 *
 * Kept free of forms.ts, which imports this file.
 */
import { z } from "zod";
import type { FormField, FormValue } from "./forms.js";

export const quizLimits = {
  explanation: 1000,
  // Text questions: the answers accepted.
  accepted: 10,
  answer: 200,
  // Tries per person; unset is no limit.
  attempts: 20,
} as const;

/** The field types a quiz can score. */
export const quizFieldTypes = [
  "radio",
  "select",
  "checkboxes",
  "text",
  "number",
] as const;
export type QuizFieldType = (typeof quizFieldTypes)[number];
export const isQuizField = (type: string): type is QuizFieldType =>
  (quizFieldTypes as readonly string[]).includes(type);

/**
 * A question's right answers: the option values for choices (any one of
 * them for single choice, exactly that set for multiple choice), the
 * answers accepted for text (case and spacing ignored), the number for a
 * number.
 */
export const quizAnswerSchema = z.object({
  correct: z
    .array(z.string().trim().min(1).max(quizLimits.answer))
    .max(50)
    .default([]),
  explanation: z.string().trim().max(quizLimits.explanation).default(""),
});
export type QuizAnswer = z.infer<typeof quizAnswerSchema>;

export const formQuizSchema = z.object({
  enabled: z.boolean(),
  // The share of questions to get right, in percent.
  passMark: z.number().int().min(0).max(100),
  // Tries per person; null for as many as they like.
  attempts: z.number().int().min(1).max(quizLimits.attempts).nullable(),
  // By field id, so renaming a field's key keeps its answer.
  answers: z.record(z.string().max(200), quizAnswerSchema),
});
export type FormQuiz = z.infer<typeof formQuizSchema>;

export const defaultFormQuiz: FormQuiz = {
  enabled: false,
  passMark: 70,
  attempts: null,
  answers: {},
};

/** A stored quiz, checked; a bad or missing one is none. */
export function readFormQuiz(value: unknown): FormQuiz | null {
  const parsed = formQuizSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** What a Form block learns of a quiz before anyone answers: no answers. */
export const publicQuizSchema = z.object({
  passMark: z.number().int(),
  attempts: z.number().int().nullable(),
  questions: z.number().int(),
});
export type PublicQuiz = z.infer<typeof publicQuizSchema>;

/** One question's mark, after a try. */
export const quizQuestionResultSchema = z.object({
  fieldId: z.string(),
  label: z.string(),
  correct: z.boolean(),
  explanation: z.string(),
  // The right answer in words: only once they've passed or have no tries
  // left, so a retake can't be copied from the last one.
  answer: z.string().nullable(),
});
export type QuizQuestionResult = z.infer<typeof quizQuestionResultSchema>;

export const quizResultSchema = z.object({
  // In percent, rounded.
  score: z.number().int(),
  right: z.number().int(),
  total: z.number().int(),
  passed: z.boolean(),
  passMark: z.number().int(),
  // Tries left after this one; null for no limit.
  attemptsLeft: z.number().int().nullable(),
  questions: z.array(quizQuestionResultSchema),
});
export type QuizResult = z.infer<typeof quizResultSchema>;

/** Where someone stands with a quiz, for the Form block and the player. */
export const quizStandingSchema = z.object({
  signedIn: z.boolean(),
  attempts: z.number().int(),
  attemptsLeft: z.number().int().nullable(),
  passed: z.boolean(),
  // Their best score, in percent; null before a first try.
  best: z.number().int().nullable(),
});
export type QuizStanding = z.infer<typeof quizStandingSchema>;

/* Scoring ------------------------------------------------------------------ */

const plain = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

/** The questions a quiz scores: its fields that can be, with an answer set. */
export function quizQuestions(fields: readonly FormField[], quiz: FormQuiz) {
  return fields.filter(
    (field) =>
      isQuizField(field.type) &&
      (quiz.answers[field.id]?.correct.length ?? 0) > 0,
  );
}

function answerWords(field: FormField, correct: readonly string[]) {
  if (field.type === "radio" || field.type === "select")
    return correct
      .map(
        (value) =>
          field.options?.find((option) => option.value === value)?.label ||
          value,
      )
      .join(" or ");
  if (field.type === "checkboxes")
    return correct
      .map(
        (value) =>
          field.options?.find((option) => option.value === value)?.label ||
          value,
      )
      .join(", ");
  return correct.join(" or ");
}

/** Whether one answer is right. An unanswered question is wrong. */
export function quizAnswerIsRight(
  field: FormField,
  correct: readonly string[],
  value: FormValue | undefined,
) {
  if (value === undefined || value === "" || correct.length === 0) return false;
  switch (field.type) {
    case "radio":
    case "select":
      return typeof value === "string" && correct.includes(value);
    case "checkboxes": {
      if (!Array.isArray(value)) return false;
      const picked = new Set(value);
      const wanted = new Set(correct);
      return (
        picked.size === wanted.size &&
        [...wanted].every((item) => picked.has(item))
      );
    }
    case "text":
      return (
        typeof value === "string" &&
        correct.some((answer) => plain(answer) === plain(value))
      );
    case "number": {
      const given = typeof value === "number" ? value : Number(value);
      return (
        Number.isFinite(given) &&
        correct.some((answer) => Number(answer) === given)
      );
    }
    default:
      return false;
  }
}

/**
 * A quiz that can be taken: in quiz mode, with at least one question that
 * has its right answer set. Otherwise it's no quiz at all: nothing to pass,
 * and a lesson set to complete by it is ticked as usual.
 */
export function scorableQuiz(
  fields: readonly FormField[],
  quiz: FormQuiz | null | undefined,
): FormQuiz | null {
  return quiz?.enabled && quizQuestions(fields, quiz).length > 0 ? quiz : null;
}

/**
 * Scores a try on the server. `fields` are all the form's fields: every
 * question with a right answer set is scored, and one a rule hid (so it
 * came back unanswered) counts as wrong, so hiding questions can't raise
 * a score. `values` are the checked answers by field key. Every
 * question's answer is in the result; the caller hides them before a
 * retake (`withheldAnswers`). With no question to score, nothing passes.
 */
export function scoreQuiz(
  fields: readonly FormField[],
  quiz: FormQuiz,
  values: Record<string, FormValue | undefined>,
  attemptsLeft: number | null,
): QuizResult {
  const questions = quizQuestions(fields, quiz).map((field) => {
    const answer = quiz.answers[field.id] ?? { correct: [], explanation: "" };
    return {
      fieldId: field.id,
      label: field.label,
      correct: quizAnswerIsRight(field, answer.correct, values[field.key]),
      explanation: answer.explanation,
      answer: answerWords(field, answer.correct),
    };
  });
  const right = questions.filter((question) => question.correct).length;
  const total = questions.length;
  // A quiz with nothing to score can't be passed.
  const score = total ? Math.round((right / total) * 100) : 0;
  const passed = total > 0 && score >= quiz.passMark;
  return {
    score,
    right,
    total,
    passed,
    passMark: quiz.passMark,
    attemptsLeft,
    questions,
  };
}

/** The result as the person sees it: the answers only once they're done. */
export function withheldAnswers(result: QuizResult): QuizResult {
  if (result.passed || result.attemptsLeft === 0) return result;
  return {
    ...result,
    questions: result.questions.map((question) => ({
      ...question,
      answer: null,
    })),
  };
}

/** "3 of 4 right, 75%", for the result and the Students tab. */
export function quizScoreWords(result: Pick<QuizResult, "right" | "total">) {
  const score = result.total
    ? Math.round((result.right / result.total) * 100)
    : 0;
  return `${result.right} of ${result.total} right, ${score}%`;
}

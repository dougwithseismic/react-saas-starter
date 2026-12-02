/*
 * A form's answers as a read-only account reads them (PRD 114): what a real
 * person typed reads "Hidden in the demo", their email is masked, files keep
 * their place but not their name (and can't be downloaded), and where they
 * came from keeps its page and source but not the ad click that's theirs.
 * Picked choices and ratings stay, so the inbox and the scores still read as
 * real. The demo's own answers read in full.
 */
import {
  type FormField,
  type FormFieldType,
  type FormScores,
  fileAnswers,
  type Submission,
} from "@repo/contracts";
import { hiddenInDemo, type Privacy } from "../../lib/demo-privacy.js";

// Answers picked from the form's own choices: nobody's words.
const picked = new Set<FormFieldType>([
  "select",
  "radio",
  "checkboxes",
  "checkbox",
  "rating",
]);

function answerShown(
  field: Pick<FormField, "type"> | undefined,
  value: unknown,
  privacy: Privacy,
): unknown {
  if (value === null || value === undefined || value === "") return value;
  if (field && picked.has(field.type)) return value;
  if (field?.type === "file" || fileAnswers(value).length)
    return fileAnswers(value).map((file) => `${file.id}/${hiddenInDemo}`);
  if (field?.type === "email" && typeof value === "string")
    return privacy.email(value);
  return hiddenInDemo;
}

const masked = (values: Record<string, string>) =>
  Object.fromEntries(Object.keys(values).map((key) => [key, "•••"]));

/** One submission as the caller reads it, given the form's fields. */
export function submissionShown(
  submission: Submission,
  fields: Pick<FormField, "key" | "type">[],
  privacy: Privacy,
): Submission {
  if (privacy.shows(submission.id, submission.formId)) return submission;
  const byKey = new Map(fields.map((field) => [field.key, field]));
  const { context } = submission;
  return {
    ...submission,
    email: privacy.email(submission.email),
    answers: Object.fromEntries(
      Object.entries(submission.answers).map(([key, value]) => [
        key,
        answerShown(byKey.get(key), value, privacy),
      ]),
    ),
    context: {
      ...context,
      page: privacy.emailsIn(context.page),
      referrer: privacy.emailsIn(context.referrer),
      utm: privacy.people(context.utm),
      // An ad network's id for this person's click.
      clickIds: masked(context.clickIds),
      firstTouch: context.firstTouch && {
        ...context.firstTouch,
        landingPath: privacy.emailsIn(context.firstTouch.landingPath),
        referrer: privacy.emailsIn(context.firstTouch.referrer),
        utm: privacy.people(context.firstTouch.utm),
      },
      userEmail: privacy.email(context.userEmail, context.userId),
      spamReason: privacy.emailsIn(context.spamReason),
      addedBy: context.addedBy && {
        ...context.addedBy,
        name: privacy.name(context.addedBy.name, context.addedBy.id),
      },
      editedBy: context.editedBy && {
        ...context.editedBy,
        name: privacy.name(context.editedBy.name, context.editedBy.id),
      },
    },
  };
}

type Quote = { text: string; at: string };

/**
 * A form's scores as the caller reads them: the counts and shares stay, and
 * the words people wrote in a follow-up or an "Other" read "Hidden in the
 * demo" (the "Was this helpful?" answers among them).
 */
export function scoresShown(
  scores: FormScores,
  formId: string,
  privacy: Privacy,
): FormScores {
  if (privacy.shows(formId)) return scores;
  const quotes = (answers: Quote[]) =>
    answers.map((quote) => ({ ...quote, text: privacy.text(quote.text) }));
  return {
    ...scores,
    scores: scores.scores.map((score) => ({
      ...score,
      followUps: score.followUps.map((followUp) => ({
        ...followUp,
        groups: followUp.groups.map((group) => ({
          ...group,
          answers: quotes(group.answers),
        })),
      })),
      ...(score.type === "choices" && score.other
        ? { other: { ...score.other, answers: quotes(score.other.answers) } }
        : {}),
    })),
  };
}

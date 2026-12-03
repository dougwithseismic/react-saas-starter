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
  fileAnswers,
  isOtherAnswer,
  otherAnswer,
  otherAnswerText,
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

// A picked "Other" keeps its place but not what they typed in its box.
const typedOther = (value: unknown) =>
  isOtherAnswer(value) && otherAnswerText(value)
    ? otherAnswer(hiddenInDemo)
    : value;

/**
 * Whether an answer holds words a real person typed, which a read-only
 * account doesn't read: anything but picked choices, or an Other's box.
 */
export function typedAnswer(field: Pick<FormField, "type">, value: unknown) {
  if (!picked.has(field.type)) return true;
  return (Array.isArray(value) ? value : [value]).some(
    (item) => isOtherAnswer(item) && !!otherAnswerText(item),
  );
}

function answerShown(
  field: Pick<FormField, "type"> | undefined,
  value: unknown,
  privacy: Privacy,
): unknown {
  if (value === null || value === undefined || value === "") return value;
  if (field && picked.has(field.type))
    return Array.isArray(value) ? value.map(typedOther) : typedOther(value);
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
  // A sample form's answers are still each sender's: only the demo's own
  // answers read whole.
  if (privacy.shows(submission.id)) return submission;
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

/**
 * One submission's answers as a form's scores count them for the caller:
 * picked choices and ratings stay, so the counts and shares stay real, and
 * the words a real person wrote (a follow-up, an "Other", the "Was this
 * helpful?" answers among them) read "Hidden in the demo". The demo's own
 * submissions count whole.
 */
export function scoredAnswersShown(
  answers: Record<string, unknown>,
  submissionId: string,
  fields: Pick<FormField, "key" | "type">[],
  privacy: Privacy,
): Record<string, unknown> {
  if (privacy.shows(submissionId)) return answers;
  const byKey = new Map(fields.map((field) => [field.key, field]));
  return Object.fromEntries(
    Object.entries(answers).map(([key, value]) => [
      key,
      answerShown(byKey.get(key), value, privacy),
    ]),
  );
}

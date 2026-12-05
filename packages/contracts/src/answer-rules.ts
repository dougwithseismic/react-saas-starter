/*
 * Rules a one-line answer and a list of answers to choose from share:
 * profiles (member-profiles.ts), the questions before joining
 * (community-join.ts) and polls (polls.ts). Imports only zod, so all can.
 */
import { z } from "zod";

/** One line: no line breaks, no control characters. */
export const oneLine = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it to ${max} characters`)
    .refine((value) => !/\p{Cc}/u.test(value), "Keep it to one line");

/**
 * Checks a list's answers on a question or field: only a list has them,
 * and a list needs two or more, each once (whatever the case).
 */
export function checkChoices(
  item: { kind: string; options: readonly string[] },
  ctx: z.RefinementCtx,
) {
  const issue = (message: string) =>
    ctx.addIssue({ code: "custom", path: ["options"], message });
  if (item.kind !== "choice") {
    if (item.options.length) issue("Only a list has answers to choose from");
    return;
  }
  if (item.options.length < 2)
    issue("Give at least two answers to choose from");
  const seen = new Set(item.options.map((each) => each.toLowerCase()));
  if (seen.size !== item.options.length) issue("List each answer once");
}

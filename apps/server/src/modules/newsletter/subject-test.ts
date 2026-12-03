/*
 * Subject line tests (PRD 100, part B). Both subjects go to a sample of the
 * list, half each, picked by a hash of the send and the address, so the same
 * send always splits the same way. After the wait, the subject with more
 * clickers (scanners left out, never opens) goes to everyone held back. A
 * tie keeps the first subject.
 */
import { createHash } from "node:crypto";
import type { SubjectTest, SubjectVariant } from "@repo/contracts";

/** A broadcast's test as it runs, kept on its send. */
export type SubjectTestState = SubjectTest & {
  /** Recipients per subject. */
  arm: number;
  decideAt: string | null;
  winner: SubjectVariant | null;
  decidedAt: string | null;
  clickers: Record<SubjectVariant, number> | null;
  /** Why it didn't run. */
  skipped: string | null;
};

export const tooSmallToSplit =
  "The list was too small to split, so everyone got the first subject.";

const rank = (sendId: string, email: string) =>
  createHash("sha256").update(`${sendId}:${email}`).digest("hex");

/**
 * The two arms and everyone held back. Each arm is `sample`/2 percent of
 * the list, rounded down; an arm of nobody means no test.
 */
export function splitForTest<T extends { email: string }>(
  sendId: string,
  recipients: T[],
  sample: number,
) {
  const arm = Math.floor((recipients.length * sample) / 200);
  const ordered = recipients
    .map((recipient) => ({ recipient, key: rank(sendId, recipient.email) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ recipient }) => recipient);
  return {
    arm,
    a: ordered.slice(0, arm),
    b: ordered.slice(arm, arm * 2),
    held: ordered.slice(arm * 2),
  };
}

/** The winner by clickers; a tie keeps the first subject. */
export const pickWinner = (
  clickers: Record<SubjectVariant, number>,
): SubjectVariant => (clickers.b > clickers.a ? "b" : "a");

/** A send's stored test, or null. */
export function testStateOf(value: unknown): SubjectTestState | null {
  if (!value || typeof value !== "object") return null;
  const state = value as Partial<SubjectTestState>;
  if (typeof state.sample !== "number" || typeof state.waitHours !== "number")
    return null;
  return {
    sample: state.sample,
    waitHours: state.waitHours,
    arm: state.arm ?? 0,
    decideAt: state.decideAt ?? null,
    winner: state.winner ?? null,
    decidedAt: state.decidedAt ?? null,
    clickers: state.clickers ?? null,
    skipped: state.skipped ?? null,
  };
}

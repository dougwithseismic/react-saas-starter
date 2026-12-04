/*
 * "Which plan is right for you?" (PRD 95, part B): a few questions, then the
 * plan that fits. The questions and the answer come from billing.ts, so a
 * plan's new seat limit or feature changes the quiz with it: how many
 * people, how many projects, which features. The cheapest plan (in
 * `planIds` order) that covers every answer wins; when none does, the
 * biggest is suggested with a word to get in touch.
 */
import {
  type Feature,
  featureIds,
  type Plan,
  planIds,
  plans,
} from "./billing.js";
import { planFeatureLabels, planLines } from "./plan-facts.js";

export const planQuizBlockName = "PlanQuiz";

export type PlanQuizProps = {
  title: string;
  text: string;
  /** The button that shows the answer. */
  submitLabel: string;
  /** Under the answer, to the pricing page. */
  compareLabel: string;
};

export const planQuizDefaults: PlanQuizProps = {
  title: "Which plan is right for you?",
  text: "Answer three quick questions and we'll point you to the plan that fits.",
  submitLabel: "Show my plan",
  compareLabel: "Compare every plan",
};

export type PlanQuizKey = "seats" | "projects" | "features";
export type PlanQuizOption = { value: string; label: string };
export type PlanQuizQuestion = {
  key: PlanQuizKey;
  label: string;
  /** Features: pick any. The others: pick one. */
  multiple: boolean;
  options: PlanQuizOption[];
};

/** The plans in their billing order, cheapest first. */
const planList = (): Plan[] => planIds.map((id) => plans[id]);

/** The distinct limits plans have, smallest first; null (none) left out. */
function limits(list: readonly Plan[], key: "seats" | "projects") {
  return [
    ...new Set(
      list
        .map((plan) => plan.entitlements[key])
        .filter((value): value is number => value !== null),
    ),
  ].sort((a, b) => a - b);
}

/**
 * Options for a limit: one per plan's limit as a range ("2 to 5"), then
 * "More than" the biggest. Each option's value is the most it stands for.
 */
function rangeOptions(
  values: number[],
  word: (n: number) => string,
  first: (n: number) => string,
): PlanQuizOption[] {
  const options = values.map((value, index) => {
    const from = index === 0 ? null : (values[index - 1] ?? 0) + 1;
    const label =
      from === null
        ? first(value)
        : from === value
          ? word(value)
          : `${from} to ${value}`;
    return { value: String(value), label };
  });
  const top = values.at(-1);
  if (top !== undefined)
    options.push({ value: String(top + 1), label: `More than ${top}` });
  return options;
}

/**
 * The quiz's questions, from the plans. A question every plan answers the
 * same way (all the same seats, no features) is left out.
 */
export function planQuizQuestions(
  list: readonly Plan[] = planList(),
): PlanQuizQuestion[] {
  const questions: PlanQuizQuestion[] = [];
  const seats = limits(list, "seats");
  if (seats.length > 1 || list.some((plan) => plan.entitlements.seats === null))
    questions.push({
      key: "seats",
      label: "How many people will use it?",
      multiple: false,
      options: rangeOptions(
        seats,
        (n) => String(n),
        (n) => (n === 1 ? "Just me" : `Up to ${n}`),
      ),
    });
  const projects = limits(list, "projects");
  if (
    projects.length > 1 ||
    list.some((plan) => plan.entitlements.projects === null)
  )
    questions.push({
      key: "projects",
      label: "How many projects will you run?",
      multiple: false,
      options: rangeOptions(
        projects,
        (n) => String(n),
        (n) => `Up to ${n}`,
      ),
    });
  const features = featureIds.filter((feature) =>
    list.some((plan) =>
      (plan.entitlements.features as readonly Feature[]).includes(feature),
    ),
  );
  if (features.length)
    questions.push({
      key: "features",
      label: "Which of these do you need?",
      multiple: true,
      options: features.map((feature) => ({
        value: feature,
        label: planFeatureLabels[feature],
      })),
    });
  return questions;
}

export type PlanQuizAnswers = {
  seats?: number;
  projects?: number;
  features?: readonly string[];
};

export type PlanQuizResult = {
  plan: Plan;
  /** Whether the plan covers every answer; false is "the biggest we have". */
  fits: boolean;
  /** Why it fits, in its pricing card's words. */
  reasons: string[];
};

const covers = (limit: number | null, need: number | undefined) =>
  need === undefined || limit === null || limit >= need;

/** The plan for some answers. Unanswered questions ask nothing of it. */
export function recommendPlan(
  answers: PlanQuizAnswers,
  list: readonly Plan[] = planList(),
): PlanQuizResult | null {
  const wanted = (answers.features ?? []).filter((value): value is Feature =>
    (featureIds as readonly string[]).includes(value),
  );
  const fitting = list.find(
    (plan) =>
      covers(plan.entitlements.seats, answers.seats) &&
      covers(plan.entitlements.projects, answers.projects) &&
      wanted.every((feature) =>
        (plan.entitlements.features as readonly Feature[]).includes(feature),
      ),
  );
  const plan = fitting ?? list.at(-1);
  if (!plan) return null;
  const lines = planLines(plan);
  const reasons = [
    ...(answers.seats === undefined ? [] : [lines.seats]),
    ...(answers.projects === undefined ? [] : [lines.projects]),
    ...wanted.map((feature) => planFeatureLabels[feature]),
    ...(lines.trial ? [lines.trial] : []),
  ];
  return { plan, fits: Boolean(fitting), reasons };
}

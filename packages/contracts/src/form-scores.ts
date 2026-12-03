/*
 * Scores (PRD 95): the number a question's answers add up to, shown in a
 * form's results and in the results of the overlay it was sent from. A
 * 0–10 rating makes an NPS, faces or 1–5 a CSAT, thumbs a share of thumbs
 * up, "how disappointed would you be" a product–market fit score, and any
 * other choice each option's share. A question's `score` picks another
 * that suits it, or "off" for none. The text questions shown because of
 * the answer ("What would make it a 10?") come with it, grouped by answer.
 * "How did you hear about us?" (a choice keyed `heard_from`) also sets what
 * they said beside the source Analytics tracked for the visit (part B).
 */
import { z } from "zod";
import {
  type FormDefinition,
  type FormField,
  type FormScoreType,
  formFields,
  formFieldTypeInfo,
  formOtherLabel,
  isOtherAnswer,
  otherAnswerText,
  ratingChoices,
  ratingPointLabel,
  ratingRange,
  ratingStyle,
} from "./forms.js";
import { type OverlaySource, overlaySources } from "./overlay-rules.js";

/** The "how disappointed would you be" answer that counts for PMF. */
const veryDisappointed = /very[\s_-]*disappoint/i;
const notDisappointed = /not[\s_-]*disappoint/i;
const optionText = (option: { label: string; value: string }) =>
  `${option.label} ${option.value}`;

/** Whether a choice question is the product–market fit question. */
function looksLikePmf(field: FormField) {
  const options = field.options ?? [];
  return (
    options.length >= 2 &&
    options.some((option) => veryDisappointed.test(optionText(option))) &&
    options.some((option) => notDisappointed.test(optionText(option)))
  );
}

/** The scores a question could show, the first being what it shows unset. */
export function formScoreOptions(field: FormField): FormScoreType[] {
  if (field.type === "rating") {
    const style = ratingStyle(field);
    const { min, max } = ratingRange(field);
    if (style === "thumbs") return ["thumbs", "choices"];
    if (min === 0 && max === 10) return ["nps", "choices"];
    if (min === 1 && max === 5) return ["csat", "choices"];
    return ["choices"];
  }
  if (field.type === "radio")
    return looksLikePmf(field) ? ["pmf", "choices"] : ["choices", "pmf"];
  if (field.type === "checkboxes" || field.type === "select")
    return ["choices"];
  return [];
}

/** The score a question shows: its own when it suits, else the one found. */
export function formFieldScore(field: FormField): FormScoreType | null {
  if (field.score === "off") return null;
  const options = formScoreOptions(field);
  if (field.score && options.includes(field.score)) return field.score;
  return options[0] ?? null;
}

/* Results ----------------------------------------------------------- */

const quote = z.object({ text: z.string(), at: z.string() });
const followUps = z.array(
  z.object({
    field: z.string(),
    label: z.string(),
    groups: z.array(
      z.object({
        key: z.string(),
        label: z.string(),
        count: z.number().int(),
        answers: z.array(quote),
      }),
    ),
  }),
);
const base = {
  field: z.string(),
  label: z.string(),
  // Answers to this question in the window.
  answers: z.number().int(),
  // Ratings outside the question's scale now (sent before its style or
  // range changed), left out of the score.
  outside: z.number().int(),
  followUps,
};
const count = z.object({
  value: z.string(),
  label: z.string(),
  count: z.number().int(),
});

/**
 * What they said beside what we tracked (PRD 95, part B): for each answer,
 * the sources Analytics saw for those visits (the landing's referrer and
 * UTM tags), most first. An answer that came direct had no source to see.
 */
export const formTrackedSchema = z.object({
  rows: z.array(
    count.extend({
      sources: z.array(
        z.object({ source: z.enum(overlaySources), count: z.number().int() }),
      ),
    }),
  ),
  // Answers whose visit came with no referrer or tags.
  direct: z.number().int(),
  // Answers with no visit kept to compare: a form that keeps only its
  // answers stores none.
  untracked: z.number().int(),
});
export type FormTracked = z.infer<typeof formTrackedSchema>;

export const formScoreSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("nps"),
    ...base,
    // −100 to 100, null with no answers.
    score: z.number().nullable(),
    promoters: z.number().int(),
    passives: z.number().int(),
    detractors: z.number().int(),
    weeks: z.array(
      z.object({
        week: z.string(),
        answers: z.number().int(),
        score: z.number().nullable(),
      }),
    ),
  }),
  z.object({
    type: z.literal("csat"),
    ...base,
    // The share who chose 4 or 5, from 0 to 1; null with no answers.
    score: z.number().nullable(),
    satisfied: z.number().int(),
    average: z.number().nullable(),
    counts: z.array(count),
  }),
  z.object({
    type: z.literal("pmf"),
    ...base,
    // The share who'd be very disappointed, from 0 to 1.
    score: z.number().nullable(),
    very: z.number().int(),
    // The option that counts as "very disappointed".
    veryValue: z.string().nullable(),
    benchmark: z.number(),
    counts: z.array(count),
  }),
  z.object({
    type: z.literal("thumbs"),
    ...base,
    // The share of thumbs up, from 0 to 1.
    score: z.number().nullable(),
    up: z.number().int(),
    down: z.number().int(),
    pages: z.array(
      z.object({
        page: z.string(),
        up: z.number().int(),
        down: z.number().int(),
      }),
    ),
  }),
  z.object({
    type: z.literal("choices"),
    ...base,
    // Whether one answer can pick several: the shares then add up to more.
    multiple: z.boolean(),
    counts: z.array(count),
    tracked: formTrackedSchema.optional(),
    other: z
      .object({
        label: z.string(),
        count: z.number().int(),
        answers: z.array(quote),
      })
      .nullable(),
  }),
]);
export type FormScore = z.infer<typeof formScoreSchema>;

export const formScoresSchema = z.object({
  days: z.number().int(),
  // Answers counted: every one not filed as spam, from the overlay when
  // asked for one, the newest `formScoreLimit` at most.
  submissions: z.number().int(),
  // Every such answer in the window: more than `submissions` when capped.
  total: z.number().int(),
  scores: z.array(formScoreSchema),
});
export type FormScores = z.infer<typeof formScoresSchema>;

/** The PMF line: 40% or more "very disappointed" (Sean Ellis's rule of thumb). */
export const pmfBenchmark = 0.4;

/** The most answers scores read, newest first. */
export const formScoreLimit = 5000;

/** How many quotes each group keeps, newest first. */
export const formScoreQuotes = 20;

/** One answer as the scores read it. */
export type ScoredSubmission = {
  answers: Record<string, unknown>;
  createdAt: string | Date;
  /** The page it was sent from, for thumbs by page. */
  page: string | null;
  /**
   * The source tracked for its visit, for "How did you hear about us?";
   * null when no visit was kept to read.
   */
  tracked?: OverlaySource | null;
};

/** Whether a question is "How did you hear about us?": a choice keyed `heard_from`. */
export const formAsksWhereFrom = (field: FormField) =>
  field.key === "heard_from" && !!formFieldTypeInfo[field.type].choices;

/**
 * NPS from the counts: % promoters minus % detractors, rounded half away
 * from zero, so -12.5 is -13 as 12.5 is 13.
 */
export function npsOf(promoters: number, passives: number, detractors: number) {
  const total = promoters + passives + detractors;
  if (!total) return null;
  const nps = ((promoters - detractors) / total) * 100;
  return Math.sign(nps) * Math.round(Math.abs(nps)) || 0;
}

/** Which NPS group a 0–10 answer is in. */
export const npsGroup = (value: number) =>
  value >= 9 ? "promoters" : value >= 7 ? "passives" : "detractors";
const npsGroupLabels = {
  promoters: "Promoters (9–10)",
  passives: "Passives (7–8)",
  detractors: "Detractors (0–6)",
} as const;
const csatGroup = (value: number) =>
  value >= 4 ? "satisfied" : value === 3 ? "neutral" : "unsatisfied";
const csatGroupLabels = {
  satisfied: "Satisfied (4–5)",
  neutral: "Neutral (3)",
  unsatisfied: "Unsatisfied (1–2)",
} as const;

/** Monday of the UTC week a moment is in, as YYYY-MM-DD. */
export function weekOf(at: Date) {
  const day = new Date(
    Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()),
  );
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** Every week's Monday from `since` to `until`, oldest first. */
function weeksBetween(since: Date, until: Date) {
  const weeks: string[] = [];
  const at = new Date(`${weekOf(since)}T00:00:00Z`);
  const end = weekOf(until);
  while (weeks.length < 60) {
    const week = at.toISOString().slice(0, 10);
    weeks.push(week);
    if (week >= end) break;
    at.setUTCDate(at.getUTCDate() + 7);
  }
  return weeks;
}

const numberOf = (value: unknown) => {
  const number = typeof value === "number" ? value : Number(value);
  return typeof value !== "boolean" &&
    value !== "" &&
    value !== null &&
    value !== undefined &&
    Number.isFinite(number)
    ? number
    : null;
};
/** A rating answer that's a point on the field's scale now, else null. */
const ratingOf = (field: FormField, value: unknown) => {
  const number = numberOf(value);
  const { min, max } = ratingRange(field);
  return number !== null &&
    Number.isInteger(number) &&
    number >= min &&
    number <= max
    ? number
    : null;
};
const textOf = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";
const iso = (at: string | Date) => new Date(at).toISOString();

/**
 * The text questions asked because of a scored one: shown by a rule on it
 * or, with none, the text question straight after it.
 */
export function formFollowUps(definition: FormDefinition, field: FormField) {
  const all = formFields(definition);
  const text = (item: FormField) =>
    item.type === "text" || item.type === "textarea";
  const ruled = all.filter(
    (item) =>
      text(item) &&
      (item.showIf?.conditions.some(
        (condition) => condition.field === field.id,
      ) ||
        // A step shown by a rule on it counts for its questions.
        definition.steps.some(
          (step) =>
            step.fields.some((each) => each.id === item.id) &&
            step.showIf?.conditions.some(
              (condition) => condition.field === field.id,
            ),
        )),
  );
  if (ruled.length) return ruled;
  const next = all[all.findIndex((item) => item.id === field.id) + 1];
  return next && text(next) && !next.showIf ? [next] : [];
}

/** Each answer's group for the follow-ups: its NPS group, option and so on. */
function groupOf(
  type: FormScoreType,
  field: FormField,
  value: unknown,
): { key: string; label: string } | null {
  const number = ratingOf(field, value);
  if (type === "nps")
    return number === null
      ? null
      : { key: npsGroup(number), label: npsGroupLabels[npsGroup(number)] };
  if (type === "csat")
    return number === null
      ? null
      : { key: csatGroup(number), label: csatGroupLabels[csatGroup(number)] };
  if (field.type === "rating")
    return number === null
      ? null
      : { key: String(number), label: ratingPointLabel(field, number) };
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first !== "string" || !first) return null;
  if (field.other && isOtherAnswer(first))
    return { key: "other", label: formOtherLabel(field) };
  const option = field.options?.find((item) => item.value === first);
  return { key: first, label: option?.label || first };
}

/** The order follow-up groups show in. */
function groupOrder(type: FormScoreType, field: FormField) {
  if (type === "nps") return Object.keys(npsGroupLabels);
  if (type === "csat") return Object.keys(csatGroupLabels);
  if (field.type === "rating") {
    const { min, max } = ratingRange(field);
    return Array.from({ length: max - min + 1 }, (_, at) => String(max - at));
  }
  return [...(field.options ?? []).map((option) => option.value), "other"];
}

/** Every option of a choice or rating question, with its label. */
function choicesOf(field: FormField) {
  if (field.type === "rating") return ratingChoices(field);
  return (field.options ?? []).map((option) => ({
    value: option.value,
    label: option.label || option.value,
  }));
}

/** Each answer to a choice question beside the sources tracked for it. */
function trackedOf(
  field: FormField,
  answered: ScoredSubmission[],
): FormTracked {
  const bySource = new Map<string, Map<OverlaySource, number>>();
  let direct = 0;
  let untracked = 0;
  for (const row of answered) {
    if (!row.tracked) {
      untracked += 1;
      continue;
    }
    if (row.tracked === "direct") direct += 1;
    const value = row.answers[field.key];
    for (const item of Array.isArray(value) ? value : [value]) {
      const key = field.other && isOtherAnswer(item) ? "other" : String(item);
      const sources = bySource.get(key) ?? new Map<OverlaySource, number>();
      sources.set(row.tracked, (sources.get(row.tracked) ?? 0) + 1);
      bySource.set(key, sources);
    }
  }
  const choices = [
    ...choicesOf(field),
    ...(field.other ? [{ value: "other", label: formOtherLabel(field) }] : []),
  ];
  return {
    rows: choices.map((choice) => {
      const sources = [
        ...(bySource.get(choice.value) ?? new Map<OverlaySource, number>()),
      ]
        .map(([source, count]) => ({ source, count }))
        .sort(
          (a, b) =>
            b.count - a.count ||
            overlaySources.indexOf(a.source) - overlaySources.indexOf(b.source),
        );
      return {
        ...choice,
        count: sources.reduce((sum, entry) => sum + entry.count, 0),
        sources,
      };
    }),
    direct,
    untracked,
  };
}

/**
 * Every scored question's score from these answers, newest first or not.
 * `since` and `now` bound the NPS weeks.
 */
export function computeFormScores(
  definition: FormDefinition,
  submissions: ScoredSubmission[],
  { since, now = new Date() }: { since: Date; now?: Date },
): FormScore[] {
  const newest = [...submissions].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const scores: FormScore[] = [];
  for (const field of formFields(definition)) {
    const type = formFieldScore(field);
    if (!type) continue;
    const rating = field.type === "rating";
    let outside = 0;
    const answered = newest.filter((row) => {
      const value = row.answers[field.key];
      if (Array.isArray(value)) return value.length > 0;
      if (!rating) return textOf(value) !== "";
      if (ratingOf(field, value) !== null) return true;
      if (numberOf(value) !== null) outside += 1;
      return false;
    });
    const base = {
      field: field.key,
      label: field.label || field.key,
      answers: answered.length,
      outside,
      followUps: formFollowUps(definition, field).map((follow) => {
        const groups = new Map<
          string,
          {
            key: string;
            label: string;
            count: number;
            answers: { text: string; at: string }[];
          }
        >();
        for (const row of answered) {
          const text = textOf(row.answers[follow.key]);
          if (!text) continue;
          const group = groupOf(type, field, row.answers[field.key]);
          if (!group) continue;
          const entry = groups.get(group.key) ?? {
            ...group,
            count: 0,
            answers: [],
          };
          entry.count += 1;
          if (entry.answers.length < formScoreQuotes)
            entry.answers.push({ text, at: iso(row.createdAt) });
          groups.set(group.key, entry);
        }
        const order = groupOrder(type, field);
        return {
          field: follow.key,
          label: follow.label || follow.key,
          groups: [...groups.values()].sort(
            (a, b) =>
              (order.indexOf(a.key) + 1 || 999) -
              (order.indexOf(b.key) + 1 || 999),
          ),
        };
      }),
    };
    const numbers = answered
      .map((row) => ratingOf(field, row.answers[field.key]))
      .filter((value): value is number => value !== null);
    const tally = () => {
      const counts = new Map<string, number>();
      for (const row of answered) {
        const value = row.answers[field.key];
        const items = Array.isArray(value) ? value : [value];
        for (const item of items) {
          const key =
            field.other && isOtherAnswer(item)
              ? "other"
              : rating
                ? String(ratingOf(field, item))
                : String(item);
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
      return counts;
    };
    // Each option with how many picked it, in the field's order.
    const split = (counts: Map<string, number>) =>
      choicesOf(field).map((choice) => ({
        ...choice,
        count: counts.get(choice.value) ?? 0,
      }));
    if (type === "nps") {
      const group = (rows: ScoredSubmission[]) => {
        const counts = { promoters: 0, passives: 0, detractors: 0 };
        for (const row of rows) {
          const value = ratingOf(field, row.answers[field.key]);
          if (value !== null) counts[npsGroup(value)] += 1;
        }
        return counts;
      };
      const all = group(answered);
      const byWeek = new Map<string, ScoredSubmission[]>();
      for (const row of answered) {
        const week = weekOf(new Date(row.createdAt));
        const rows = byWeek.get(week);
        if (rows) rows.push(row);
        else byWeek.set(week, [row]);
      }
      scores.push({
        type,
        ...base,
        score: npsOf(all.promoters, all.passives, all.detractors),
        ...all,
        weeks: weeksBetween(since, now).map((week) => {
          const rows = byWeek.get(week) ?? [];
          const counts = group(rows);
          return {
            week,
            answers: rows.length,
            score: npsOf(counts.promoters, counts.passives, counts.detractors),
          };
        }),
      });
    } else if (type === "csat") {
      const counts = tally();
      const satisfied = numbers.filter((value) => value >= 4).length;
      scores.push({
        type,
        ...base,
        score: numbers.length ? satisfied / numbers.length : null,
        satisfied,
        average: numbers.length
          ? Math.round(
              (numbers.reduce((sum, value) => sum + value, 0) /
                numbers.length) *
                10,
            ) / 10
          : null,
        counts: split(counts),
      });
    } else if (type === "pmf") {
      const counts = tally();
      const options = field.options ?? [];
      // "Very disappointed" by its words, else the first option.
      const very =
        options.find((option) => veryDisappointed.test(optionText(option))) ??
        options[0];
      const veryCount = very ? (counts.get(very.value) ?? 0) : 0;
      scores.push({
        type,
        ...base,
        score: answered.length ? veryCount / answered.length : null,
        very: veryCount,
        veryValue: very?.value ?? null,
        benchmark: pmfBenchmark,
        counts: split(counts),
      });
    } else if (type === "thumbs") {
      const up = numbers.filter((value) => value >= 1).length;
      const down = numbers.length - up;
      const pages = new Map<
        string,
        { page: string; up: number; down: number }
      >();
      for (const row of answered) {
        const value = ratingOf(field, row.answers[field.key]);
        if (value === null || !row.page) continue;
        const entry = pages.get(row.page) ?? { page: row.page, up: 0, down: 0 };
        if (value >= 1) entry.up += 1;
        else entry.down += 1;
        pages.set(row.page, entry);
      }
      scores.push({
        type,
        ...base,
        score: numbers.length ? up / numbers.length : null,
        up,
        down,
        pages: [...pages.values()]
          .sort(
            (a, b) =>
              b.up + b.down - (a.up + a.down) ||
              b.down - a.down ||
              a.page.localeCompare(b.page),
          )
          .slice(0, 25),
      });
    } else {
      const counts = tally();
      const others = answered.flatMap((row) => {
        const value = row.answers[field.key];
        const items = Array.isArray(value) ? value : [value];
        const said = items.find((item) => isOtherAnswer(item));
        const text = said ? otherAnswerText(said) : "";
        return text ? [{ text, at: iso(row.createdAt) }] : [];
      });
      scores.push({
        type: "choices",
        ...base,
        multiple: field.type === "checkboxes",
        counts: split(counts),
        ...(formAsksWhereFrom(field)
          ? { tracked: trackedOf(field, answered) }
          : {}),
        other: field.other
          ? {
              label: formOtherLabel(field),
              count: counts.get("other") ?? 0,
              answers: others.slice(0, formScoreQuotes),
            }
          : null,
      });
    }
  }
  return scores;
}

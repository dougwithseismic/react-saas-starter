/*
 * The Social proof block (PRD 95, part B): a line like "Join 1,200+ people
 * already using it" with a real count in it, never a made-up one. The
 * server counts verified sign-ups or paying customers, leaves out the demo's
 * sample people, and says nothing below a floor, so a new site never shows
 * "Join 3 people". What it does say is rounded down to two figures and read
 * as "at least": 1,234 shows as "1,200+".
 */
import { z } from "zod";

export const socialProofBlockName = "SocialProof";

export const socialProofMetrics = ["signups", "customers"] as const;
export type SocialProofMetric = (typeof socialProofMetrics)[number];
export const socialProofMetricLabels: Record<SocialProofMetric, string> = {
  signups: "People who signed up",
  customers: "Paying customers",
};

/**
 * Below these the API returns no number: a handful is no proof, and it
 * isn't anyone's business. A block can ask for more (`minimum`), not less.
 */
export const socialProofFloors: Record<SocialProofMetric, number> = {
  signups: 100,
  customers: 10,
};

/**
 * GET /api/site/proof: each count rounded down (`socialProofRound`), or
 * null below its floor.
 */
export const socialProofSchema = z.object({
  signups: z.number().int().nonnegative().nullable(),
  customers: z.number().int().nonnegative().nullable(),
});
export type SocialProofCounts = z.infer<typeof socialProofSchema>;

/** What the new-overlay gallery's cards show in place of the site's counts. */
export const socialProofSample: SocialProofCounts = {
  signups: 1_200,
  customers: 40,
};

/** Where the count goes in the block's line. */
export const socialProofToken = "{count}";

export type SocialProofProps = {
  metric: SocialProofMetric;
  /** The line, with {count} where the number goes. */
  text: string;
  /** Shows only from this count; never below the metric's floor (0 is the floor). */
  minimum: number;
  align: "left" | "center";
};

export const socialProofDefaults: SocialProofProps = {
  metric: "signups",
  text: "Join {count} people already using it.",
  minimum: 0,
  align: "left",
};

/**
 * Rounded down to two significant figures, so the number shown is always
 * true as "at least": 87 stays 87, 1,234 is 1,200, 56,789 is 56,000.
 */
export function socialProofRound(count: number) {
  const whole = Math.max(0, Math.floor(count));
  if (whole < 100) return whole;
  const step = 10 ** (String(whole).length - 2);
  return Math.floor(whole / step) * step;
}

/** What the server says for a count: rounded, or null below the floor. */
export function socialProofShown(metric: SocialProofMetric, count: number) {
  return count >= socialProofFloors[metric] ? socialProofRound(count) : null;
}

/** "1,200+": the shown count, read as at least. */
export const socialProofFigure = (count: number) =>
  `${new Intl.NumberFormat("en-GB").format(count)}+`;

/** The count a block needs before it shows: its own, or the floor if higher. */
export function socialProofNeeds(
  props: Pick<SocialProofProps, "metric" | "minimum">,
) {
  // An agent's import may give the number as text.
  const minimum = Number(props.minimum);
  return Math.max(
    socialProofFloors[props.metric] ?? 0,
    Number.isFinite(minimum) ? Math.floor(minimum) : 0,
  );
}

/**
 * The block's line with its count, or null when there's no count yet or
 * it's below what the block needs. A line without {count} is shown as
 * written once the count is there.
 */
export function socialProofLine(
  props: Pick<SocialProofProps, "metric" | "minimum" | "text">,
  counts: SocialProofCounts | null | undefined,
): string | null {
  const count = counts?.[props.metric] ?? null;
  if (count === null || count < socialProofNeeds(props)) return null;
  const text = props.text.trim();
  if (!text) return null;
  return text.replaceAll(socialProofToken, socialProofFigure(count));
}

/** The Social proof blocks' props in a page's or overlay's content. */
function socialProofBlocks(content: unknown): Partial<SocialProofProps>[] {
  if (!content || typeof content !== "object") return [];
  return Object.values(content as Record<string, unknown>).flatMap((node) => {
    const value = node as {
      type?: { resolvedName?: string };
      props?: Partial<SocialProofProps>;
    } | null;
    return value?.type?.resolvedName === socialProofBlockName
      ? [value.props ?? {}]
      : [];
  });
}

export const hasSocialProof = (content: unknown) =>
  socialProofBlocks(content).length > 0;

/**
 * Whether every Social proof block in an overlay's content has its line:
 * the page leaves out one that would show an empty corner.
 */
export const socialProofReady = (
  content: unknown,
  counts: SocialProofCounts | null | undefined,
) =>
  socialProofBlocks(content).every(
    (props) =>
      socialProofLine({ ...socialProofDefaults, ...props }, counts) !== null,
  );

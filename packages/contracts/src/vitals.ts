import { z } from "zod";
import { appPaths } from "./seo.js";

/*
 * Real-user speed (PRD 69): Core Web Vitals from a sample of the visitors to
 * site pages, kept first-party and summarised as the 75th percentile, the way
 * Google's Core Web Vitals report does.
 */

export const vitalMetrics = ["LCP", "CLS", "INP", "TTFB"] as const;
export type VitalMetric = (typeof vitalMetrics)[number];

/**
 * Google's bands: Good at or under `good`, Poor over `poor`, Needs work in
 * between. Milliseconds, except CLS, which has no unit. `max` bounds what
 * ingest accepts; anything larger is a broken measurement.
 */
export const vitalThresholds = {
  LCP: { good: 2500, poor: 4000, max: 120_000 },
  CLS: { good: 0.1, poor: 0.25, max: 50 },
  INP: { good: 200, poor: 500, max: 120_000 },
  TTFB: { good: 800, poor: 1800, max: 120_000 },
} as const satisfies Record<
  VitalMetric,
  { good: number; poor: number; max: number }
>;

export const vitalLabels: Record<VitalMetric, { name: string; what: string }> =
  {
    LCP: {
      name: "Largest Contentful Paint",
      what: "How long until the page's main content is on screen",
    },
    CLS: {
      name: "Cumulative Layout Shift",
      what: "How much the page jumps around while it loads",
    },
    INP: {
      name: "Interaction to Next Paint",
      what: "How quickly the page answers a tap, click or key",
    },
    TTFB: {
      name: "Time to First Byte",
      what: "How long the server takes to start answering",
    },
  };

export type VitalBand = "good" | "needs-work" | "poor";

/** The band a value falls in: Good at or under the line, Poor over the other. */
export function vitalBand(metric: VitalMetric, value: number): VitalBand {
  const { good, poor } = vitalThresholds[metric];
  if (value <= good) return "good";
  return value > poor ? "poor" : "needs-work";
}

export const vitalsLimits = {
  /** The share of page loads that report. */
  sampleRate: 0.25,
  /** Days samples are kept; an experiment's line reads all of them. */
  retentionDays: 90,
  /** Samples a figure needs before it's trusted (alerts, experiment lines). */
  minSamples: 50,
  path: 300,
  /** Experiment ids one page load may name. */
  experiments: 10,
  /** A variant is slower when its p75 LCP is this much worse than control's… */
  slowerShare: 0.1,
  /** …and at least this many milliseconds worse. */
  slowerMs: 200,
  /** Pages the summary lists, most sampled first. */
  pages: 100,
} as const;

export const vitalsDevices = ["mobile", "desktop"] as const;
export type VitalsDevice = (typeof vitalsDevices)[number];

/** A path the server renders as a site page: not one of the app's screens. */
export function isSitePath(path: string) {
  const first = path.split("/")[1] ?? "";
  return !(appPaths as readonly string[]).includes(first);
}

const metricSampleSchema = z
  .object({ name: z.enum(vitalMetrics), value: z.number().min(0) })
  .refine((sample) => sample.value <= vitalThresholds[sample.name].max, {
    message: "Out of range",
  });

/**
 * What a browser sends once per sampled page load. The path and the numbers
 * are all the server takes from it: each variant comes from the visitor's
 * stored assignment, the device from the user agent.
 */
export const vitalsIngestSchema = z
  .object({
    path: z.string().startsWith("/").max(vitalsLimits.path),
    experimentIds: z
      .array(z.string().min(1).max(100))
      .max(vitalsLimits.experiments)
      .default([]),
    metrics: z.array(metricSampleSchema).min(1).max(vitalMetrics.length),
  })
  .refine(
    (input) =>
      new Set(input.metrics.map((metric) => metric.name)).size ===
      input.metrics.length,
    { message: "Each metric once" },
  );
export type VitalsIngest = z.infer<typeof vitalsIngestSchema>;

export const speedWindows = [7, 28] as const;
export type SpeedWindow = (typeof speedWindows)[number];
export const speedWindowSchema = z.coerce
  .number()
  .refine((days) => (speedWindows as readonly number[]).includes(days))
  .transform((days) => days as SpeedWindow)
  .catch(28);

export const speedQuerySchema = z.object({
  days: z.string().optional(),
  device: z.enum(vitalsDevices).optional(),
});

/** A metric's 75th percentile and the samples behind it; null without any. */
export const vitalStatSchema = z.object({
  p75: z.number().nullable(),
  samples: z.number().int(),
});
export type VitalStat = z.infer<typeof vitalStatSchema>;
export const vitalStatsSchema = z.object({
  LCP: vitalStatSchema,
  CLS: vitalStatSchema,
  INP: vitalStatSchema,
  TTFB: vitalStatSchema,
});
export type VitalStats = z.infer<typeof vitalStatsSchema>;

export const speedVerdicts = [
  "control",
  "slower",
  "fine",
  "not-enough",
] as const;
export type SpeedVerdict = (typeof speedVerdicts)[number];

export const variantSpeedSchema = z.object({
  variantId: z.string(),
  key: z.string(),
  name: z.string(),
  lcp: vitalStatSchema,
  cls: vitalStatSchema,
  /** Against the control's LCP (`compareSpeed`); the control is "control". */
  verdict: z.enum(speedVerdicts),
});
export type VariantSpeed = z.infer<typeof variantSpeedSchema>;

export const experimentSpeedSchema = z.object({
  experimentId: z.string(),
  name: z.string(),
  variants: z.array(variantSpeedSchema),
});
export type ExperimentSpeed = z.infer<typeof experimentSpeedSchema>;

export const speedSummarySchema = z.object({
  days: z.number().int(),
  device: z.enum(vitalsDevices).nullable(),
  site: vitalStatsSchema,
  pages: z.array(z.object({ path: z.string(), metrics: vitalStatsSchema })),
  experiments: z.array(experimentSpeedSchema),
});
export type SpeedSummary = z.infer<typeof speedSummarySchema>;

/**
 * Whether a variant loads meaningfully slower than the control: p75 LCP at
 * least 10% and 200 ms worse, with 50 samples on each side. Fewer samples on
 * either side is "not-enough", never a guess.
 */
export function compareSpeed(
  control: VitalStat,
  variant: VitalStat,
): "slower" | "fine" | "not-enough" {
  if (
    control.p75 === null ||
    variant.p75 === null ||
    control.samples < vitalsLimits.minSamples ||
    variant.samples < vitalsLimits.minSamples
  )
    return "not-enough";
  const worse = variant.p75 - control.p75;
  return worse >= vitalsLimits.slowerMs &&
    worse >= control.p75 * vitalsLimits.slowerShare
    ? "slower"
    : "fine";
}

/** "2.4 s", "180 ms", "0.08": a metric's value as people read it. */
export function formatVital(metric: VitalMetric, value: number | null) {
  if (value === null) return "—";
  if (metric === "CLS") return value.toFixed(2);
  return value >= 1000
    ? `${(value / 1000).toFixed(1)} s`
    : `${Math.round(value)} ms`;
}

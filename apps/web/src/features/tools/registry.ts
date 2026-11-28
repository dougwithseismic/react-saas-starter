/*
 * Every free tool at /tools/<slug>. A tool is code: its inputs are a zod
 * schema the route reads from and writes to the URL's search params, its
 * result is a pure compute of those inputs, and nothing is stored, so a link
 * is the result. Addresses, titles and descriptions come from
 * `@repo/contracts` (the server lists them for crawlers); the headline,
 * sentence and next step are data here. The inputs and the detail under the
 * headline are a view the route loads before it renders (`loadView`), so a
 * tool's UI downloads only when someone opens it and the server render has it.
 */
import { toolPage, toolPagePath } from "@repo/contracts";
import type { ComponentType } from "react";
import type { z } from "zod";
import {
  computeRevenue,
  formatMoney,
  formatMoneyShort,
  type RevenueInput,
  type RevenueResult,
  revenueSearch,
  revenueSummary,
} from "./revenue";
import {
  computeSampleSize,
  durationLabel,
  formatCount,
  type SampleSizeInput,
  type SampleSizeResult,
  sampleSizeSearch,
  sampleSizeSummary,
} from "./sample-size";

type Link = { label: string; href: string };

/** What to do with the result: specific to it, never a generic "sign up". */
export type NextStep = {
  title: string;
  text: string;
  primary: Link;
  secondary: Link;
};

/** What a tool's view gets: the parsed inputs, the result and a setter. */
export type ToolViewProps<Input, Result> = {
  input: Input;
  result: Result;
  /** Writes inputs to the URL, replacing the history entry. */
  set: (patch: Partial<Input>) => void;
};

/** A tool's UI: the inputs, and what sits under the headline. */
export type ToolView<Input, Result> = {
  Inputs: ComponentType<ToolViewProps<Input, Result>>;
  Details: ComponentType<ToolViewProps<Input, Result>>;
};

type Definition<Input extends Record<string, number>, Result> = {
  slug: string;
  /** The page's h1 and title. */
  title: string;
  /** Short name for cards, breadcrumbs and the phone result bar. */
  name: string;
  /** The meta description and the line under the h1. */
  description: string;
  /** The question the tool answers, on its card in the index. */
  question: string;
  search: z.ZodType<Input>;
  compute: (input: Input) => Result;
  /** The biggest number on the page and what it measures. */
  headline: (input: Input, result: Result) => { value: string; label: string };
  /** The result in one sentence, shown under the headline and sent as booking notes. */
  summary: (input: Input, result: Result) => string;
  next: (input: Input, result: Result) => NextStep;
  view: () => Promise<ToolView<Input, Result>>;
};

// biome-ignore lint/suspicious/noExplicitAny: the registry holds tools of different shapes
export type Tool = Definition<any, any>;

const define = <Input extends Record<string, number>, Result>(
  tool: Definition<Input, Result>,
): Tool => tool;

const signUp = "/sign-up";

const sampleSize = define<SampleSizeInput, SampleSizeResult | null>({
  ...toolPage("ab-test-sample-size"),
  name: "A/B test duration",
  question: "How long until your A/B test can call a winner?",
  search: sampleSizeSearch,
  compute: computeSampleSize,
  headline: (input, result) =>
    result
      ? {
          value: durationLabel(result.days),
          label: `to find a ${input.lift}% lift`,
        }
      : { value: "Not possible", label: "with this rate and lift" },
  summary: sampleSizeSummary,
  next: (input, result) => {
    if (!result || result.pace === "too-long" || result.pace === "long")
      return {
        title: result
          ? `${durationLabel(result.days)} is a long time to wait. Let the test learn as it goes.`
          : "Aim for a lift the rate has room for.",
        text: result?.liftInFourWeeks
          ? `In four weeks your traffic can find lifts of ${result.liftInFourWeeks}% or more, so test a bolder change. Or run a multi-armed bandit on the starter's experiments: it sends more visitors to the better version while it learns.`
          : "At this traffic a fixed split won't settle soon. The starter's experiments can run a multi-armed bandit, which sends more visitors to the better version while it learns.",
        primary: { label: "Run it as a bandit", href: signUp },
        secondary: { label: "See pricing", href: "/pricing" },
      };
    return {
      title: `Your test needs ${durationLabel(result.days)}. Run it on the starter's experiments.`,
      text: `Split ${formatCount(input.daily)} visitors a day across ${input.variants} versions of a page, count any event as the goal, and read the result as it comes in. No extra tool or script.`,
      primary: { label: "Start your first test", href: signUp },
      secondary: { label: "See pricing", href: "/pricing" },
    };
  },
  view: () => import("./sample-size-view").then((module) => module.view),
});

const revenue = define<RevenueInput, RevenueResult>({
  ...toolPage("saas-revenue-calculator"),
  name: "SaaS revenue",
  question: "What will your MRR be in a year?",
  search: revenueSearch,
  compute: computeRevenue,
  headline: (_, result) => ({
    value: formatMoneyShort(result.mrr),
    label: "MRR after 12 months",
  }),
  summary: revenueSummary,
  next: (input, result) => {
    const best = result.levers[0];
    if (!best || result.mrr === 0)
      return {
        title:
          "No customers yet means no MRR. Start with the page they land on.",
        text: "Put a price on the page and a way to pay. The starter has Stripe plans, checkout and the customer portal wired in.",
        primary: { label: "Start free", href: signUp },
        secondary: { label: "See billing", href: "/features/billing" },
      };
    const gain = formatMoney(best.gain);
    if (best.lever === "churn")
      return {
        title: `Churn is your biggest lever: ${input.churn}% to ${best.to}% adds ${gain} MRR by month 12.`,
        text: "Keep the customers you win: let them change plans and fix a failed card in the Stripe portal, and see who's leaving in the admin panel.",
        primary: { label: "Start free", href: signUp },
        secondary: { label: "See billing", href: "/features/billing" },
      };
    if (best.lever === "price")
      return {
        title: `Price is your biggest lever: ${formatMoney(input.price)} to ${formatMoney(best.to)} adds ${gain} MRR by month 12.`,
        text: "Find out what customers will pay before you change it for everyone: test a higher price on half your pricing page's visitors with the starter's experiments.",
        primary: { label: "Test your price", href: signUp },
        secondary: { label: "See pricing", href: "/pricing" },
      };
    return {
      title: `Conversion is your biggest lever: ${input.conversion}% to ${best.to}% adds ${gain} MRR by month 12.`,
      text: "Test the headline and the call to action on the page visitors land on. The starter runs split tests on any site page and counts sign-ups or payments as the goal.",
      primary: { label: "Start testing", href: signUp },
      secondary: { label: "See pricing", href: "/pricing" },
    };
  },
  view: () => import("./revenue-view").then((module) => module.view),
});

export const tools: Tool[] = [sampleSize, revenue];

export const toolBySlug = (slug: string) =>
  tools.find((tool) => tool.slug === slug);

export const toolPath = (tool: Tool) => toolPagePath(tool.slug);

type View = Awaited<ReturnType<Tool["view"]>>;
const views = new Map<string, View>();

/** Loads a tool's view; the route awaits it so the page renders in one go. */
export async function loadView(tool: Tool) {
  if (!views.has(tool.slug)) views.set(tool.slug, await tool.view());
}

/** A loaded tool's view (after its route's loader ran). */
export function viewOf(tool: Tool): View {
  const view = views.get(tool.slug);
  if (!view) throw new Error(`The view for ${tool.slug} isn't loaded`);
  return view;
}

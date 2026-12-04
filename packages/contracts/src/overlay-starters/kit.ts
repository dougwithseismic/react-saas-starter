/*
 * What the gallery's starters are made of (PRD 79 part C, PRD 88, PRD 95):
 * the shape of one, and the forms, layers and rules they share. Each goal's
 * starters are in their own module beside this one.
 */
import {
  type LatestChangeProps,
  latestChangeBlockName,
  latestChangeDefaults,
} from "../changelog.js";
import {
  type CountdownProps,
  countdownBlockName,
  countdownDefaults,
} from "../countdown.js";
import type { FormDestinationConfigInput } from "../form-destinations.js";
import {
  defaultFormSettings,
  type FormDefinition,
  type FormField,
  type FormOption,
  type FormRule,
  type FormRuleOp,
  type FormSettings,
} from "../forms.js";
import type {
  OverlayAudience,
  OverlayCondition,
  OverlayRuleItem,
} from "../overlay-rules.js";
import {
  type OverlayGoal,
  type OverlayKind,
  type OverlaySettings,
  overlayCloseHref,
} from "../overlays.js";
import {
  type PlanQuizProps,
  planQuizBlockName,
  planQuizDefaults,
} from "../plan-quiz.js";
import type { BlockSpec } from "../site-template/build.js";
import {
  button,
  section,
  stack,
  sx,
  text,
} from "../site-template/presets/kit.js";
import {
  type SocialProofProps,
  socialProofBlockName,
  socialProofDefaults,
} from "../social-proof.js";

/** Where a starter suits, for the gallery's filter. */
export const overlayFits = [
  "any",
  "pricing",
  "articles",
  "signup",
  "store",
] as const;
export type OverlayFit = (typeof overlayFits)[number];
export const overlayFitLabels: Record<OverlayFit, string> = {
  any: "Any page",
  pricing: "Pricing",
  articles: "Articles and docs",
  signup: "After sign-up",
  store: "Store pages",
};

export type Look = { background?: string; color?: string };

/** What a starter's layers are made with. */
export type StarterMake = {
  title: string;
  formId?: string;
  /** The site's time zone, for a Countdown. */
  zone: string;
};

export type Starter = {
  /** The new overlay's name, and the card's title. */
  name: string;
  /** The card's title when it isn't the name (the blanks). */
  label?: string;
  /** What it's for, in a line. */
  description: string;
  /** Null for the blanks, which every goal leaves out. */
  goal: OverlayGoal | null;
  kind: OverlayKind;
  /** Where it suits, for the gallery's filter. */
  fit: readonly OverlayFit[];
  /** On top of the kind's defaults. */
  settings?: (settings: OverlaySettings) => Partial<OverlaySettings>;
  look?: Look;
  /** The form it makes, for those that ask for something. */
  form?: () => FormDefinition;
  /**
   * Where its form's answers go (PRD 74), made with the form: what makes
   * its thank-you true, like the newsletter's confirmation email.
   */
  destinations?: FormDestinationConfigInput[];
  content: (make: StarterMake) => BlockSpec[];
};

export type Starters<Id extends string> = Record<Id, Starter>;

/* Forms ------------------------------------------------------------- */

/** One step of fields, numbered f1, f2 … so a rule can name an earlier one. */
export const form = (
  fields: Omit<FormField, "id">[],
  settings: Partial<FormSettings>,
): FormDefinition => ({
  steps: [
    {
      id: "s1",
      fields: fields.map((field, index) => ({ id: `f${index + 1}`, ...field })),
    },
  ],
  settings: { ...defaultFormSettings, ...settings },
});
export const email = (label = "Email", required = true) =>
  ({
    key: "email",
    type: "email",
    label,
    required,
    placeholder: "you@example.com",
  }) satisfies Omit<FormField, "id">;
/** Options from [value, label] pairs. */
export const options = (...pairs: [string, string][]): FormOption[] =>
  pairs.map(([value, label]) => ({ value, label }));
/** Shown when an earlier field's answer passes. */
export const when = (
  field: string,
  op: FormRuleOp,
  value?: string,
): FormRule => ({
  match: "all",
  conditions: [{ field, op, ...(value === undefined ? {} : { value }) }],
});

/** The consent box the newsletter step reads (a checkbox keyed `consent`). */
export const consent = (
  label = "Email me new posts. Unsubscribe any time.",
  required = true,
) =>
  ({
    key: "consent",
    type: "checkbox",
    label,
    required,
  }) satisfies Omit<FormField, "id">;
/** Ticking the consent box sends the newsletter's confirmation email. */
export const toNewsletter: FormDestinationConfigInput = {
  kind: "newsletter",
  field: "consent",
};
/**
 * Emails a download from Admin → Audience → Downloads. Which one is the
 * admin's to choose: the form can't go live until they do.
 */
export const toDownload: FormDestinationConfigInput = {
  kind: "download",
  slug: "",
};
/** What a newsletter form's thank-you says: the confirmation email is real. */
export const confirmThanks = {
  successTitle: "Check your inbox",
  successMessage: "Confirm your address and you're in.",
};
/** What a download form's thank-you says, true once its download is chosen. */
export const downloadThanks = {
  successTitle: "Check your inbox",
  successMessage:
    "The link is on its way. If it isn't there in a few minutes, look in spam.",
};

/* Rules ------------------------------------------------------------- */

export const signedIn: OverlayCondition = { type: "signedIn", not: false };
export const signedOut: OverlayCondition = { type: "signedIn", not: true };
export const returning: OverlayCondition = {
  type: "visitor",
  value: "returning",
  not: false,
};
export const visitsAtLeast = (min: number): OverlayCondition => ({
  type: "visits",
  min,
  not: false,
});
/**
 * The form a starter's rule names before it has one: the overlay's own,
 * made with it. `overlayStarterContent` names it (`withStarterForm`).
 */
export const overlayStarterOwnForm = "starter:own-form";

/**
 * A starter's rule with its own form named, once there is one. With no
 * form, those conditions go, and a group left empty goes with them.
 */
export function withStarterForm(
  audience: OverlayAudience,
  formId: string | null,
): OverlayAudience {
  const named = (condition: OverlayCondition): OverlayCondition[] =>
    condition.type !== "form" || condition.formId !== overlayStarterOwnForm
      ? [condition]
      : formId
        ? [{ ...condition, formId }]
        : [];
  return {
    ...audience,
    conditions: audience.conditions.flatMap((item): OverlayRuleItem[] => {
      if (item.type !== "group") return named(item);
      const conditions = item.conditions.flatMap(named);
      return conditions.length ? [{ ...item, conditions }] : [];
    }),
  };
}

/**
 * Until they've sent the overlay's own form (PRD 95, part B), or with
 * `days`, unless they did in the last that many days.
 */
export const unanswered = (days?: number): OverlayCondition => ({
  type: "form",
  not: true,
  formId: overlayStarterOwnForm,
  ...(days ? { when: "within", days } : {}),
});
/** Shows only on these pages and folders ("/blog/*"). */
export const onPages = (...include: string[]) => ({
  pages: { show: "only" as const, include, exclude: [] },
});
/** The site's articles and guides. Ones a site doesn't have are dropped. */
export const articlePages = ["/blog/*", "/guides/*", "/docs/*"];

/* Layers ------------------------------------------------------------ */

/** The Form block, plain, for a narrow place: it pads itself. */
export const formBlock = (
  formId: string | undefined,
  copy: { kicker?: string; title?: string; text?: string },
  layout: "plain" | "bar" = "plain",
  tone: "light" | "dark" = "light",
): BlockSpec => ({
  block: "Form",
  props: {
    ...(formId ? { formId } : {}),
    layout,
    tone,
    kicker: copy.kicker ?? "",
    title: copy.title ?? "",
    text: copy.text ?? "",
  },
});

export const heading = (value: string, preset: "h3" | "h4" | "h5" = "h4") =>
  text(value, { tag: "h2", preset });
export const body = (value: string, color = "var(--muted)") =>
  text(value, { preset: "body", style: sx({ color }) });
export const tag = (value: string, color = "var(--primary)") =>
  text(value, { preset: "tag", style: sx({ color }) });
export const line = (value: string) => text(value, { preset: "body" });
export const actions = (children: BlockSpec[], centred = false) =>
  stack(
    {
      name: "Buttons",
      style: sx({
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        ...(centred ? { justifyContent: "center" } : {}),
        gap: 16,
        paddingTop: 8,
      }),
    },
    children,
  );
export const noThanks = (label = "No thanks", color?: string) =>
  button(
    { label, href: overlayCloseHref },
    { variant: "link", ...(color ? { style: sx({ color }) } : {}) },
  );
/** Copy in a card, leaving room at the top right for the close button. */
export const card = (
  name: string,
  children: BlockSpec[],
  padding = 40,
  closes = true,
) =>
  section(
    {
      name,
      style: sx(
        {
          padding,
          paddingRight: closes ? 56 : padding,
          gap: 14,
          alignItems: "flex-start",
        },
        undefined,
        { padding: 24, paddingRight: closes ? 56 : 24 },
      ),
    },
    children,
  );
/**
 * Something above a plain Form block, like a countdown: the block pads
 * itself below it, so this pads only the top and sides.
 */
export const above = (name: string, children: BlockSpec[]) =>
  section(
    {
      name,
      style: sx(
        {
          paddingTop: 40,
          paddingLeft: 40,
          paddingRight: 56,
          paddingBottom: 0,
          alignItems: "flex-start",
        },
        undefined,
        { paddingTop: 24, paddingLeft: 24 },
      ),
    },
    children,
  );
/** Something below a plain Form block, like a close link: it pads itself above. */
export const below = (name: string, children: BlockSpec[]) =>
  section(
    {
      name,
      style: sx(
        {
          paddingTop: 0,
          paddingLeft: 40,
          paddingRight: 40,
          paddingBottom: 32,
          alignItems: "flex-start",
        },
        undefined,
        { paddingLeft: 24, paddingRight: 24, paddingBottom: 24 },
      ),
    },
    children,
  );
/** A line and a button across a banner. */
export const bar = (name: string, children: BlockSpec[]) =>
  section(
    {
      name,
      style: sx(
        {
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          paddingTop: 14,
          paddingBottom: 14,
          paddingLeft: 24,
          paddingRight: 64,
        },
        undefined,
        { gap: 10, paddingLeft: 16, justifyContent: "flex-start" },
      ),
    },
    children,
  );

/**
 * A Countdown on the site's clock with no time yet: only the admin knows
 * when their offer or event ends, so publishing asks until they pick it.
 */
export const countdown = (
  make: Pick<StarterMake, "zone">,
  props: Partial<CountdownProps> = {},
): BlockSpec => ({
  block: countdownBlockName,
  name: "Countdown",
  props: { ...countdownDefaults, zone: make.zone, ...props },
});

/* The growth blocks (PRD 95, part B). */
export const socialProof = (
  props: Partial<SocialProofProps> = {},
): BlockSpec => ({
  block: socialProofBlockName,
  name: "Social proof",
  props: { ...socialProofDefaults, ...props },
});
export const latestNews = (
  props: Partial<LatestChangeProps> = {},
): BlockSpec => ({
  block: latestChangeBlockName,
  name: "What's new",
  props: { ...latestChangeDefaults, ...props },
});
export const planQuiz = (props: Partial<PlanQuizProps> = {}): BlockSpec => ({
  block: planQuizBlockName,
  name: "Plan quiz",
  props: { ...planQuizDefaults, ...props },
});

/** The Video block (PRD 89), waiting for a link. */
export const video = (title: string): BlockSpec => ({
  block: "VideoEmbed",
  name: "Video",
  props: {
    url: "",
    ratio: "16 / 9",
    title,
    style: sx({ width: "100%", borderRadius: 12, overflow: "hidden" }),
  },
});

export const dark: Look = { background: "#111111", color: "#ffffff" };
/** The site's paper: an in-place box set apart from the page around it. */
export const paper: Look = { background: "var(--paper)" };
/** A notice: warm, and still readable. */
export const notice: Look = { background: "#fff4d6", color: "#1a1a1a" };

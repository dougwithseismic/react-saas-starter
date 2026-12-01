/*
 * What a new overlay starts with (PRD 79, part C; PRD 88): the gallery's
 * starters. Each is ordinary layers with written copy, edited like any
 * page, with the settings that suit it (what shows it, how often, how it
 * looks on phones) and, for those that ask for something, the form it
 * makes: a draft named after the overlay, published with it.
 */
import {
  defaultFormSettings,
  type FormDefinition,
  type FormField,
  type FormSettings,
} from "./forms.js";
import {
  defaultOverlaySettings,
  type OverlayGoal,
  type OverlayKind,
  type OverlaySettings,
  type OverlayStarter,
  overlayCloseHref,
  overlayKindLabels,
} from "./overlays.js";
import type { PageContent } from "./pages.js";
import { type BlockSpec, buildContent } from "./site-template/build.js";
import {
  button,
  section,
  stack,
  sx,
  text,
} from "./site-template/presets/kit.js";

type Look = { background?: string; color?: string };
type Starter = {
  /** The new overlay's name, and the card's title. */
  name: string;
  /** The card's title when it isn't the name (the blanks). */
  label?: string;
  description: string;
  /** Null for the blanks, which every goal leaves out. */
  goal: OverlayGoal | null;
  kind: OverlayKind;
  /** On top of the kind's defaults. */
  settings?: (settings: OverlaySettings) => Partial<OverlaySettings>;
  look?: Look;
  /** The form it makes, for those that ask for something. */
  form?: () => FormDefinition;
  content: (props: { title: string; formId?: string }) => BlockSpec[];
};

/* Forms ------------------------------------------------------------- */

const form = (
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
const email = (label = "Email"): Omit<FormField, "id"> => ({
  key: "email",
  type: "email",
  label,
  required: true,
  placeholder: "you@example.com",
});

/* Layers ------------------------------------------------------------ */

/** The Form block, plain, for a narrow place: it pads itself. */
const formBlock = (
  formId: string | undefined,
  copy: { kicker?: string; title: string; text?: string },
): BlockSpec => ({
  block: "Form",
  props: {
    ...(formId ? { formId } : {}),
    layout: "plain",
    tone: "light",
    kicker: copy.kicker ?? "",
    title: copy.title,
    text: copy.text ?? "",
  },
});

const heading = (value: string, preset: "h3" | "h4" | "h5" = "h4") =>
  text(value, { tag: "h2", preset });
const body = (value: string, color = "var(--muted)") =>
  text(value, { preset: "body", style: sx({ color }) });
const tag = (value: string) =>
  text(value, { preset: "tag", style: sx({ color: "var(--primary)" }) });
const actions = (children: BlockSpec[], centred = false) =>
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
const noThanks = (label = "No thanks", color?: string) =>
  button(
    { label, href: overlayCloseHref },
    { variant: "link", ...(color ? { style: sx({ color }) } : {}) },
  );
/** Copy in a card, leaving room at the top right for the close button. */
const card = (name: string, children: BlockSpec[], padding = 40) =>
  section(
    {
      name,
      style: sx(
        {
          padding,
          paddingRight: 56,
          gap: 14,
          alignItems: "flex-start",
        },
        undefined,
        { padding: 24, paddingRight: 56 },
      ),
    },
    children,
  );
/** A line and a button across a banner. */
const bar = (name: string, children: BlockSpec[]) =>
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

const dark: Look = { background: "#111111", color: "#ffffff" };

/* Paywalls (PRD 94) --------------------------------------------------- */

/** A paywall's own blocks: why it's locked, the plans that open it, sign in. */
const why = (value = "") =>
  ({ block: "PaywallWhy", props: { text: value } }) satisfies BlockSpec;
const plansBlock = (props: Record<string, unknown> = {}) =>
  ({
    block: "PaywallPlans",
    props: {
      label: "Choose {plan}",
      freeLabel: "Create a free account",
      features: true,
      ...props,
    },
  }) satisfies BlockSpec;
const signIn = (value = "Already a member?") =>
  ({
    block: "PaywallSignIn",
    props: { text: value, label: "Sign in" },
  }) satisfies BlockSpec;
/** A paywall's copy, centred in its card, with room for nothing to close. */
const paywallCard = (name: string, children: BlockSpec[], padding = 40) =>
  section(
    {
      name,
      style: sx(
        {
          padding,
          gap: 14,
          alignItems: "center",
          textAlign: "center",
        },
        undefined,
        { padding: 24, gap: 12 },
      ),
    },
    children,
  );
const inPlace =
  (fade: boolean) =>
  (base: OverlaySettings): Partial<OverlaySettings> => ({
    paywall: { ...base.paywall, display: "inline", fade },
  });

/* The starters -------------------------------------------------------- */

function blankCard(title: string) {
  return card(title, [
    heading(title),
    body("Say what this is about and what to do next."),
    actions([
      button({ label: "Get started", href: "/sign-up" }, { variant: "dark" }),
      noThanks(),
    ]),
  ]);
}

const starters: Record<OverlayStarter, Starter> = {
  newsletter: {
    name: "Newsletter signup",
    description:
      "An email field and a consent line, as visitors head to leave. Once a week at most.",
    goal: "list",
    kind: "modal",
    settings: (base) => ({
      phone: "sheet",
      triggers: { ...base.triggers, exitIntent: true },
      frequency: { ...base.frequency, cap: "days", days: 7 },
    }),
    form: () =>
      form(
        [
          email(),
          {
            key: "consent",
            type: "checkbox",
            label: "Email me new posts. Unsubscribe any time.",
            required: true,
          },
        ],
        {
          submitLabel: "Subscribe",
          successTitle: "Check your inbox",
          successMessage: "Confirm your address and you're in.",
        },
      ),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Newsletter",
        title: "Get the next post in your inbox",
        text: "One email a month with what we've shipped and what we learned. No spam, and you can leave any time.",
      }),
    ],
  },
  "lead-magnet": {
    name: "Free guide",
    description:
      "A download for a name and an email, sliding in halfway down the page.",
    goal: "list",
    kind: "drawer",
    settings: (base) => ({
      width: 420,
      phone: "sheet",
      triggers: { ...base.triggers, scroll: 50 },
      frequency: { ...base.frequency, cap: "days", days: 14 },
    }),
    form: () =>
      form(
        [
          { key: "name", type: "text", label: "First name", required: true },
          email(),
        ],
        {
          submitLabel: "Send me the guide",
          successTitle: "It's on its way",
          successMessage:
            "Look for an email from us in the next few minutes. Check spam if it's not there.",
        },
      ),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Free guide",
        title: "The launch checklist we use for every release",
        text: "Forty-two checks across copy, pricing, analytics and support, on one page. We'll email it to you.",
      }),
    ],
  },
  discount: {
    name: "Discount for an email",
    description:
      "10% off for joining the list, after eight seconds. Once a month at most.",
    goal: "list",
    kind: "modal",
    settings: (base) => ({
      width: 460,
      phone: "sheet",
      entrance: { ...base.entrance, type: "pop", easing: "spring" },
      triggers: { ...base.triggers, delay: 8 },
      frequency: { ...base.frequency, cap: "days", days: 30 },
    }),
    form: () =>
      form([email()], {
        submitLabel: "Send my code",
        successTitle: "Your code is on its way",
        successMessage:
          "It's in your inbox in a minute, and it works for 30 days.",
      }),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "10% off",
        title: "Take 10% off your first order",
        text: "Join the list and we'll send you a code straight away, plus a first look at anything new.",
      }),
    ],
  },
  launch: {
    name: "Launch announcement",
    description:
      "A short note about something new, with a button to it. Shown once.",
    goal: "announce",
    kind: "modal",
    settings: (base) => ({
      width: 520,
      phone: "sheet",
      entrance: { ...base.entrance, type: "pop", easing: "spring" },
      triggers: { ...base.triggers, delay: 3 },
      frequency: { ...base.frequency, cap: "once", days: 7 },
    }),
    content: () => [
      card("Announcement", [
        tag("New"),
        heading("Meet Projects: everything for a launch in one place", "h3"),
        body(
          "Plan the work, share drafts and see what's shipped without leaving the app. It's on every plan from today.",
        ),
        actions([
          button({ label: "See what's new", href: "/" }, { variant: "accent" }),
          noThanks("Maybe later"),
        ]),
      ]),
    ],
  },
  "top-bar": {
    name: "Top bar",
    description: "A line and a link across the top of the page. Once a visit.",
    goal: "announce",
    kind: "banner",
    look: dark,
    settings: (base) => ({
      position: "top",
      // Over the page: one that makes room moves it as it arrives.
      banner: { scroll: "stays", push: false },
      triggers: { ...base.triggers, delay: 1 },
    }),
    content: () => [
      bar("Top bar", [
        text("Launch week: 20% off every plan until Friday.", {
          preset: "body",
        }),
        button(
          { label: "See plans", href: "/pricing" },
          { variant: "light", arrow: true },
        ),
      ]),
    ],
  },
  "bottom-bar": {
    name: "Bottom bar",
    description:
      "A trial offer across the bottom once visitors start reading. Once a visit.",
    goal: "convert",
    kind: "banner",
    settings: (base) => ({
      triggers: { ...base.triggers, scroll: 30 },
    }),
    content: () => [
      bar("Bottom bar", [
        text("Try every feature free for 14 days. No card needed.", {
          preset: "body",
        }),
        button(
          { label: "Start free trial", href: "/sign-up" },
          { variant: "accent" },
        ),
      ]),
    ],
  },
  "exit-offer": {
    name: "Exit offer",
    description:
      "Half off the first month for visitors heading to leave. Once a week at most.",
    goal: "convert",
    kind: "modal",
    look: dark,
    settings: (base) => ({
      width: 500,
      phone: "sheet",
      triggers: { ...base.triggers, exitIntent: true },
      frequency: { ...base.frequency, cap: "days", days: 7 },
    }),
    content: () => [
      card("Offer", [
        tag("Before you go"),
        heading("Take your first month for half price", "h3"),
        body(
          "Start today and pay 50% less for your first month on any plan. The offer ends when you close this.",
          "var(--fog)",
        ),
        actions([
          button(
            { label: "Claim 50% off", href: "/pricing" },
            { variant: "accent" },
          ),
          noThanks("No thanks", "#ffffff"),
        ]),
      ]),
    ],
  },
  "book-demo": {
    name: "Book a demo",
    description:
      "A short form to book a call, sliding in once visitors are well down the page.",
    goal: "convert",
    kind: "drawer",
    settings: (base) => ({
      width: 440,
      phone: "sheet",
      triggers: { ...base.triggers, scroll: 60 },
      frequency: { ...base.frequency, cap: "days", days: 7 },
    }),
    form: () =>
      form(
        [
          { key: "name", type: "text", label: "Name", required: true },
          email("Work email"),
          { key: "company", type: "text", label: "Company" },
        ],
        {
          submitLabel: "Book my demo",
          successTitle: "Thanks, we'll be in touch",
          successMessage:
            "Expect an email within one working day to pick a time that suits you.",
        },
      ),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Demo",
        title: "See it working on your own site",
        text: "A 20-minute call with someone from the team. Bring your questions and we'll show you the parts that matter to you.",
      }),
    ],
  },
  "pricing-nudge": {
    name: "Pricing nudge",
    description:
      "A small card on the pricing page for visitors still deciding. Once a visit.",
    goal: "convert",
    kind: "corner",
    settings: (base) => ({
      audience: {
        match: "all",
        conditions: [
          { type: "page", op: "is", not: false, values: ["/pricing"] },
        ],
      },
      triggers: { ...base.triggers, delay: 10 },
    }),
    content: () => [
      card(
        "Nudge",
        [
          heading("Questions about plans?", "h5"),
          body(
            "Most teams start on Pro. Switch or cancel any time and we'll prorate the difference.",
          ),
          actions([
            button(
              { label: "Talk to us", href: "/contact" },
              { variant: "dark" },
            ),
            noThanks(),
          ]),
        ],
        28,
      ),
    ],
  },
  feedback: {
    name: "One-question feedback",
    description:
      "A one-to-five rating in the corner, once visitors near the end. Once a month.",
    goal: "ask",
    kind: "corner",
    settings: (base) => ({
      triggers: { ...base.triggers, scroll: 70 },
      frequency: { ...base.frequency, cap: "days", days: 30 },
    }),
    form: () =>
      form(
        [
          {
            key: "ease",
            type: "rating",
            label: "Your answer",
            required: true,
            min: 1,
            max: 5,
            lowLabel: "Very hard",
            highLabel: "Very easy",
          },
        ],
        {
          submitLabel: "Send",
          successTitle: "Thank you",
          successMessage: "Every answer is read by the team.",
        },
      ),
    content: ({ formId }) => [
      formBlock(formId, { title: "How easy was it to find what you needed?" }),
    ],
  },
  "what-brings-you": {
    name: "What brings you here?",
    description:
      "One tap on why they came, without cookies or anything personal. Asked once.",
    goal: "ask",
    kind: "modal",
    settings: (base) => ({
      width: 440,
      phone: "sheet",
      triggers: { ...base.triggers, delay: 15 },
      frequency: { ...base.frequency, cap: "once", days: 7 },
    }),
    form: () =>
      form(
        [
          {
            key: "reason",
            type: "radio",
            label: "I'm here because I'm…",
            required: true,
            options: [
              { value: "looking", label: "Just looking around" },
              { value: "comparing", label: "Comparing tools" },
              { value: "ready", label: "Ready to sign up" },
              { value: "customer", label: "Already a customer" },
            ],
          },
        ],
        {
          submitLabel: "Send",
          successTitle: "Thanks for telling us",
          successMessage: "Here's to finding what you came for.",
        },
      ),
    content: ({ formId }) => [
      formBlock(formId, {
        title: "What brings you here today?",
        text: "One tap helps us show you the right things. No cookies, nothing personal.",
      }),
    ],
  },
  "paywall-keep-reading": {
    name: "Subscribe to keep reading",
    description:
      "In place of what's locked, the text above fading into it, with the plans that open it.",
    goal: "convert",
    kind: "paywall",
    settings: inPlace(true),
    content: ({ title }) => [
      paywallCard(title, [
        tag("Members only"),
        heading("Subscribe to keep reading", "h3"),
        why(),
        plansBlock(),
        signIn(),
      ]),
    ],
  },
  "paywall-members": {
    name: "Members only",
    description:
      "Over the page, which fades behind it: for pages that are all for members.",
    goal: "convert",
    kind: "paywall",
    settings: (base) => ({
      paywall: { ...base.paywall, display: "page" },
      width: 560,
    }),
    content: ({ title }) => [
      paywallCard(title, [
        tag("Members only"),
        heading("{page title} is for members", "h3"),
        why(),
        plansBlock(),
        signIn(),
      ]),
    ],
  },
  "paywall-upgrade": {
    name: "Upgrade to Pro",
    description:
      "A short card in place of a locked section, for people already signed in.",
    goal: "convert",
    kind: "paywall",
    settings: inPlace(false),
    content: ({ title }) => [
      paywallCard(
        title,
        [
          tag("{plan}"),
          heading("Upgrade to {plan} to see this", "h4"),
          why(),
          plansBlock({ features: false }),
        ],
        32,
      ),
    ],
  },
  "paywall-free-account": {
    name: "Free with an account",
    description:
      "Sign up to read: for content that's free once someone has an account.",
    goal: "convert",
    kind: "paywall",
    settings: inPlace(true),
    content: ({ title }) => [
      paywallCard(title, [
        tag("Free to read"),
        heading("Create a free account to keep reading", "h3"),
        why(),
        plansBlock({ freeLabel: "Sign up free" }),
        signIn(),
      ]),
    ],
  },
  "blank-modal": {
    name: overlayKindLabels.modal,
    label: "Blank modal",
    description: "A heading, a line and two buttons over the dimmed page.",
    goal: null,
    kind: "modal",
    content: ({ title }) => [blankCard(title)],
  },
  "blank-drawer": {
    name: overlayKindLabels.drawer,
    label: "Blank slide-in",
    description: "A panel from the side of the screen, a sheet on phones.",
    goal: null,
    kind: "drawer",
    settings: () => ({ phone: "sheet" }),
    content: ({ title }) => [blankCard(title)],
  },
  "blank-banner": {
    name: overlayKindLabels.banner,
    label: "Blank banner",
    description: "A line and a button across the bottom of the page.",
    goal: null,
    kind: "banner",
    content: () => [
      bar("Banner", [
        text("Say what's on in one line.", { preset: "body" }),
        button({ label: "Find out more", href: "/" }, { variant: "dark" }),
      ]),
    ],
  },
  "blank-fullscreen": {
    name: overlayKindLabels.fullscreen,
    label: "Blank full screen",
    description: "Copy centred over the whole screen, the page blurred behind.",
    goal: null,
    kind: "fullscreen",
    look: { background: "transparent", color: "#ffffff" },
    settings: (base) => ({
      backdrop: { ...base.backdrop, opacity: 88, blur: 8 },
      entrance: { ...base.entrance, type: "fade", duration: 0.4 },
    }),
    content: ({ title }) => [
      section(
        {
          name: title,
          style: sx(
            {
              padding: 40,
              gap: 16,
              alignItems: "center",
              textAlign: "center",
              maxWidth: 640,
              marginInline: "auto",
            },
            undefined,
            { padding: 24 },
          ),
        },
        [
          heading(title, "h3"),
          body(
            "Say what this is about and what to do next. Everything behind it waits until it's closed.",
            "var(--fog)",
          ),
          actions(
            [
              button(
                { label: "Get started", href: "/sign-up" },
                { variant: "accent" },
              ),
              noThanks("No thanks", "#ffffff"),
            ],
            true,
          ),
        ],
      ),
    ],
  },
  "blank-corner": {
    name: overlayKindLabels.corner,
    label: "Blank corner",
    description: "A small card in a corner that leaves the page usable.",
    goal: null,
    kind: "corner",
    content: ({ title }) => [
      card(
        title,
        [
          heading(title, "h5"),
          body("A short line and one thing to do."),
          actions([
            button({ label: "Find out more", href: "/" }, { variant: "dark" }),
          ]),
        ],
        28,
      ),
    ],
  },
};

export type OverlayStarterInfo = {
  id: OverlayStarter;
  name: string;
  label: string;
  description: string;
  goal: OverlayGoal | null;
  kind: OverlayKind;
  /** It makes a draft form, named after the overlay. */
  form: boolean;
};

/** The gallery's cards, in its order. */
export const overlayStarterList: OverlayStarterInfo[] = (
  Object.entries(starters) as [OverlayStarter, Starter][]
).map(([id, starter]) => ({
  id,
  name: starter.name,
  label: starter.label ?? starter.name,
  description: starter.description,
  goal: starter.goal,
  kind: starter.kind,
  form: Boolean(starter.form),
}));

export const overlayStarterInfo = (id: OverlayStarter): OverlayStarterInfo =>
  overlayStarterList.find((item) => item.id === id) ??
  (overlayStarterList[0] as OverlayStarterInfo);

/** The form a starter makes, or null when it has none. */
export function overlayStarterForm(id: OverlayStarter): FormDefinition | null {
  return starters[id].form?.() ?? null;
}

/** A starter's settings: its kind's defaults and what suits it. */
export function overlayStarterSettings(id: OverlayStarter): OverlaySettings {
  const starter = starters[id];
  const base = defaultOverlaySettings(starter.kind);
  return { ...base, ...starter.settings?.(base) };
}

/** A starter's layers, its frame's look and its settings, as page content. */
export function overlayStarterContent(
  id: OverlayStarter,
  {
    title,
    formId,
    settings,
  }: { title?: string; formId?: string; settings?: OverlaySettings } = {},
): PageContent {
  const starter = starters[id];
  const content = buildContent(
    starter.content({ title: title ?? starter.name, formId }),
    starter.look ?? {},
  );
  const root = content.ROOT;
  if (root)
    root.props = {
      ...root.props,
      overlay: settings ?? overlayStarterSettings(id),
    };
  return content;
}

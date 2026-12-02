/*
 * A form's designed screens (PRD 87, part A): what a visitor sees after
 * sending (Thank you), when sending fails (Error) and when the form isn't
 * taking answers (Closed). Each is a Craft.js tree like a page's, edited
 * in the same editor with the same blocks, styles and breakpoints. A form
 * with no screen of a kind yet shows the default below, written from its
 * settings' wording, so existing forms keep their messages.
 */
import { z } from "zod";
import type { FormSettings } from "./forms.js";
import {
  checkContentLinks,
  experimentBlockNames,
  type PageContent,
  pageContentSchema,
} from "./pages.js";
import { lockedBlockName } from "./paywalls.js";
import { sitePartBlockNames } from "./site.js";
import { buildContent } from "./site-template/build.js";
import {
  button,
  icon,
  section,
  stack,
  sx,
  text,
} from "./site-template/presets/kit.js";

export const formScreenKinds = ["success", "error", "closed"] as const;
export type FormScreenKind = (typeof formScreenKinds)[number];

export const formScreenLabels: Record<FormScreenKind, string> = {
  success: "Thank you",
  error: "Error",
  closed: "Closed",
};

/** When each screen shows, in the editor's words. */
export const formScreenHelp: Record<FormScreenKind, string> = {
  success:
    "Shown after a visitor sends the form, unless the form sends them to a page instead.",
  error:
    "Shown when sending fails, from the network or the server. Their answers stay, and Try again sends them again.",
  closed:
    "Shown instead of the form when you close it, or once it's had its most answers for the day.",
};

/**
 * Links a screen's buttons use to act on the form around them. Anything
 * else is an ordinary link.
 */
export const formScreenActions = {
  /** Send the same answers again (the Error screen's Try again). */
  retry: "#form-retry",
  /** Back to the form with its answers, to change them. */
  edit: "#form-edit",
  /** A fresh, empty form (Send another). */
  reset: "#form-reset",
} as const;
export type FormScreenAction = keyof typeof formScreenActions;

export const formScreenActionLabels: Record<FormScreenAction, string> = {
  retry: "Try again",
  edit: "Back to the answers",
  reset: "Send another",
};

/**
 * What each screen's links can do: Try again and Back to the answers after
 * a failed send, Send another after a sent one, nothing on Closed.
 */
export const formScreenActionsFor: Record<
  FormScreenKind,
  readonly FormScreenAction[]
> = {
  success: ["reset"],
  error: ["retry", "edit"],
  closed: [],
};

/** The action a link names, if it's one of the form's. */
export function formScreenActionOf(
  href: string | null | undefined,
): FormScreenAction | null {
  for (const [action, value] of Object.entries(formScreenActions))
    if (href === value) return action as FormScreenAction;
  return null;
}

/**
 * The forms shown in some content (each Form block's `formId`): a page's
 * overlay links include its forms' screens.
 */
export function formIdsIn(contents: unknown[]): Set<string> {
  const ids = new Set<string>();
  const walk = (value: unknown, depth: number) => {
    if (depth > 12 || !value || typeof value !== "object") return;
    for (const [key, item] of Object.entries(value)) {
      if (key === "formId") {
        if (typeof item === "string" && item) ids.add(item);
      } else walk(item, depth + 1);
    }
  };
  for (const content of contents) walk(content, 0);
  return ids;
}

export const formScreenLimits = {
  /** Elements in one screen. */
  nodes: 400,
} as const;

// A form can't hold another form, the shared header or footer, a test, or
// a Locked block (PRD 94): a form goes to every visitor as it is.
const refused = new Set<string>([
  "Form",
  ...sitePartBlockNames,
  ...experimentBlockNames,
  lockedBlockName,
]);

/** One screen: a page tree, smaller, without forms, site parts or tests. */
export const formScreenSchema = pageContentSchema.superRefine((nodes, ctx) => {
  if (Object.keys(nodes).length > formScreenLimits.nodes)
    ctx.addIssue({
      code: "custom",
      message: `A screen can hold up to ${formScreenLimits.nodes} elements`,
    });
  for (const node of Object.values(nodes))
    if (refused.has(node.type.resolvedName)) {
      ctx.addIssue({
        code: "custom",
        message: `A form's screen can't hold a ${node.type.resolvedName} block`,
      });
      break;
    }
  if (nodes.ROOT?.props.overlay !== undefined)
    ctx.addIssue({
      code: "custom",
      message: "A form's screen can't be an overlay",
    });
});

/** A form's designed screens; a missing one shows its default. */
export const formScreensSchema = z.object({
  success: formScreenSchema.optional(),
  error: formScreenSchema.optional(),
  closed: formScreenSchema.optional(),
});
export type FormScreens = z.infer<typeof formScreensSchema>;

/** A screen as it's saved: its checks and its links (`unsafeContentLink`). */
export const formScreenInputSchema =
  formScreenSchema.superRefine(checkContentLinks);

/** The screens as they're saved. */
export const formScreensInputSchema = z.object({
  success: formScreenInputSchema.optional(),
  error: formScreenInputSchema.optional(),
  closed: formScreenInputSchema.optional(),
});

type ScreenWording = Pick<
  FormSettings,
  "successTitle" | "successMessage" | "closedMessage"
>;

const ink = "var(--fm-ink)";
const muted = "var(--fm-muted)";

/** A screen's band: a column, left-aligned, as the form's own text is. */
const band = (name: string, children: Parameters<typeof section>[1]) =>
  section(
    {
      name,
      style: sx({
        gap: 20,
        alignItems: "flex-start",
        paddingTop: 16,
        paddingBottom: 16,
      }),
    },
    children,
  );

const heading = (value: string) =>
  text(value, {
    name: "Heading",
    tag: "h3",
    preset: "h4",
    style: sx({ color: ink }),
  });

const line = (value: string) =>
  text(value, {
    name: "Message",
    preset: "body",
    style: sx({ color: muted, maxWidth: 460 }),
  });

/** A text link in the form's ink, as the form's own Back link. */
const textLink = (label: string, href: string) =>
  button(
    { label, href },
    {
      variant: "link",
      style: sx({ color: ink, fontSize: 14, textDecoration: "underline" }),
    },
  );

/**
 * The screen a form shows until one is designed: today's wording, in
 * ordinary blocks. Colours follow the form's tone (`--fm-*`), so one
 * default reads on light and dark sections. `again: false` leaves Send
 * another off the Thank you screen, for a form asked once (an overlay's).
 */
export function defaultFormScreen(
  kind: FormScreenKind,
  settings: ScreenWording,
  { again = true }: { again?: boolean } = {},
): PageContent {
  const sections =
    kind === "success"
      ? [
          band("Thank you", [
            icon("check", {
              name: "Tick",
              size: 18,
              strokeWidth: 2.5,
              style: sx({
                width: 40,
                height: 40,
                borderRadius: 999,
                background: "var(--fm-mark)",
                color: "var(--fm-mark-ink)",
              }),
            }),
            heading(settings.successTitle || "Thanks, we've got it"),
            settings.successMessage ? line(settings.successMessage) : null,
            again ? textLink("Send another", formScreenActions.reset) : null,
          ]),
        ]
      : kind === "error"
        ? [
            band("Error", [
              heading("Your answers weren't sent"),
              line(
                "Something went wrong on the way to us. Everything you entered is still here.",
              ),
              stack(
                {
                  name: "Buttons",
                  style: sx({
                    flexDirection: "row",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: 20,
                    paddingTop: 4,
                  }),
                },
                [
                  button(
                    { label: "Try again", href: formScreenActions.retry },
                    { variant: "dark" },
                  ),
                  textLink("Back to your answers", formScreenActions.edit),
                ],
              ),
            ]),
          ]
        : [
            band("Closed", [
              heading("This form is closed"),
              line(
                settings.closedMessage ||
                  "This form isn't taking answers right now.",
              ),
            ]),
          ];
  return buildContent(sections, { background: "transparent", color: ink });
}

/** The screen a form shows: its designed one, else the default. */
export function formScreenContent(
  kind: FormScreenKind,
  screens: FormScreens | null | undefined,
  settings: ScreenWording,
): PageContent {
  return screens?.[kind] ?? defaultFormScreen(kind, settings);
}

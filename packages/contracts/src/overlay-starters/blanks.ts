/*
 * The blanks: one of each kind, a heading, a line and a button or two,
 * named after the kind. They belong to no goal.
 */
import { overlayKindLabels } from "../overlays.js";
import { button, section, sx, text } from "../site-template/presets/kit.js";
import {
  actions,
  bar,
  body,
  card,
  heading,
  noThanks,
  paper,
  type Starters,
} from "./kit.js";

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

export const blankStarters = {
  "blank-modal": {
    name: overlayKindLabels.modal,
    label: "Blank modal",
    description: "A heading, a line and two buttons over the dimmed page.",
    goal: null,
    kind: "modal",
    fit: ["any"],
    content: ({ title }) => [blankCard(title)],
  },
  "blank-drawer": {
    name: overlayKindLabels.drawer,
    label: "Blank slide-in",
    description: "A panel from the side of the screen, a sheet on phones.",
    goal: null,
    kind: "drawer",
    fit: ["any"],
    settings: () => ({ phone: "sheet" }),
    content: ({ title }) => [blankCard(title)],
  },
  "blank-banner": {
    name: overlayKindLabels.banner,
    label: "Blank banner",
    description: "A line and a button across the bottom of the page.",
    goal: null,
    kind: "banner",
    fit: ["any"],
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
    fit: ["any"],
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
    fit: ["any"],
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
  "blank-inline": {
    name: overlayKindLabels.inline,
    label: "Blank in place",
    description:
      "A box in the page itself, after the article or at the end, for everyone on its pages.",
    goal: null,
    kind: "inline",
    fit: ["any", "articles"],
    look: paper,
    content: ({ title }) => [
      card(
        title,
        [
          heading(title),
          body("Say what this is about and what to do next."),
          actions([
            button({ label: "Find out more", href: "/" }, { variant: "dark" }),
          ]),
        ],
        40,
        false,
      ),
    ],
  },
} satisfies Starters<string>;

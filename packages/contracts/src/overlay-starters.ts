/*
 * What a new overlay starts with (PRD 79, part C): a newsletter signup
 * around a Form, a promotion with a button, or a heading and a line to
 * replace. Each is ordinary layers, edited like any page.
 */
import {
  defaultOverlaySettings,
  type OverlayKind,
  type OverlaySettings,
  type OverlayStarter,
  overlayCloseHref,
} from "./overlays.js";
import type { PageContent } from "./pages.js";
import { buildContent } from "./site-template/build.js";
import {
  button,
  section,
  stack,
  sx,
  text,
} from "./site-template/presets/kit.js";

/** A starter's settings: what shows it, on top of its kind's defaults. */
function starterSettings(
  starter: OverlayStarter,
  kind: OverlayKind,
): OverlaySettings {
  const settings = defaultOverlaySettings(kind);
  if (starter === "newsletter")
    return {
      ...settings,
      triggers: { ...settings.triggers, exitIntent: true },
      frequency: { cap: "days", days: 7 },
    };
  if (starter === "promo")
    return {
      ...settings,
      triggers: { ...settings.triggers, delay: 3 },
    };
  return settings;
}

export function overlayStarterContent(
  starter: OverlayStarter,
  {
    kind,
    title,
    formId,
  }: { kind: OverlayKind; title: string; formId?: string },
): PageContent {
  const settings = starterSettings(starter, kind);
  const dark = starter === "promo";
  const content = buildContent(
    starter === "newsletter"
      ? [
          {
            block: "Form",
            props: {
              formId,
              layout: "plain",
              tone: "light",
              kicker: "Newsletter",
              title: "Get the next post in your inbox",
              text: "One email a month with what we've shipped. Unsubscribe any time.",
            },
          },
        ]
      : starter === "promo"
        ? [
            section(
              {
                name: "Promotion",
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
                    paddingRight: 56,
                  },
                  undefined,
                  { gap: 10, paddingLeft: 16, justifyContent: "flex-start" },
                ),
              },
              [
                text("Launch week: 20% off every plan until Friday.", {
                  preset: "body",
                }),
                button(
                  { label: "See plans", href: "/pricing" },
                  {
                    variant: "light",
                  },
                ),
              ],
            ),
          ]
        : [
            section(
              {
                name: title,
                style: sx(
                  { padding: 32, gap: 16, alignItems: "flex-start" },
                  undefined,
                  { padding: 24 },
                ),
              },
              [
                text(title, { tag: "h2", preset: "h4" }),
                text("Say what this is about and what to do next.", {
                  preset: "body",
                  style: sx({ color: "var(--muted)" }),
                }),
                stack(
                  {
                    style: sx({
                      flexDirection: "row",
                      flexWrap: "wrap",
                      alignItems: "center",
                      gap: 16,
                      paddingTop: 8,
                    }),
                  },
                  [
                    button(
                      { label: "Get started", href: "/sign-up" },
                      {
                        variant: "dark",
                      },
                    ),
                    button(
                      { label: "No thanks", href: overlayCloseHref },
                      {
                        variant: "link",
                      },
                    ),
                  ],
                ),
              ],
            ),
          ],
    dark ? { background: "#111111", color: "#ffffff" } : {},
  );
  const root = content.ROOT;
  if (root) root.props = { ...root.props, overlay: settings };
  return content;
}

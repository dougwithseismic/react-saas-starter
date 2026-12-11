// A booking type's system page (PRD 156, part D): how every type's page
// at /book/<slug> looks, designed once in the editor like the store's
// product page. As the template has it, it's the page /book/<slug> was
// before: All sessions, the type's name, then its length, price and
// description beside the open times and the form (the Times block).
import { bookingPageSlugs, bookPath } from "../../bookings.js";
import { inlineMarkdownFormat } from "../../inline-markdown.js";
import type { TemplatePage } from "../build.js";
import { merge, section, sx, text, wrap } from "../presets/kit.js";

export const bookingTypePage: TemplatePage = {
  slug: bookingPageSlugs.type,
  title: "Booking type",
  description:
    "How every booking type's page looks: its name, length, price and description, and the open times with the form to book one, each a layer filled in from the type.",
  sections: [
    section(
      {
        name: "Session",
        style: merge(
          sx({ ...wrap, background: "#ffffff", gap: 8 }),
          sx({ paddingTop: 40, paddingBottom: 96 }),
        ),
      },
      [
        {
          block: "Text",
          name: "All sessions",
          props: {
            text: `[All sessions](${bookPath})`,
            format: inlineMarkdownFormat,
            tag: "p",
            preset: "sm",
            style: sx({ color: "var(--primary)" }),
          },
        },
        text("{booking.title}", {
          name: "Name",
          tag: "h1",
          preset: "h2",
          style: sx({ color: "var(--ink)", marginBottom: 8 }),
        }),
        { block: "BookingTimes", name: "Times", props: { about: true } },
      ],
    ),
  ],
};

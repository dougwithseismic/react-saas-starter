// Designs for an event's page (PRD 155, part B), made of layers bound to
// the event's fields (`{event.title}`, a picture from `{event.cover}`, a
// button to `{event.register}`) and the event's own blocks (Register, Add
// to calendar, Hosts, Agenda, Venue, Questions, Event text, Event
// countdown), so every word and picture can be moved and restyled.
//
// `eventPageSections` is the template's Event page: the layout Event
// details drew, in pieces. `eventStartingDesigns` are two more to start a
// new design from: a workshop led by a big date, and a conference that
// opens with its speakers.
import type { PageContent } from "../../pages.js";
import { type BlockSpec, buildContent } from "../build.js";
import {
  button,
  grid,
  image,
  kicker,
  merge,
  padY,
  section,
  stack,
  sx,
  text,
  wrap,
} from "../presets/kit.js";

/** A design to start from: its name and words, and its layers. */
export type EventStartingDesign = {
  id: string;
  name: string;
  description: string;
  content: PageContent;
};

const ink = "var(--ink)";
const muted = "var(--muted)";
const grey = "var(--grey)";

/** A white band in the site's container, with the section gap above and below. */
const band = (
  name: string,
  children: (BlockSpec | null | undefined | false)[],
  background = "#ffffff",
  gap = 32,
) =>
  section(
    { name, style: merge(sx({ ...wrap, background, gap }), padY) },
    children,
  );

/** The event's own blocks, with the words the template gives them. */
const block = (
  name: BlockSpec["block"],
  layer: string,
  props: Record<string, unknown> = {},
): BlockSpec => ({ block: name, name: layer, props });

const register = () =>
  block("EventRegister", "Register", {
    registerHeading: "Save your place",
    registerText:
      "Free. We'll email your place, the calendar file and, for online events, the link to join.",
    newsletterLabel: "Also send me the newsletter",
    ticketsHeading: "Get your tickets",
    ticketsText: "",
  });
const calendar = () =>
  block("EventCalendar", "Add to calendar", {
    heading: "Add to your calendar",
  });
const hosts = (heading = "Hosts and speakers", look = "list") =>
  block("EventHosts", "Hosts", { heading, look });
const agenda = (heading = "Agenda") =>
  block("EventAgenda", "Agenda", { heading });
const venue = (heading = "Where") => block("EventVenue", "Venue", { heading });
const questions = (heading = "Questions") =>
  block("EventQuestions", "Questions", { heading });
const about = (heading = "About") =>
  block("EventText", "About", { show: "description", heading });
const refunds = (heading = "Refund policy") =>
  block("EventText", "Refund policy", { show: "refundPolicy", heading });
const countdown = () =>
  block("EventCountdown", "Countdown", {
    label: "Starts in",
    look: "line",
    align: "left",
  });

/** "Events / <title>": back to the list. */
const crumbs = () =>
  stack(
    {
      name: "Breadcrumb",
      tag: "nav",
      style: sx({
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 6,
        color: grey,
      }),
    },
    [
      button(
        { label: "Events", href: "/events" },
        {
          name: "Events",
          variant: "link",
          style: sx({ fontSize: 13, color: ink }),
        },
      ),
      text("/", {
        name: "Slash",
        tag: "span",
        preset: "sm",
        style: sx({ fontSize: 13 }),
      }),
      text("{event.title}", {
        name: "This event",
        tag: "span",
        preset: "sm",
        style: sx({ fontSize: 13 }),
      }),
    ],
  );

/** A small round label, gone when its field is empty. */
const chip = (words: string, name: string, background: string, color = ink) =>
  text(words, {
    name,
    tag: "p",
    preset: "tag",
    style: sx({
      paddingInline: 10,
      paddingBlock: 5,
      borderRadius: 999,
      background,
      color,
    }),
  });

/** On now or Ended (hidden otherwise), then the category, in a row. */
const chips = (tone: "paper" | "light" = "paper") =>
  stack(
    {
      name: "Chips",
      style: sx({
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 8,
      }),
    },
    tone === "paper"
      ? [
          chip("{event.status}", "On now or ended", "var(--accent)"),
          chip("{event.category}", "Category", "var(--paper)"),
        ]
      : [
          chip("{event.status}", "On now or ended", "#ffffff"),
          chip("{event.category}", "Category", "#ffffff26", "#ffffff"),
        ],
  );

/** The replay, once there is one. */
const replay = (variant: "outline-dark" | "outline-light" = "outline-dark") =>
  button(
    { label: "Watch the replay", href: "{event.replay}" },
    { name: "Replay", variant, style: sx({ alignSelf: "flex-start" }) },
  );

/**
 * The button to the registration or tickets box: Register, Join the
 * waitlist, Get tickets or Sold out, and gone once nothing's open.
 * `phones` keeps it to phones, where the box is further down.
 */
const action = (
  variant: "dark" | "accent" | "light" = "dark",
  phones = false,
) =>
  button(
    { label: "{event.action}", href: "{event.register}" },
    {
      name: phones ? "Register (phones)" : "Register",
      variant,
      style: phones
        ? sx({ display: "none", alignSelf: "flex-start" }, undefined, {
            display: "inline-flex",
          })
        : sx({ alignSelf: "flex-start" }),
    },
  );

/** The cancelled notice, shown only on a cancelled event. */
const cancelled = () =>
  text("{event.cancelled}. Everyone registered has been emailed.", {
    name: "Cancelled",
    tag: "p",
    preset: "body",
    style: sx({
      borderRadius: 8,
      paddingInline: 16,
      paddingBlock: 12,
      background: "#fff4e5",
      color: "#93370d",
    }),
  });

/** A fact's small grey label over its words. */
const factLabel = (words: string) =>
  kicker(words, { style: sx({ color: grey }) });

/** When and where, in grey boxes side by side. */
const facts = () =>
  grid(
    {
      name: "When and where",
      style: sx(
        {
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gap: 2,
          overflow: "hidden",
          borderRadius: 16,
        },
        undefined,
        { gridTemplateColumns: "minmax(0, 1fr)" },
      ),
    },
    [
      stack(
        {
          name: "When",
          style: sx({ gap: 6, padding: 18, background: "var(--paper)" }),
        },
        [
          factLabel("When"),
          text("{event.when}", {
            name: "Date and time",
            tag: "p",
            preset: "body",
            style: sx({ fontWeight: 600, color: ink }),
          }),
          text("Doors open at {event.doors}", {
            name: "Doors",
            tag: "p",
            preset: "sm",
            style: sx({ color: muted }),
          }),
          text("{event.repeats}", {
            name: "Repeats",
            tag: "p",
            preset: "sm",
            style: sx({ color: muted }),
          }),
        ],
      ),
      stack(
        {
          name: "Where",
          style: sx({ gap: 6, padding: 18, background: "var(--paper)" }),
        },
        [
          factLabel("Where"),
          text("{event.where}", {
            name: "Place",
            tag: "p",
            preset: "body",
            style: sx({ fontWeight: 600, color: ink }),
          }),
          text("{event.format}", {
            name: "Online or in person",
            tag: "p",
            preset: "sm",
            style: sx({ color: muted }),
          }),
        ],
      ),
    ],
  );

/** The event's cover, 16 by 9 with round corners; gone with no cover. */
const cover = (eager = true) =>
  image(
    { src: "{event.cover}", alt: "{event.coverAlt}" },
    {
      name: "Cover",
      eager,
      style: sx({
        aspectRatio: "16 / 9",
        borderRadius: 16,
        alignSelf: "stretch",
        background: "var(--paper)",
      }),
    },
  );

/** The main column beside a fixed side column; one column on phones. */
const columns = (main: BlockSpec[], side: BlockSpec, sideWidth = 360) =>
  grid(
    {
      name: "Columns",
      style: sx(
        {
          gridTemplateColumns: `minmax(0, 1fr) ${sideWidth}px`,
          gap: 48,
          alignItems: "start",
          alignSelf: "stretch",
        },
        { gridTemplateColumns: "minmax(0, 1fr) 320px", gap: 32 },
        { gridTemplateColumns: "minmax(0, 1fr)" },
      ),
    },
    [stack({ name: "Main", style: sx({ gap: 40, minWidth: 0 }) }, main), side],
  );

/** The side column, kept in view while the page scrolls on wide screens. */
const side = (children: BlockSpec[], name = "Side") =>
  stack(
    {
      name,
      style: sx({ gap: 16, position: "sticky", top: 96 }, undefined, {
        position: "static",
      }),
    },
    children,
  );

/**
 * The template's Event page: the breadcrumb, then the cover, title,
 * summary, when and where, the description, hosts, agenda, venue,
 * questions and refund policy, with registration and Add to calendar
 * beside them (under them on a phone, where a button jumps down to it).
 */
export function eventPageSections(): BlockSpec[] {
  return [
    band(
      "Event",
      [
        crumbs(),
        columns(
          [
            stack({ name: "Top", style: sx({ gap: 28 }) }, [
              cover(),
              stack({ name: "Head", style: sx({ gap: 14 }) }, [
                chips(),
                text("{event.title}", {
                  name: "Title",
                  tag: "h1",
                  preset: "h2",
                  style: sx({ color: ink }),
                }),
                text("{event.summary}", {
                  name: "Summary",
                  tag: "p",
                  preset: "lg",
                  style: sx({ color: muted }),
                }),
                replay(),
                action("dark", true),
              ]),
              cancelled(),
              facts(),
            ]),
            about(),
            hosts(),
            agenda(),
            venue(),
            questions(),
            refunds(),
          ],
          side([register(), calendar()]),
        ),
      ],
      "#ffffff",
      20,
    ),
  ];
}

/**
 * A workshop: a big date card beside the title, a countdown and the
 * button to book, then what you'll do and the plan, with the booking box,
 * the venue and the calendar beside them.
 */
function workshopSections(): BlockSpec[] {
  return [
    band(
      "Hero",
      [
        grid(
          {
            name: "Date and title",
            style: sx(
              {
                gridTemplateColumns: "280px minmax(0, 1fr)",
                gap: 48,
                alignItems: "center",
                alignSelf: "stretch",
              },
              { gridTemplateColumns: "220px minmax(0, 1fr)", gap: 32 },
              { gridTemplateColumns: "minmax(0, 1fr)", gap: 24 },
            ),
          },
          [
            stack(
              {
                name: "Big date",
                style: sx(
                  {
                    alignItems: "center",
                    gap: 8,
                    paddingBlock: 36,
                    paddingInline: 24,
                    borderRadius: 24,
                    background: "var(--accent)",
                    color: ink,
                    textAlign: "center",
                  },
                  { paddingBlock: 28 },
                  {
                    flexDirection: "row",
                    justifyContent: "flex-start",
                    gap: 16,
                    paddingBlock: 16,
                    paddingInline: 20,
                    textAlign: "left",
                  },
                ),
              },
              [
                text("{event.month}", {
                  name: "Month",
                  tag: "p",
                  preset: "h4",
                  style: sx({
                    textTransform: "uppercase",
                    letterSpacing: "0.08em",
                  }),
                }),
                text("{event.day}", {
                  name: "Day",
                  tag: "p",
                  preset: "display",
                  style: sx(
                    { fontSize: 160, lineHeight: 0.85 },
                    { fontSize: 120 },
                    { fontSize: 64 },
                  ),
                }),
                stack({ name: "Day and time", style: sx({ gap: 2 }) }, [
                  text("{event.weekday}", {
                    name: "Weekday",
                    tag: "p",
                    preset: "h6",
                  }),
                  text("{event.starts} – {event.ends} {event.timeZone}", {
                    name: "Time",
                    tag: "p",
                    preset: "sm",
                  }),
                ]),
              ],
            ),
            stack({ name: "Title", style: sx({ gap: 20 }) }, [
              chips(),
              text("{event.title}", {
                name: "Title",
                tag: "h1",
                preset: "h1",
                style: sx({ color: ink }, undefined, { fontSize: 40 }),
              }),
              text("{event.summary}", {
                name: "Summary",
                tag: "p",
                preset: "lg",
                style: sx({ color: muted }),
              }),
              cancelled(),
              stack(
                {
                  name: "Book",
                  style: sx({
                    flexDirection: "row",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: 24,
                  }),
                },
                [action("dark"), replay(), countdown()],
              ),
            ]),
          ],
        ),
      ],
      "var(--cream)",
    ),
    band("Workshop", [
      columns(
        [
          cover(false),
          about("What you'll do"),
          agenda("The plan"),
          hosts("Your host"),
          questions(),
          refunds(),
        ],
        side([register(), venue(), calendar()]),
      ),
    ]),
  ];
}

/**
 * A conference: a dark band over the cover with the title and the button
 * to tickets, the speakers first as big cards, then the programme beside
 * the venue, and what it's about beside the tickets.
 */
function conferenceSections(): BlockSpec[] {
  return [
    section(
      {
        name: "Hero",
        image: { src: "{event.cover}", alt: "" },
        imageEager: true,
        style: merge(
          sx(
            {
              ...wrap,
              gap: 24,
              background: "var(--night)",
              overlay: "linear-gradient(180deg, #0b1226b3, #0b1226e6)",
              color: "#ffffff",
              paddingTop: 140,
              paddingBottom: 120,
            },
            { paddingTop: 110, paddingBottom: 96 },
            { paddingTop: 80, paddingBottom: 64 },
          ),
        ),
      },
      [
        chips("light"),
        text("{event.date} · {event.where}", {
          name: "Date and place",
          tag: "p",
          preset: "kicker",
          style: sx({ color: "#ffffffcc" }),
        }),
        text("{event.title}", {
          name: "Title",
          tag: "h1",
          preset: "hero",
          style: sx({ maxWidth: 900 }, undefined, { fontSize: 44 }),
        }),
        text("{event.summary}", {
          name: "Summary",
          tag: "p",
          preset: "lg",
          style: sx({ maxWidth: 680, color: "#ffffffcc" }),
        }),
        cancelled(),
        stack(
          {
            name: "Buttons",
            style: sx({ flexDirection: "row", flexWrap: "wrap", gap: 12 }),
          },
          [action("accent"), replay("outline-light")],
        ),
      ],
    ),
    band("Speakers", [hosts("Speakers", "cards")]),
    band(
      "Programme",
      [columns([agenda("Programme")], side([venue("Venue"), calendar()]), 400)],
      "var(--paper)",
    ),
    band("Tickets", [
      columns(
        [about("About the conference"), questions(), refunds()],
        side([register()], "Tickets"),
        400,
      ),
    ]),
  ];
}

/**
 * Starting designs for a new event design (part C offers them beside
 * copying the default): each one's layers, ready to save as a page.
 */
export const eventStartingDesigns: readonly EventStartingDesign[] = [
  {
    id: "workshop",
    name: "Workshop",
    description:
      "A big date beside the title, a countdown and the button to book, then what you'll do, the plan and your host, with booking, the venue and the calendar beside them.",
    content: buildContent(workshopSections()),
  },
  {
    id: "conference",
    name: "Conference",
    description:
      "The title over the cover, the speakers first as big cards, then the programme beside the venue, and what it's about beside the tickets.",
    content: buildContent(conferenceSections()),
  },
];

/*
 * Announce: news, notices and events, mostly as bars across the page.
 * Dates, times and names are in braces for the admin to fill in.
 */
import { button } from "../site-template/presets/kit.js";
import {
  actions,
  bar,
  body,
  card,
  countdown,
  dark,
  heading,
  latestNews,
  line,
  noThanks,
  notice,
  type Starters,
  tag,
  video,
} from "./kit.js";

export const announceStarters = {
  launch: {
    name: "Launch announcement",
    description:
      "A short note about something new, with a button to it. Shown once.",
    goal: "announce",
    kind: "modal",
    fit: ["any"],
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
        heading("Meet {feature}", "h3"),
        body("{what it does}"),
        actions([
          // The page about it: only the admin knows where that is.
          button({ label: "See what's new", href: "" }, { variant: "accent" }),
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
    fit: ["any"],
    look: dark,
    settings: (base) => ({
      position: "top",
      // Over the page: one that makes room moves it as it arrives.
      banner: { scroll: "stays", push: false },
      triggers: { ...base.triggers, delay: 1 },
    }),
    content: () => [
      bar("Top bar", [
        line("Launch week: {discount} off every plan until {last day}."),
        button(
          { label: "See plans", href: "/pricing" },
          { variant: "light", arrow: true },
        ),
      ]),
    ],
  },
  "new-feature": {
    name: "New feature",
    description:
      "A short video of something new and a link to what's changed. Shown once.",
    goal: "announce",
    kind: "modal",
    fit: ["any", "signup"],
    settings: (base) => ({
      width: 600,
      phone: "sheet",
      triggers: { ...base.triggers, delay: 3 },
      frequency: { ...base.frequency, cap: "once" },
    }),
    content: () => [
      card("New feature", [
        tag("New"),
        heading("Introducing {feature}", "h3"),
        video("{feature}, in a short video"),
        body("Here's a quick look at what it does and how to start using it."),
        actions([
          button(
            { label: "See what's new", href: "/changelog" },
            { variant: "accent" },
          ),
          noThanks("Maybe later"),
        ]),
      ]),
    ],
  },
  // The changelog's newest entry (PRD 95, part B).
  "whats-new": {
    name: "What's new",
    description:
      "The changelog's newest entry in a small card, with a link to it. It stops showing once the entry is more than 30 days old.",
    goal: "announce",
    kind: "corner",
    fit: ["any", "signup"],
    settings: (base) => ({
      width: 360,
      triggers: { ...base.triggers, delay: 4 },
      frequency: { ...base.frequency, cap: "days", days: 14 },
    }),
    content: () => [card("What's new", [latestNews()], 28)],
  },
  "event-countdown-bar": {
    name: "Event countdown bar",
    description:
      "A countdown to a webinar or event across the top of the page. It stops showing once the event starts.",
    goal: "announce",
    kind: "banner",
    fit: ["any"],
    look: dark,
    settings: (base) => ({
      position: "top",
      banner: { scroll: "stays", push: false },
      triggers: { ...base.triggers, delay: 1 },
    }),
    content: (make) => [
      bar("Countdown bar", [
        line("{event} starts in"),
        countdown(make, { style: "line", align: "left", ending: "overlay" }),
        button(
          // The event's sign-up page: only the admin knows it.
          { label: "Save your seat", href: "" },
          { variant: "light", arrow: true },
        ),
      ]),
    ],
  },
  maintenance: {
    name: "Scheduled maintenance",
    description:
      "A heads-up across the top of the page about planned downtime, with its date and time.",
    goal: "announce",
    kind: "banner",
    fit: ["any", "signup"],
    look: notice,
    settings: (base) => ({
      position: "top",
      banner: { scroll: "stays", push: false },
      triggers: { ...base.triggers, delay: 1 },
    }),
    content: () => [
      bar("Maintenance", [
        line(
          "Scheduled maintenance on {date}, {time}. Parts of the app may be unavailable while we work.",
        ),
      ]),
    ],
  },
  "holiday-hours": {
    name: "Holiday hours",
    description:
      "A notice across the top of the page while the team is away, with the days you're closed.",
    goal: "announce",
    kind: "banner",
    fit: ["any"],
    look: notice,
    settings: (base) => ({
      position: "top",
      banner: { scroll: "stays", push: false },
      triggers: { ...base.triggers, delay: 1 },
    }),
    content: () => [
      bar("Holiday hours", [
        line(
          "We're away from {first day} to {last day}. Messages sent while we're away are answered when we're back.",
        ),
      ]),
    ],
  },
  hiring: {
    name: "We're hiring",
    description:
      "A line across the bottom of the page with a link to your open roles. Once a week at most.",
    goal: "announce",
    kind: "banner",
    fit: ["any"],
    settings: (base) => ({
      position: "bottom",
      triggers: { ...base.triggers, scroll: 30 },
      frequency: { ...base.frequency, cap: "days", days: 7 },
    }),
    content: () => [
      bar("Hiring", [
        line("We're hiring. Come and build this with us."),
        button(
          { label: "See open roles", href: "/about" },
          { variant: "dark" },
        ),
      ]),
    ],
  },
  "launch-day": {
    name: "Launch day",
    description:
      "“We're live today” across the top of the page, with a link to what's new. Once a visit.",
    goal: "announce",
    kind: "banner",
    fit: ["any"],
    look: { background: "var(--lime)", color: "#111111" },
    settings: (base) => ({
      position: "top",
      banner: { scroll: "stays", push: false },
      triggers: { ...base.triggers, delay: 1 },
    }),
    content: () => [
      bar("Launch day", [
        line("We're live today. Come and say hi."),
        button(
          { label: "See what's new", href: "/changelog" },
          { variant: "dark", arrow: true },
        ),
      ]),
    ],
  },
} satisfies Starters<string>;

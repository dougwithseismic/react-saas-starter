// Events' two system pages (PRD 147, part A): how every event for anyone
// looks, and /events, designed once in the editor like the store's
// product page. Neither has an address of its own: the event page shows
// at /events/<slug>, the list at /events.
import { eventPageSlugs } from "../../events.js";
import type { TemplatePage } from "../build.js";

export const eventPage: TemplatePage = {
  slug: eventPageSlugs.event,
  title: "Event",
  description:
    "How every event looks: its cover, when and where, the hosts, agenda and questions, Add to calendar and free registration.",
  sections: [
    {
      block: "EventDetails",
      name: "Event",
      props: {
        showCover: true,
        showHosts: true,
        showAgenda: true,
        showFaqs: true,
        registerHeading: "Save your place",
        registerText:
          "Free. We'll email your place, the calendar file and, for online events, the link to join.",
        newsletterLabel: "Also send me the newsletter",
      },
    },
  ],
};

export const eventsListPage: TemplatePage = {
  slug: eventPageSlugs.list,
  title: "Events",
  description:
    "Every upcoming event for anyone, soonest first, with filters for the category, online or in person and the month, and past events below.",
  sections: [
    {
      block: "EventList",
      name: "Events",
      props: {
        heading: "Events",
        intro:
          "Meetups, workshops and talks, online and in person. Free to join: register with your email.",
        filters: true,
        past: true,
      },
    },
  ],
};

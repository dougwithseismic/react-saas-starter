// Events' two system pages (PRD 147, part A): how every event for anyone
// looks, and /events, designed once in the editor like the store's
// product page. Neither has an address of its own: the event page shows
// at /events/<slug>, the list at /events.
import { eventPageSlugs } from "../../events.js";
import type { TemplatePage } from "../build.js";
import { eventPageSections } from "./event-designs.js";

export const eventPage: TemplatePage = {
  slug: eventPageSlugs.event,
  title: "Event page",
  description:
    "How every event looks: its cover, when and where, the hosts, agenda and questions, Add to calendar and free registration, each a layer filled in from the event.",
  // Bound layers and the event's blocks (PRD 155, part B), in place of
  // the one Event details block, which stays for pages that use it.
  sections: eventPageSections(),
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
